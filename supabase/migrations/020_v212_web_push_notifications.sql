-- =====================================================================
--  PATCH 020 — VAHA Market v2.1.2:
--    Thông báo nền Web Push (nhận thông báo ngay cả khi đã đóng tab / tắt app PWA)
--      1. Bảng public.push_subscriptions (lưu endpoint & khóa Web Push từng thiết bị)
--      2. Bảng cấu hình nội bộ public.internal_push_config (tương tự 008)
--      3. RPC upsert_push_subscription / delete_push_subscription (authenticated)
--      4. Trigger đẩy Web Push bất đồng bộ qua pg_net khi có:
--           - Dòng mới trên public.user_notifications
--           - Tin nhắn TEXT mới trên public.chat_messages
--  Chạy 1 lần trên SQL Editor (100% idempotent). Cần chạy SAU schema.sql và 002 -> 019.
--
--  SAU KHI CHẠY FILE NÀY & DEPLOY `send-web-push`, chạy 1 lần trong SQL Editor:
--    insert into public.internal_push_config (id, function_url, secret_key)
--    values (1, 'https://<PROJECT_REF>.supabase.co/functions/v1/send-web-push', 'sb_secret_xxx')
--    on conflict (id) do update
--      set function_url = excluded.function_url,
--          secret_key   = excluded.secret_key,
--          updated_at   = now();
-- =====================================================================

create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------
-- 1. Bảng public.push_subscriptions
-- ---------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  endpoint     text not null check (endpoint ~* '^https://[^[:space:]]+$' and char_length(endpoint) <= 1024),
  p256dh       text not null check (char_length(p256dh) between 20 and 256),
  auth         text not null check (char_length(auth) between 10 and 128),
  user_agent   text check (user_agent is null or char_length(user_agent) <= 300),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  constraint uq_push_subscriptions_endpoint unique (endpoint)
);

create index if not exists idx_push_subscriptions_user
  on public.push_subscriptions (user_id, updated_at desc);

drop trigger if exists trg_push_subscriptions_updated_at on public.push_subscriptions;
create trigger trg_push_subscriptions_updated_at
  before update on public.push_subscriptions
  for each row execute function public.set_updated_at();

alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from public, anon, authenticated;
grant select on table public.push_subscriptions to authenticated;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- 2. Bảng cấu hình nội bộ public.internal_push_config (client không đọc được)
-- ---------------------------------------------------------------------
create table if not exists public.internal_push_config (
  id           integer primary key default 1 check (id = 1),
  function_url text not null,
  secret_key   text not null,
  updated_at   timestamptz not null default now()
);

alter table public.internal_push_config enable row level security;
revoke all on table public.internal_push_config from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. RPC quản lý đăng ký Web Push cho thành viên đã đăng nhập
-- ---------------------------------------------------------------------
create or replace function public.upsert_push_subscription(
  p_endpoint   text,
  p_p256dh     text,
  p_auth       text,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_banned   boolean := false;
  v_endpoint text := btrim(coalesce(p_endpoint, ''));
  v_p256dh   text := btrim(coalesce(p_p256dh, ''));
  v_auth     text := btrim(coalesce(p_auth, ''));
  v_ua       text := nullif(left(btrim(coalesce(p_user_agent, '')), 300), '');
  v_row      public.push_subscriptions%rowtype;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập để bật thông báo nền.' using errcode = '28000';
  end if;

  select coalesce(is_banned, false) into v_banned from public.profiles where id = v_uid;
  if v_banned then
    raise exception 'Tài khoản của bạn đã bị khóa vĩnh viễn.' using errcode = 'P0001';
  end if;

  if v_endpoint !~* '^https://[^[:space:]]+$' or char_length(v_endpoint) > 1024 then
    raise exception 'Endpoint thông báo đẩy không hợp lệ.' using errcode = '22023';
  end if;

  -- Chặn endpoint trỏ vào mạng nội bộ / localhost (chống SSRF)
  if v_endpoint ~* '^https://(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\])' then
    raise exception 'Endpoint thông báo đẩy không hợp lệ.' using errcode = '22023';
  end if;

  if char_length(v_p256dh) not between 20 and 256 or char_length(v_auth) not between 10 and 128 then
    raise exception 'Khóa mã hóa thông báo đẩy không hợp lệ.' using errcode = '22023';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, last_used_at)
  values (v_uid, v_endpoint, v_p256dh, v_auth, v_ua, now())
  on conflict (endpoint) do update
    set user_id      = excluded.user_id,
        p256dh       = excluded.p256dh,
        auth         = excluded.auth,
        user_agent   = excluded.user_agent,
        last_used_at = now(),
        updated_at   = now()
  returning * into v_row;

  -- Giới hạn tối đa 10 thiết bị gần nhất trên mỗi tài khoản
  delete from public.push_subscriptions
   where user_id = v_uid
     and id not in (
       select id
         from public.push_subscriptions
        where user_id = v_uid
        order by updated_at desc
        limit 10
     );

  return jsonb_build_object('id', v_row.id, 'updated_at', v_row.updated_at);
end;
$$;

create or replace function public.delete_push_subscription(p_endpoint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_endpoint text := btrim(coalesce(p_endpoint, ''));
begin
  if v_uid is null or v_endpoint = '' then
    return;
  end if;

  delete from public.push_subscriptions
   where user_id = v_uid
     and endpoint = v_endpoint;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Helper gọi pg_net & 2 Trigger tự động đẩy Web Push nền
-- ---------------------------------------------------------------------
create or replace function public.notify_send_web_push(p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url     text;
  v_secret  text;
  v_user_id uuid;
begin
  if p_payload is null or coalesce(btrim(p_payload ->> 'userId'), '') = '' then
    return;
  end if;

  v_user_id := (p_payload ->> 'userId')::uuid;

  -- Bỏ qua sớm nếu người dùng chưa đăng ký thiết bị Web Push nào
  if not exists (
    select 1 from public.push_subscriptions where user_id = v_user_id
  ) then
    return;
  end if;

  select function_url, secret_key
    into v_url, v_secret
    from public.internal_push_config
   where id = 1;

  if coalesce(btrim(v_url), '') = '' or coalesce(btrim(v_secret), '') = '' then
    return;
  end if;

  perform net.http_post(
    url     := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    body    := p_payload
  );
exception when others then
  -- Tuyệt đối không để lỗi đẩy push làm hỏng giao dịch chính
  raise warning '[020_web_push] Failed to enqueue web push: %', sqlerrm;
end;
$$;

create or replace function public.trg_user_notifications_web_push_fn()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.notify_send_web_push(
    jsonb_build_object(
      'userId', new.user_id,
      'title',  new.title,
      'body',   new.body,
      'href',   coalesce(new.href, '/notifications'),
      'tag',    'notif-' || new.id::text
    )
  );
  return null;
end;
$$;

drop trigger if exists trg_user_notifications_web_push on public.user_notifications;
create trigger trg_user_notifications_web_push
  after insert on public.user_notifications
  for each row execute function public.trg_user_notifications_web_push_fn();

create or replace function public.trg_chat_messages_web_push_fn()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conv         public.conversations%rowtype;
  v_recipient_id uuid;
  v_sender_name  text;
begin
  -- Chỉ đẩy push riêng cho tin nhắn văn bản TEXT (OFFER đã đi qua trigger user_notifications)
  if new.message_type <> 'TEXT' or new.sender_id is null then
    return null;
  end if;

  select * into v_conv from public.conversations where id = new.conversation_id;
  if not found then
    return null;
  end if;

  v_recipient_id := case when v_conv.buyer_id = new.sender_id then v_conv.seller_id else v_conv.buyer_id end;
  select display_name into v_sender_name from public.profiles where id = new.sender_id;

  perform public.notify_send_web_push(
    jsonb_build_object(
      'userId', v_recipient_id,
      'title',  'Tin nhắn từ ' || coalesce(v_sender_name, 'Thành viên VAHA'),
      'body',   left(new.body, 140),
      'href',   '/messages/' || new.conversation_id::text,
      'tag',    'chat-' || new.conversation_id::text
    )
  );
  return null;
end;
$$;

drop trigger if exists trg_chat_messages_web_push on public.chat_messages;
create trigger trg_chat_messages_web_push
  after insert on public.chat_messages
  for each row execute function public.trg_chat_messages_web_push_fn();

-- ---------------------------------------------------------------------
-- 5. Phân quyền thực thi (KHÔNG cấp cho anon / trigger / helper nội bộ)
-- ---------------------------------------------------------------------
revoke all on function public.upsert_push_subscription(text, text, text, text) from public, anon, authenticated;
revoke all on function public.delete_push_subscription(text)                   from public, anon, authenticated;
revoke all on function public.notify_send_web_push(jsonb)                      from public, anon, authenticated;
revoke all on function public.trg_user_notifications_web_push_fn()             from public, anon, authenticated;
revoke all on function public.trg_chat_messages_web_push_fn()                  from public, anon, authenticated;

grant execute on function public.upsert_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text)                   to authenticated;
