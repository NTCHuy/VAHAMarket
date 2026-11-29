-- =====================================================================
--  PATCH 021 — VAHA Market v2.1.3:
--    Vá toàn diện các lỗ hổng Critical, High, Medium & Low từ Kiểm toán Bảo mật
--      1. Sửa `extensions.net.http_post` -> `net.http_post` (Email giao dịch) + che STK ngân hàng trong email
--      2. Siết chặt allowlist Web Push endpoint & kiểm tra URL HTTPS cho push/email/video
--      3. Khóa bypass `identity_locked`/`hidden`, khóa đổi/xóa SĐT & xóa TK ngân hàng, lọc `province`/`category`
--      4. Chống kẹt đơn `UNDERPAID`, chống DoS giữ chỗ tin `PENDING_PAYMENT`, kiểm tra `expires_at` & Ban 2 bên
--      5. Chống đầu độc `banned_entities` từ `visitor_id`, chuẩn hóa SĐT/FB blacklist, ẩn cột nhạy cảm với `anon`
--      6. Đóng RLS đọc chat trực tiếp cho Admin (ép qua RPC có audit log), đồng bộ bộ lọc `audit_log` & `saved_searches`
--  Chạy 1 lần trên SQL Editor (100% idempotent). Cần chạy SAU schema.sql và 002 -> 020.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. C1 + H5 + H7 + L4: Sửa pg_net email, che STK, sửa số tiền hoàn, skip email cho user bị Ban
-- ---------------------------------------------------------------------
create or replace function public.notify_send_order_email(p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url    text;
  v_secret text;
begin
  select function_url, secret_key
    into v_url, v_secret
    from public.internal_email_config
   where id = 1;

  v_url    := btrim(coalesce(v_url, ''));
  v_secret := btrim(coalesce(v_secret, ''));

  if v_url = '' or v_secret = '' or v_url !~* '^https://[^[:space:]]+$' then
    return;
  end if;

  if coalesce(btrim(p_payload ->> 'to'), '') = '' then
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
  raise warning '[021_audit] Failed to enqueue email: %', sqlerrm;
end;
$$;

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

  if not exists (
    select 1 from public.push_subscriptions where user_id = v_user_id
  ) then
    return;
  end if;

  select function_url, secret_key
    into v_url, v_secret
    from public.internal_push_config
   where id = 1;

  v_url    := btrim(coalesce(v_url, ''));
  v_secret := btrim(coalesce(v_secret, ''));

  if v_url = '' or v_secret = '' or v_url !~* '^https://[^[:space:]]+$' then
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
  raise warning '[021_audit] Failed to enqueue web push: %', sqlerrm;
end;
$$;

create or replace function public.trg_orders_email_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email         text;
  v_name          text;
  v_title         text := coalesce(new.listing_snapshot ->> 'title', new.payment_code);
  v_ref_bank      text;
  v_ref_acc_no    text;
  v_ref_acc_nm    text;
  v_masked_acc    text;
  v_refund_amount bigint;
begin
  v_refund_amount := case when coalesce(new.paid_amount, 0) > 0 then new.paid_amount else new.amount end;

  if new.status = 'REFUNDED' and old.refund_completed_at is null and new.refund_completed_at is not null then
    select u.email, p.display_name
      into v_email, v_name
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.id = new.buyer_id;

    select r.bank_name, r.account_number, r.account_name
      into v_ref_bank, v_ref_acc_no, v_ref_acc_nm
      from public.order_refund_accounts r
     where r.order_id = new.id;

    v_ref_acc_no := btrim(coalesce(v_ref_acc_no, new.refund_account_number, ''));
    v_masked_acc := case
      when char_length(v_ref_acc_no) > 4 then repeat('*', char_length(v_ref_acc_no) - 4) || right(v_ref_acc_no, 4)
      else nullif(v_ref_acc_no, '')
    end;

    perform public.notify_send_order_email(jsonb_build_object(
      'event',         'ORDER_REFUND_COMPLETED',
      'to',            v_email,
      'recipientName', v_name,
      'orderId',       new.id,
      'paymentCode',   new.payment_code,
      'listingTitle',  v_title,
      'amount',        v_refund_amount,
      'bankName',      coalesce(v_ref_bank, new.refund_bank_name),
      'accountNumber', v_masked_acc,
      'accountName',   coalesce(v_ref_acc_nm, new.refund_account_name),
      'reference',     new.refund_reference
    ));
    return new;
  end if;

  if new.status is not distinct from old.status then
    return new;
  end if;

  if new.status = 'PAID_HELD' then
    select u.email, p.display_name
      into v_email, v_name
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.id = new.seller_id;

    perform public.notify_send_order_email(jsonb_build_object(
      'event',          'ORDER_PAID',
      'to',             v_email,
      'recipientName',  v_name,
      'orderId',        new.id,
      'paymentCode',    new.payment_code,
      'listingTitle',   v_title,
      'amount',         new.amount,
      'sellerPayout',   new.seller_payout,
      'isFeeCapped',    (coalesce(new.fee_saved_amount, 0) > 0),
      'feeCapVnd',      coalesce(new.fee_cap_vnd, 0),
      'feeSavedAmount', coalesce(new.fee_saved_amount, 0)
    ));

  elsif new.status = 'SHIPPED' then
    select u.email, p.display_name
      into v_email, v_name
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.id = new.buyer_id;

    perform public.notify_send_order_email(jsonb_build_object(
      'event',           'ORDER_SHIPPED',
      'to',              v_email,
      'recipientName',   v_name,
      'orderId',         new.id,
      'paymentCode',     new.payment_code,
      'listingTitle',    v_title,
      'carrier',         new.carrier,
      'trackingCode',    new.tracking_code,
      'packingVideoUrl', new.packing_video_url
    ));

  elsif new.status = 'COMPLETED' then
    select u.email, p.display_name
      into v_email, v_name
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.id = new.seller_id;

    perform public.notify_send_order_email(jsonb_build_object(
      'event',          'ORDER_COMPLETED',
      'to',             v_email,
      'recipientName',  v_name,
      'orderId',        new.id,
      'paymentCode',    new.payment_code,
      'listingTitle',   v_title,
      'sellerPayout',   new.seller_payout,
      'adminNote',      new.admin_note,
      'isFeeCapped',    (coalesce(new.fee_saved_amount, 0) > 0),
      'feeCapVnd',      coalesce(new.fee_cap_vnd, 0),
      'feeSavedAmount', coalesce(new.fee_saved_amount, 0)
    ));

  elsif new.status = 'REFUNDED' then
    select u.email, p.display_name
      into v_email, v_name
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.id = new.buyer_id;

    select r.bank_name, r.account_number, r.account_name
      into v_ref_bank, v_ref_acc_no, v_ref_acc_nm
      from public.order_refund_accounts r
     where r.order_id = new.id;

    v_ref_acc_no := btrim(coalesce(v_ref_acc_no, new.refund_account_number, ''));
    v_masked_acc := case
      when char_length(v_ref_acc_no) > 4 then repeat('*', char_length(v_ref_acc_no) - 4) || right(v_ref_acc_no, 4)
      else nullif(v_ref_acc_no, '')
    end;

    perform public.notify_send_order_email(jsonb_build_object(
      'event',         'ORDER_REFUND_REQUESTED',
      'to',            v_email,
      'recipientName', v_name,
      'orderId',       new.id,
      'paymentCode',   new.payment_code,
      'listingTitle',  v_title,
      'amount',        v_refund_amount,
      'cancelReason',  coalesce(new.cancel_reason, new.admin_note),
      'bankName',      coalesce(v_ref_bank, new.refund_bank_name),
      'accountNumber', v_masked_acc,
      'accountName',   coalesce(v_ref_acc_nm, new.refund_account_name)
    ));
  end if;

  return new;
end;
$$;

create or replace function public.trg_order_payouts_email_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email        text;
  v_name         text;
  v_payment_code text;
  v_title        text;
  v_acc          text;
  v_masked_acc   text;
begin
  if new.status = 'DONE' and old.status is distinct from 'DONE' then
    select u.email, p.display_name
      into v_email, v_name
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.id = new.seller_id;

    select o.payment_code, coalesce(o.listing_snapshot ->> 'title', o.payment_code)
      into v_payment_code, v_title
      from public.orders o
     where o.id = new.order_id;

    v_acc := btrim(coalesce(new.account_number, ''));
    v_masked_acc := case
      when char_length(v_acc) > 4 then repeat('*', char_length(v_acc) - 4) || right(v_acc, 4)
      else nullif(v_acc, '')
    end;

    perform public.notify_send_order_email(jsonb_build_object(
      'event',         'PAYOUT_DONE',
      'to',            v_email,
      'recipientName', v_name,
      'orderId',       new.order_id,
      'paymentCode',   v_payment_code,
      'listingTitle',  v_title,
      'amount',        new.amount,
      'bankName',      new.bank_name,
      'accountNumber', v_masked_acc,
      'accountName',   new.account_name,
      'reference',     new.reference
    ));
  end if;

  return new;
end;
$$;

create or replace function public.trg_listings_email_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email  text;
  v_name   text;
  v_banned boolean := false;
begin
  if old.status::text = 'pending_review' and new.status::text in ('active', 'rejected') then
    select u.email, p.display_name, coalesce(p.is_banned, false)
      into v_email, v_name, v_banned
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.id = new.seller_id;

    if v_banned then
      return new;
    end if;

    perform public.notify_send_order_email(jsonb_build_object(
      'event',           'LISTING_REVIEWED',
      'to',              v_email,
      'recipientName',   v_name,
      'listingId',       new.id,
      'listingTitle',    new.title,
      'reviewStatus',    new.status::text,
      'rejectionReason', new.rejection_reason
    ));
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. C2: Siết allowlist máy chủ Push Service trong upsert_push_subscription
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

  if v_endpoint !~* '^https://[^[:space:]@]+$' or char_length(v_endpoint) > 1024 then
    raise exception 'Endpoint thông báo đẩy không hợp lệ.' using errcode = '22023';
  end if;

  -- Chặn địa chỉ nội bộ / link-local / CGNAT (chống SSRF)
  if v_endpoint ~* '^https://(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|172\.(1[6-9]|2[0-9]|3[0-1])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.|\[::1\]|\[fd|\[fe80:|\[::ffff:)' then
    raise exception 'Endpoint thông báo đẩy không hợp lệ.' using errcode = '22023';
  end if;

  -- Chỉ cho phép các dịch vụ Push chuẩn W3C (FCM, Mozilla, Apple APNs, Windows WNS)
  if v_endpoint !~* '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|[a-z0-9-]+\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)(:[0-9]+)?/' then
    raise exception 'Dịch vụ thông báo đẩy của trình duyệt này chưa nằm trong danh sách hỗ trợ.' using errcode = '22023';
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

-- ---------------------------------------------------------------------
-- 3. C3 + H8 + L1: Vá identity_locked(hidden), khóa SĐT & xóa TK ngân hàng, kiểm duyệt province/category
-- ---------------------------------------------------------------------
create or replace function public.identity_locked(p_uid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if pg_trigger_depth() = 0
     and coalesce((select auth.role()), '') in ('anon', 'authenticated')
     and p_uid is distinct from (select auth.uid())
     and not public.is_admin() then
    raise exception 'Không đủ quyền.' using errcode = '42501';
  end if;

  return exists (
    select 1
      from public.listings
     where seller_id = p_uid
       and (
         status::text in ('pending_review', 'active', 'reserved')
         or (status::text = 'hidden' and approved_at is not null)
       )
  )
  or exists (
    select 1
      from public.orders
     where seller_id = p_uid
       and status in ('PENDING_PAYMENT', 'PAID_HELD', 'SHIPPED', 'COMPLETED', 'DISPUTED')
  );
end;
$$;

create or replace function public.profile_contacts_identity_lock()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and old.phone is not null
     and new.phone is distinct from old.phone
     and public.identity_locked(new.user_id) then
    raise exception 'Không thể đổi số điện thoại khi bạn đang có tin đang hiển thị/chờ duyệt/đã duyệt hoặc đơn hàng đang xử lý. Liên hệ Admin nếu cần chỉnh sửa.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profile_contacts_identity_lock on public.profile_contacts;
create trigger trg_profile_contacts_identity_lock
  before update of phone on public.profile_contacts
  for each row execute function public.profile_contacts_identity_lock();

create or replace function public.bank_accounts_delete_lock()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return old;
  end if;

  if exists (
    select 1
      from public.listings
     where bank_account_id = old.id
       and status::text in ('draft', 'pending_review', 'active', 'hidden', 'reserved')
  ) then
    raise exception 'Không thể xóa tài khoản ngân hàng đang gắn với tin đăng. Hãy đổi tài khoản nhận tiền trên tin trước.' using errcode = 'P0001';
  end if;

  if public.identity_locked(old.user_id)
     and not exists (
       select 1 from public.bank_accounts where user_id = old.user_id and id <> old.id
     ) then
    raise exception 'Không thể xóa tài khoản ngân hàng duy nhất khi đang có tin đã duyệt hoặc đơn hàng đang xử lý.' using errcode = 'P0001';
  end if;

  return old;
end;
$$;

drop trigger if exists trg_bank_accounts_delete_lock on public.bank_accounts;
create trigger trg_bank_accounts_delete_lock
  before delete on public.bank_accounts
  for each row execute function public.bank_accounts_delete_lock();

create or replace function public.listings_moderation_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v text;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' or new.title is distinct from old.title then
    v := public.listing_text_violation(new.title);
    if v is not null then
      raise exception 'Tiêu đề không được chứa % (không dẫn dụ giao dịch ngoài sàn).', v using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'INSERT' or new.description is distinct from old.description then
    v := public.listing_text_violation(new.description);
    if v is not null then
      raise exception 'Mô tả không được chứa % (không dẫn dụ giao dịch ngoài sàn).', v using errcode = 'P0001';
    end if;
  end if;

  if (tg_op = 'INSERT' or new.brand is distinct from old.brand) and new.brand is not null then
    v := public.listing_text_violation(new.brand);
    if v is not null then
      raise exception 'Thương hiệu không được chứa % (không dẫn dụ giao dịch ngoài sàn).', v using errcode = 'P0001';
    end if;
  end if;

  if (tg_op = 'INSERT' or new.province is distinct from old.province) and new.province is not null then
    v := public.listing_text_violation(new.province);
    if v is not null then
      raise exception 'Khu vực không được chứa % (không dẫn dụ giao dịch ngoài sàn).', v using errcode = 'P0001';
    end if;
  end if;

  if (tg_op = 'INSERT' or new.category is distinct from old.category) and new.category is not null then
    v := public.listing_text_violation(new.category);
    if v is not null then
      raise exception 'Danh mục không được chứa %.', v using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.listings_review_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid           uuid := (select auth.uid());
  v_priv          boolean;
  v_seller_banned boolean := false;
  v_missing       text[];
  v_changed       boolean;
  v_target        text;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  select coalesce(is_banned, false) into v_seller_banned from public.profiles where id = new.seller_id;
  if v_seller_banned then
    raise exception 'Tài khoản của bạn đã bị khóa vĩnh viễn.' using errcode = 'P0001';
  end if;

  v_priv := public.is_admin() or public.is_mod_user(v_uid);

  if tg_op = 'INSERT' then
    v_missing := public.listing_seller_missing(new.seller_id);
    if cardinality(v_missing) > 0 then
      raise exception 'Hồ sơ người bán chưa đủ: thiếu %. Hãy cập nhật trong Cài đặt tài khoản.', array_to_string(v_missing, ', ') using errcode = 'P0001';
    end if;
    if not public.is_valid_cloudinary_url(new.verification_image_url) then
      raise exception 'Cần tải lên ảnh xác thực chính chủ trước khi đăng tin.' using errcode = 'P0001';
    end if;

    v_target := new.status::text;
    if v_target in ('active', 'pending_review') then
      new.status := case when v_priv then 'active' else 'pending_review' end;
    else
      new.status := 'draft';
    end if;
    new.approved_at := case when new.status::text = 'active' then now() else null end;
    new.rejection_reason := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
    return new;
  end if;

  new.approved_at := old.approved_at;
  new.rejection_reason := old.rejection_reason;
  new.reviewed_by := old.reviewed_by;
  new.reviewed_at := old.reviewed_at;

  v_changed := new.title is distinct from old.title
            or new.brand is distinct from old.brand
            or new.description is distinct from old.description
            or new.province is distinct from old.province
            or new.category is distinct from old.category
            or new.condition is distinct from old.condition
            or new.box_status is distinct from old.box_status
            or new.ship_cod is distinct from old.ship_cod
            or new.images is distinct from old.images
            or new.verification_image_url is distinct from old.verification_image_url
            or new.bank_account_id is distinct from old.bank_account_id;
  v_target := new.status::text;

  if v_priv then
    if v_target in ('active', 'pending_review') then
      new.status := 'active';
      new.approved_at := coalesce(old.approved_at, now());
      new.rejection_reason := null;
    end if;
  elsif v_target in ('active', 'pending_review') then
    v_missing := public.listing_seller_missing(new.seller_id);
    if cardinality(v_missing) > 0 then
      raise exception 'Hồ sơ người bán chưa đủ: thiếu %. Hãy cập nhật trong Cài đặt tài khoản.', array_to_string(v_missing, ', ') using errcode = 'P0001';
    end if;
    if not public.is_valid_cloudinary_url(new.verification_image_url) then
      raise exception 'Cần tải lên ảnh xác thực chính chủ để gửi duyệt.' using errcode = 'P0001';
    end if;

    if old.approved_at is not null
       and old.expired_at is null
       and old.status::text in ('active', 'hidden')
       and not v_changed then
      new.status := 'active';
    else
      new.status := 'pending_review';
      new.approved_at := null;
      new.rejection_reason := null;
    end if;
  elsif v_changed and old.approved_at is not null then
    new.approved_at := null;
  end if;

  return new;
end;
$$;

create or replace function public.trg_listings_lifecycle_defaults_fn()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status::text = 'active' and (tg_op = 'INSERT' or old.status::text is distinct from 'active') then
    if tg_op = 'INSERT' or (old.status::text in ('pending_review', 'rejected', 'draft') and old.approved_at is null) then
      new.bumped_at := now();
    end if;
    if new.expires_at is null or (tg_op = 'UPDATE' and old.expired_at is not null) then
      new.expires_at := now() + interval '45 days';
    end if;
    new.expired_at := null;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. C4 + H4 + H6 + H7 + H10 + M7 + M8 + L1 + L4: Escrow, đơn hàng, hoàn tiền
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'orders_buyer_fee_nonneg' and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders add constraint orders_buyer_fee_nonneg check (buyer_fee >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'orders_seller_fee_nonneg' and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders add constraint orders_seller_fee_nonneg check (seller_fee >= 0);
  end if;
end $$;

create or replace function public.create_order(
  p_listing_id      uuid,
  p_recipient_name  text,
  p_phone           text,
  p_address         text,
  p_note            text default null,
  p_expected_amount bigint default null,
  p_offer_id        uuid default null
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid             uuid := (select auth.uid());
  v_listing         public.listings%rowtype;
  v_seller_banned   boolean := false;
  v_offer           public.price_offers%rowtype;
  v_effective_price bigint;
  v_bank            public.bank_accounts%rowtype;
  v_buyer_bank      public.bank_accounts%rowtype;
  v_order           public.orders%rowtype;
  v_is_mod          boolean;
  v_global_bp       integer;
  v_fee_cap         bigint;
  v_bp              integer;
  v_uncapped_fee    bigint;
  v_total_fee       bigint;
  v_fee_saved       bigint := 0;
  v_buyer_fee       bigint;
  v_seller_fee      bigint;
  v_tries           integer := 0;
  v_sys_msg_text    text;
  v_pending_cnt     integer := 0;
  v_recent_cnt      integer := 0;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập để mua hàng.' using errcode = '28000';
  end if;
  if public.is_user_banned(v_uid) then
    raise exception 'Tài khoản của bạn đã bị khóa vĩnh viễn.' using errcode = 'P0001';
  end if;
  if p_recipient_name is null or char_length(btrim(p_recipient_name)) not between 2 and 80 then
    raise exception 'Tên người nhận không hợp lệ (2–80 ký tự).' using errcode = '22023';
  end if;
  if p_phone is null or btrim(p_phone) !~ '^[0-9+ ]{8,15}$' then
    raise exception 'Số điện thoại không hợp lệ.' using errcode = '22023';
  end if;
  if p_address is null or char_length(btrim(p_address)) not between 10 and 400 then
    raise exception 'Địa chỉ nhận hàng không hợp lệ (10–400 ký tự).' using errcode = '22023';
  end if;
  if p_note is not null and char_length(p_note) > 500 then
    raise exception 'Ghi chú quá dài (tối đa 500 ký tự).' using errcode = '22023';
  end if;

  -- Chống DoS giữ chỗ sản phẩm
  select count(*) into v_pending_cnt
    from public.orders
   where buyer_id = v_uid
     and status = 'PENDING_PAYMENT';
  if v_pending_cnt >= 3 then
    raise exception 'Bạn đang có 3 đơn chờ thanh toán. Hãy hoàn tất hoặc hủy bớt đơn cũ trước khi đặt thêm.' using errcode = 'P0001';
  end if;

  select count(*) into v_recent_cnt
    from public.orders
   where buyer_id = v_uid
     and created_at >= now() - interval '1 hour';
  if v_recent_cnt >= 8 then
    raise exception 'Bạn thao tác đặt đơn quá nhanh. Vui lòng thử lại sau ít phút.' using errcode = 'P0001';
  end if;

  select * into v_buyer_bank
    from public.bank_accounts
   where user_id = v_uid
   order by is_default desc, created_at desc
   limit 1;
  if not found then
    raise exception 'Hãy thêm tài khoản ngân hàng trong Cài đặt tài khoản trước khi đặt mua để nhận hoàn tiền khi cần.' using errcode = 'P0001';
  end if;

  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found or v_listing.status <> 'active' then
    raise exception 'Sản phẩm không còn mở bán.' using errcode = 'P0001';
  end if;
  if v_listing.seller_id = v_uid then
    raise exception 'Bạn không thể mua sản phẩm của chính mình.' using errcode = 'P0001';
  end if;
  if not v_listing.ship_cod then
    raise exception 'Tin này chỉ giao dịch trực tiếp.' using errcode = 'P0001';
  end if;

  select coalesce(is_banned, false), coalesce(is_mod, false)
    into v_seller_banned, v_is_mod
    from public.profiles
   where id = v_listing.seller_id;
  if v_seller_banned then
    raise exception 'Người bán của tin đăng này hiện bị hạn chế giao dịch.' using errcode = 'P0001';
  end if;

  if exists (
    select 1
      from public.orders
     where buyer_id = v_uid
       and listing_id = v_listing.id
       and status = 'CANCELLED'
       and paid_amount = 0
       and cancelled_at >= now() - interval '5 minutes'
  ) then
    raise exception 'Bạn vừa hủy đơn cho sản phẩm này. Vui lòng chờ 5 phút trước khi đặt lại.' using errcode = 'P0001';
  end if;

  v_effective_price := v_listing.price;

  if p_offer_id is not null then
    select * into v_offer
      from public.price_offers
     where id = p_offer_id
     for update;
    if not found then
      raise exception 'Không tìm thấy đề nghị giá.' using errcode = 'P0002';
    end if;
    if v_offer.listing_id <> v_listing.id or v_offer.buyer_id <> v_uid then
      raise exception 'Đề nghị giá không hợp lệ cho tài khoản hoặc tin đăng này.' using errcode = '42501';
    end if;
    if v_offer.status <> 'ACCEPTED' then
      raise exception 'Đề nghị giá chưa được chấp nhận hoặc đã được sử dụng.' using errcode = 'P0001';
    end if;
    if v_offer.expires_at <= now() then
      raise exception 'Đề nghị giá đã hết hạn 24 giờ.' using errcode = 'P0001';
    end if;
    v_effective_price := v_offer.offered_price;
  end if;

  select * into v_bank
    from public.bank_accounts
   where id = v_listing.bank_account_id and user_id = v_listing.seller_id;
  if not found then
    raise exception 'Người bán chưa có tài khoản nhận tiền hợp lệ.' using errcode = 'P0001';
  end if;

  select round(global_fee_rate * 10000)::integer, coalesce(fee_cap_vnd, 0)
    into v_global_bp, v_fee_cap
    from public.platform_settings
   where id = 1;
  v_global_bp := coalesce(v_global_bp, 0);
  v_fee_cap   := coalesce(v_fee_cap, 0);

  v_bp := case when v_is_mod then 0 else v_global_bp end;
  v_uncapped_fee := round(v_effective_price * v_bp / 10000.0)::bigint;

  if v_fee_cap > 0 and v_uncapped_fee > v_fee_cap then
    v_total_fee := v_fee_cap;
    v_fee_saved := v_uncapped_fee - v_fee_cap;
  else
    v_total_fee := v_uncapped_fee;
    v_fee_saved := 0;
  end if;

  if v_listing.fee_payer = 'BUYER' then
    v_buyer_fee  := v_total_fee;
    v_seller_fee := 0;
  elsif v_listing.fee_payer = 'SPLIT' then
    v_buyer_fee  := round(v_total_fee / 2.0)::bigint;
    v_seller_fee := v_total_fee - v_buyer_fee;
  else
    v_buyer_fee  := 0;
    v_seller_fee := v_total_fee;
  end if;

  if p_expected_amount is not null and p_expected_amount <> v_effective_price + v_buyer_fee then
    raise exception 'Giá vừa thay đổi (hiện là % đ). Hãy tải lại trang trước khi mua.', (v_effective_price + v_buyer_fee)
      using errcode = 'P0001';
  end if;

  loop
    begin
      insert into public.orders (
        payment_code, listing_id, listing_snapshot, buyer_id, seller_id,
        amount, platform_fee, seller_payout,
        list_price, fee_payer, fee_rate_bp, buyer_fee, seller_fee,
        fee_cap_vnd, fee_saved_amount, offer_id,
        recipient_name, phone, address, note, expires_at
      ) values (
        'CNTH' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
        v_listing.id,
        jsonb_build_object(
          'title', v_listing.title,
          'image', v_listing.images -> 0 ->> 'url',
          'price', v_effective_price
        ),
        v_uid, v_listing.seller_id,
        v_effective_price + v_buyer_fee, v_total_fee, v_effective_price - v_seller_fee,
        v_effective_price, v_listing.fee_payer, v_bp, v_buyer_fee, v_seller_fee,
        v_fee_cap, v_fee_saved, p_offer_id,
        btrim(p_recipient_name), btrim(p_phone), btrim(p_address), nullif(btrim(coalesce(p_note, '')), ''),
        now() + interval '15 minutes'
      )
      returning * into v_order;
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries >= 5 then raise; end if;
    end;
  end loop;

  insert into public.order_payouts (
    order_id, seller_id, bank_bin, bank_code, bank_name, account_number, account_name, amount
  ) values (
    v_order.id, v_listing.seller_id, v_bank.bank_bin, v_bank.bank_code, v_bank.bank_name,
    v_bank.account_number, v_bank.account_name, v_order.seller_payout
  );

  insert into public.order_refund_accounts (
    order_id, buyer_id, bank_bin, bank_code, bank_name, account_number, account_name
  ) values (
    v_order.id, v_uid, v_buyer_bank.bank_bin, v_buyer_bank.bank_code, v_buyer_bank.bank_name,
    v_buyer_bank.account_number, v_buyer_bank.account_name
  );

  update public.listings set status = 'reserved' where id = v_listing.id;

  if p_offer_id is not null then
    update public.price_offers
       set status   = 'ORDERED',
           order_id = v_order.id
     where id = p_offer_id;

    v_sys_msg_text := 'Đã tạo đơn hàng ' || v_order.payment_code || ' theo giá đã chốt ' ||
      trim(to_char(v_effective_price, 'FM999G999G999G990')) || ' đ.';

    insert into public.chat_messages (
      conversation_id, sender_id, message_type, body, offer_id, order_id
    ) values (
      v_offer.conversation_id, v_uid, 'SYSTEM', v_sys_msg_text, v_offer.id, v_order.id
    );

    update public.conversations
       set last_message_at      = now(),
           last_message_preview = v_sys_msg_text,
           last_sender_id       = v_uid,
           seller_unread_count  = seller_unread_count + 1
     where id = v_offer.conversation_id;
  end if;

  update public.price_offers
     set status = 'CANCELLED'
   where listing_id = v_listing.id
     and status in ('PENDING', 'ACCEPTED')
     and (p_offer_id is null or id <> p_offer_id);

  return v_order;
end;
$$;

create or replace function public.cancel_order(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid           uuid := (select auth.uid());
  v_order         public.orders%rowtype;
  v_seller_banned boolean := false;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập.' using errcode = '28000';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.buyer_id <> v_uid then
    raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0001';
  end if;
  if v_order.status <> 'PENDING_PAYMENT' then
    raise exception 'Chỉ hủy được đơn chưa thanh toán.' using errcode = 'P0001';
  end if;
  if v_order.paid_amount > 0 then
    raise exception 'Đơn đã ghi nhận một phần tiền chuyển khoản. Hãy chuyển nốt phần thiếu hoặc liên hệ quản trị viên.' using errcode = 'P0001';
  end if;

  update public.orders
     set status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'Người mua hủy đơn'
   where id = v_order.id
   returning * into v_order;

  select coalesce(is_banned, false) into v_seller_banned from public.profiles where id = v_order.seller_id;

  update public.listings
     set status = case when v_seller_banned then 'rejected'::public.listing_status else 'active'::public.listing_status end
   where id = v_order.listing_id and status = 'reserved';

  return v_order;
end;
$$;

create or replace function public.expire_order_if_due(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid           uuid := (select auth.uid());
  v_order         public.orders%rowtype;
  v_seller_banned boolean := false;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập.' using errcode = '28000';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or (v_order.buyer_id <> v_uid and v_order.seller_id <> v_uid) then
    raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0001';
  end if;

  if v_order.status = 'PENDING_PAYMENT' and v_order.paid_amount = 0 and v_order.expires_at < now() then
    update public.orders
       set status = 'EXPIRED', cancelled_at = now(), cancel_reason = 'Hết hạn thanh toán'
     where id = v_order.id
     returning * into v_order;

    select coalesce(is_banned, false) into v_seller_banned from public.profiles where id = v_order.seller_id;

    update public.listings
       set status = case when v_seller_banned then 'rejected'::public.listing_status else 'active'::public.listing_status end
     where id = v_order.listing_id and status = 'reserved';
  end if;

  return v_order;
end;
$$;

create or replace function public.expire_pending_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with expired as (
    update public.orders
       set status = 'EXPIRED', cancelled_at = now(), cancel_reason = 'Hết hạn thanh toán'
     where status = 'PENDING_PAYMENT'
       and paid_amount = 0
       and expires_at < now()
     returning id, listing_id, seller_id
  ), reopened as (
    update public.listings l
       set status = case
         when coalesce((select p.is_banned from public.profiles p where p.id = l.seller_id), false)
           then 'rejected'::public.listing_status
         else 'active'::public.listing_status
       end
      from expired e
     where l.id = e.listing_id and l.status = 'reserved'
     returning l.id
  )
  select count(*) into v_count from expired;

  return v_count;
end;
$$;

create or replace function public.admin_force_refund_order(p_order_id uuid, p_reason text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order  public.orders%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_admin() then
    raise exception 'Không đủ quyền.' using errcode = '42501';
  end if;
  if char_length(v_reason) not between 5 and 500 then
    raise exception 'Hãy nhập lý do hủy hoàn tiền (5–500 ký tự).' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0001';
  end if;
  if v_order.status not in ('PAID_HELD', 'SHIPPED')
     and not (v_order.status = 'PENDING_PAYMENT' and v_order.paid_amount > 0) then
    raise exception 'Chỉ áp dụng cho đơn đang giữ tiền (PAID_HELD), đang giao (SHIPPED) hoặc đơn thanh toán thiếu đang treo tiền.' using errcode = 'P0001';
  end if;

  update public.orders
     set status              = 'REFUNDED',
         cancelled_at        = now(),
         refund_requested_at = now(),
         cancel_reason       = v_reason,
         admin_note          = v_reason
   where id = v_order.id
   returning * into v_order;

  update public.listings
     set status = 'hidden'
   where id = v_order.listing_id
     and status = 'reserved';

  insert into public.admin_audit_log (admin_id, action, order_id, note)
  values ((select auth.uid()), 'ADMIN_FORCE_REFUND', v_order.id, v_reason);

  return v_order;
end;
$$;

create or replace function public.process_bank_transaction(
  p_provider         text,
  p_provider_tx_id   text,
  p_direction        text,
  p_amount           bigint,
  p_content          text,
  p_reference_code   text,
  p_account_number   text,
  p_transaction_date timestamptz,
  p_raw              jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx_id  uuid;
  v_code   text;
  v_order  public.orders%rowtype;
  v_status text;
  v_paid   bigint;
begin
  insert into public.transactions (
    provider, provider_tx_id, direction, amount, content, reference_code,
    account_number, transaction_date, match_status, raw
  ) values (
    p_provider, p_provider_tx_id, p_direction, p_amount, coalesce(p_content, ''), p_reference_code,
    p_account_number, coalesce(p_transaction_date, now()), 'UNMATCHED', coalesce(p_raw, '{}'::jsonb)
  )
  on conflict (provider, provider_tx_id) do nothing
  returning id into v_tx_id;

  if v_tx_id is null then
    return jsonb_build_object('result', 'DUPLICATE');
  end if;

  if p_direction <> 'in' or p_amount <= 0 then
    update public.transactions set match_status = 'IGNORED' where id = v_tx_id;
    return jsonb_build_object('result', 'IGNORED');
  end if;

  v_code := (regexp_match(upper(coalesce(p_content, '')), 'CNTH[0-9A-F]{8}'))[1];
  if v_code is null then
    return jsonb_build_object('result', 'UNMATCHED');
  end if;

  select * into v_order from public.orders where payment_code = v_code for update;
  if not found then
    return jsonb_build_object('result', 'UNMATCHED');
  end if;

  if v_order.status in ('CANCELLED', 'EXPIRED') then
    v_status := 'LATE_PAYMENT';
  elsif v_order.status = 'PENDING_PAYMENT' and v_order.paid_amount = 0 and v_order.expires_at < now() then
    v_status := 'LATE_PAYMENT';
  elsif v_order.status <> 'PENDING_PAYMENT' then
    v_status := 'EXTRA_PAYMENT';
  else
    v_paid := v_order.paid_amount + p_amount;
    if v_paid >= v_order.amount then
      v_status := case when v_paid > v_order.amount then 'OVERPAID' else 'MATCHED' end;
      update public.orders
         set status           = 'PAID_HELD',
             paid_amount      = v_paid,
             paid_at          = now(),
             ship_deadline_at = now() + interval '48 hours'
       where id = v_order.id;

      -- Đóng các cảnh báo UNDERPAID trước đó của cùng đơn hàng khi người mua đã chuyển bổ sung đủ
      update public.transactions
         set resolved_at   = now(),
             resolved_note = coalesce(resolved_note, 'Người mua đã chuyển bổ sung đủ số tiền.')
       where order_id = v_order.id
         and match_status = 'UNDERPAID'
         and resolved_at is null;
    else
      v_status := 'UNDERPAID';
      update public.orders set paid_amount = v_paid where id = v_order.id;
    end if;
  end if;

  update public.transactions
     set match_status = v_status,
         order_id     = v_order.id,
         buyer_id     = v_order.buyer_id,
         seller_id    = v_order.seller_id
   where id = v_tx_id;

  return jsonb_build_object('result', v_status, 'order_id', v_order.id);
end;
$$;

create or replace function public.admin_mark_transaction_resolved(p_tx_id uuid, p_note text)
returns public.transactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx   public.transactions%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
begin
  if not public.is_admin() then
    raise exception 'Không đủ quyền.' using errcode = '42501';
  end if;
  if char_length(v_note) not between 3 and 1000 then
    raise exception 'Hãy ghi chú cách xử lý (ví dụ mã giao dịch hoàn tiền), 3–1000 ký tự.' using errcode = '22023';
  end if;

  select * into v_tx from public.transactions where id = p_tx_id for update;
  if not found then
    raise exception 'Không tìm thấy giao dịch.' using errcode = 'P0001';
  end if;
  if v_tx.match_status not in ('UNDERPAID', 'LATE_PAYMENT', 'EXTRA_PAYMENT', 'UNMATCHED', 'OVERPAID') then
    raise exception 'Giao dịch này không thuộc nhóm cần tra soát.' using errcode = 'P0001';
  end if;
  if v_tx.resolved_at is not null then
    raise exception 'Giao dịch đã được đánh dấu xử lý trước đó.' using errcode = 'P0001';
  end if;

  update public.transactions
     set resolved_at = now(), resolved_by = (select auth.uid()), resolved_note = v_note
   where id = v_tx.id
   returning * into v_tx;

  -- Nếu Admin đã xử lý (hoàn phần chuyển thừa) của giao dịch OVERPAID, đưa paid_amount của đơn về đúng mức amount
  -- để tránh hoàn trùng phần tiền thừa nếu đơn bị hủy/khiếu nại về sau.
  if v_tx.match_status = 'OVERPAID' and v_tx.order_id is not null then
    update public.orders
       set paid_amount = least(paid_amount, amount)
     where id = v_tx.order_id
       and paid_amount > amount;
  end if;

  insert into public.admin_audit_log (admin_id, action, order_id, transaction_id, note)
  values ((select auth.uid()), 'RESOLVE_TRANSACTION', v_tx.order_id, v_tx.id, v_note);

  return v_tx;
end;
$$;

create or replace function public.mark_shipped(
  p_order_id          uuid,
  p_carrier           text,
  p_tracking_code     text,
  p_packing_video_url text
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_order    public.orders%rowtype;
  v_deadline timestamptz;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập.' using errcode = '28000';
  end if;
  if public.is_user_banned(v_uid) then
    raise exception 'Tài khoản của bạn đã bị khóa vĩnh viễn.' using errcode = 'P0001';
  end if;
  if p_carrier is null or char_length(btrim(p_carrier)) not between 2 and 60 then
    raise exception 'Hãy nhập đơn vị vận chuyển.' using errcode = '22023';
  end if;
  if p_tracking_code is null or char_length(btrim(p_tracking_code)) not between 3 and 60 then
    raise exception 'Hãy nhập mã vận đơn (3–60 ký tự).' using errcode = '22023';
  end if;
  if p_packing_video_url is null or btrim(p_packing_video_url) !~* '^https://[^[:space:]]+$' or char_length(btrim(p_packing_video_url)) > 500 then
    raise exception 'Link video test sản phẩm phải là URL https:// hợp lệ.' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.seller_id <> v_uid then
    raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0001';
  end if;
  if v_order.status <> 'PAID_HELD' then
    raise exception 'Chỉ gửi hàng khi sàn đã nhận tiền của người mua.' using errcode = 'P0001';
  end if;

  v_deadline := coalesce(v_order.ship_deadline_at, v_order.paid_at + interval '48 hours');
  if v_deadline is not null and now() > v_deadline then
    raise exception 'Đã quá thời hạn gửi hàng 48 giờ. Vui lòng liên hệ quản trị viên hoặc hủy đơn hoàn tiền.' using errcode = 'P0001';
  end if;

  update public.orders
     set status = 'SHIPPED', shipped_at = now(),
         carrier = btrim(p_carrier),
         tracking_code = btrim(p_tracking_code),
         packing_video_url = btrim(p_packing_video_url)
   where id = v_order.id
   returning * into v_order;

  return v_order;
end;
$$;

create or replace function public.open_dispute(
  p_order_id  uuid,
  p_reason    text,
  p_video_url text
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_order public.orders%rowtype;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập.' using errcode = '28000';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 10 and 1000 then
    raise exception 'Hãy mô tả lý do khiếu nại (10–1000 ký tự).' using errcode = '22023';
  end if;
  if p_video_url is null or btrim(p_video_url) !~* '^https://[^[:space:]]+$' or char_length(btrim(p_video_url)) > 500 then
    raise exception 'Link video mở hộp phải là URL https:// hợp lệ.' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.buyer_id <> v_uid then
    raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0001';
  end if;
  if v_order.status <> 'SHIPPED' then
    raise exception 'Chỉ khiếu nại được khi đơn đang giao.' using errcode = 'P0001';
  end if;

  update public.orders
     set status = 'DISPUTED', disputed_at = now(),
         dispute_reason = btrim(p_reason), dispute_video_url = btrim(p_video_url)
   where id = v_order.id
   returning * into v_order;

  return v_order;
end;
$$;

create or replace function public.seller_cancel_paid_order(
  p_order_id       uuid,
  p_reason         text,
  p_listing_action text default 'hidden'
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_order  public.orders%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập.' using errcode = '28000';
  end if;
  if char_length(v_reason) not between 5 and 500 then
    raise exception 'Hãy nhập lý do hủy đơn (5–500 ký tự).' using errcode = '22023';
  end if;
  if coalesce(p_listing_action, 'hidden') not in ('hidden', 'sold') then
    raise exception 'Trạng thái tin đăng sau hủy không hợp lệ.' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.seller_id <> v_uid then
    raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0001';
  end if;
  if v_order.status <> 'PAID_HELD' then
    raise exception 'Chỉ có thể hủy đơn khi đơn đang ở trạng thái đã thanh toán – chờ gửi hàng.' using errcode = 'P0001';
  end if;

  update public.orders
     set status              = 'REFUNDED',
         cancelled_at        = now(),
         refund_requested_at = now(),
         cancel_reason       = 'Người bán hủy đơn: ' || v_reason
   where id = v_order.id
   returning * into v_order;

  -- Gỡ approved_at để nếu người bán mở bán lại sau khi hủy đơn đã thanh toán thì bắt buộc phải duyệt lại
  update public.listings
     set status      = case when p_listing_action = 'sold' then 'sold'::public.listing_status else 'hidden'::public.listing_status end,
         approved_at = null
   where id = v_order.listing_id
     and status = 'reserved';

  return v_order;
end;
$$;

create or replace function public.admin_manual_confirm_payment(p_order_id uuid, p_note text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order         public.orders%rowtype;
  v_listing       public.listings%rowtype;
  v_note          text := btrim(coalesce(p_note, ''));
  v_buyer_banned  boolean := false;
  v_seller_banned boolean := false;
begin
  if not public.is_admin() then
    raise exception 'Không đủ quyền.' using errcode = '42501';
  end if;
  if char_length(v_note) not between 5 and 1000 then
    raise exception 'Hãy ghi chú căn cứ duyệt (ví dụ mã giao dịch ngân hàng), 5–1000 ký tự.' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Không tìm thấy đơn hàng.' using errcode = 'P0001';
  end if;

  if v_order.status = 'PENDING_PAYMENT' then
    null;
  elsif v_order.status = 'EXPIRED' then
    select coalesce(is_banned, false) into v_buyer_banned from public.profiles where id = v_order.buyer_id;
    select coalesce(is_banned, false) into v_seller_banned from public.profiles where id = v_order.seller_id;
    if v_buyer_banned or v_seller_banned then
      raise exception 'Tài khoản mua hoặc bán đã bị khóa — không thể khôi phục đơn, hãy hoàn tiền thủ công.' using errcode = 'P0001';
    end if;

    select * into v_listing from public.listings where id = v_order.listing_id for update;
    if not found or v_listing.status <> 'active' or not v_listing.ship_cod or v_listing.bank_account_id is null then
      raise exception 'Tin đã được người khác đặt hoặc không còn đủ điều kiện. Không thể khôi phục đơn — hãy hoàn tiền thủ công.' using errcode = 'P0001';
    end if;

    update public.listings set status = 'reserved' where id = v_listing.id;

    update public.price_offers
       set status = 'CANCELLED'
     where listing_id = v_listing.id
       and status in ('PENDING', 'ACCEPTED')
       and (v_order.offer_id is null or id <> v_order.offer_id);
  else
    raise exception 'Chỉ duyệt thủ công đơn chờ thanh toán hoặc đơn vừa hết hạn.' using errcode = 'P0001';
  end if;

  update public.orders
     set status           = 'PAID_HELD',
         paid_amount      = greatest(paid_amount, amount),
         paid_at          = now(),
         ship_deadline_at = now() + interval '48 hours',
         cancelled_at     = null,
         cancel_reason    = null,
         admin_note       = v_note
   where id = v_order.id
   returning * into v_order;

  insert into public.admin_audit_log (admin_id, action, order_id, note)
  values ((select auth.uid()), 'MANUAL_CONFIRM_PAYMENT', v_order.id, v_note);

  return v_order;
end;
$$;

create or replace function public.admin_mark_paid_out(p_order_id uuid, p_reference text default null)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order  public.orders%rowtype;
  v_payout public.order_payouts%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Không đủ quyền.' using errcode = '42501';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.status <> 'COMPLETED' then
    raise exception 'Chỉ giải ngân cho đơn đã hoàn tất.' using errcode = 'P0001';
  end if;

  select * into v_payout from public.order_payouts where order_id = v_order.id for update;
  if not found then
    raise exception 'Không tìm thấy bản ghi giải ngân.' using errcode = 'P0001';
  end if;

  update public.orders set status = 'PAID_OUT' where id = v_order.id returning * into v_order;
  update public.order_payouts
     set status = 'DONE', paid_out_at = now(), reference = left(p_reference, 120)
   where order_id = v_order.id;

  insert into public.admin_audit_log (admin_id, action, order_id, target_user_id, note)
  values ((select auth.uid()), 'MARK_PAID_OUT', v_order.id, v_order.seller_id, left(p_reference, 120));

  return v_order;
end;
$$;

create or replace function public.admin_review_listing(
  p_listing_id uuid,
  p_decision   text,
  p_reason     text default null
)
returns public.listings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing       public.listings%rowtype;
  v_reason        text := btrim(coalesce(p_reason, ''));
  v_seller_banned boolean := false;
begin
  if not public.is_admin() then
    raise exception 'Không đủ quyền.' using errcode = '42501';
  end if;
  if p_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Quyết định không hợp lệ.' using errcode = '22023';
  end if;
  if p_decision = 'REJECT' and char_length(v_reason) not between 5 and 500 then
    raise exception 'Hãy nhập lý do từ chối (5–500 ký tự) để người bán sửa lại.' using errcode = '22023';
  end if;

  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found or v_listing.status::text <> 'pending_review' then
    raise exception 'Chỉ duyệt được tin đang ở trạng thái chờ duyệt.' using errcode = 'P0001';
  end if;

  if p_decision = 'APPROVE' then
    select coalesce(is_banned, false) into v_seller_banned from public.profiles where id = v_listing.seller_id;
    if v_seller_banned then
      raise exception 'Tài khoản người bán đã bị khóa vĩnh viễn — không thể duyệt hiển thị tin này.' using errcode = 'P0001';
    end if;

    update public.listings
       set status = 'active', approved_at = now(), rejection_reason = null,
           reviewed_by = (select auth.uid()), reviewed_at = now()
     where id = p_listing_id
     returning * into v_listing;
  else
    update public.listings
       set status = 'rejected', rejection_reason = v_reason,
           reviewed_by = (select auth.uid()), reviewed_at = now()
     where id = p_listing_id
     returning * into v_listing;
  end if;

  insert into public.admin_audit_log (admin_id, action, listing_id, target_user_id, note)
  values ((select auth.uid()), 'REVIEW_LISTING_' || p_decision, p_listing_id, v_listing.seller_id, nullif(v_reason, ''));

  return v_listing;
end;
$$;

create or replace function public.trg_orders_notify_fn()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := coalesce(new.listing_snapshot->>'title', new.payment_code, 'Đơn hàng');
  v_href  text := '/orders/' || new.id::text;
begin
  if new.status::text = 'REFUNDED' and old.refund_completed_at is null and new.refund_completed_at is not null then
    perform public.push_user_notification(
      new.buyer_id,
      'ORDER',
      'Đã chuyển khoản hoàn tiền',
      format('Hoàn tiền cho đơn "%s" (%s) đã được chuyển khoản hoàn tất.', v_title, new.payment_code),
      v_href,
      'order-refund-done-' || new.id::text
    );
    return null;
  end if;

  if new.status::text is not distinct from old.status::text then
    return null;
  end if;

  if new.status::text = 'PAID_HELD' then
    perform public.push_user_notification(
      new.seller_id,
      'ORDER',
      'Đơn hàng mới đã thanh toán',
      format('Đơn "%s" (%s) đã được giữ tiền. Hãy quay video đóng gói 6 mặt và gửi hàng.', v_title, new.payment_code),
      v_href,
      'order-paid-' || new.id::text
    );
  elsif new.status::text = 'SHIPPED' then
    perform public.push_user_notification(
      new.buyer_id,
      'ORDER',
      'Đơn hàng đang được giao',
      format('"%s" đã được gửi đi%s. Nhớ quay video mở hộp đủ 6 mặt.',
        v_title,
        case when coalesce(new.carrier, '') <> '' and coalesce(new.tracking_code, '') <> ''
          then format(' (%s: %s)', new.carrier, new.tracking_code)
          else ''
        end
      ),
      v_href,
      'order-shipped-' || new.id::text
    );
  elsif new.status::text = 'COMPLETED' then
    perform public.push_user_notification(
      new.seller_id,
      'ORDER',
      'Người mua đã xác nhận nhận hàng',
      format('Đơn "%s" đã hoàn tất và chờ giải ngân. Bạn có thể gửi đánh giá đối tác.', v_title),
      v_href,
      'order-completed-seller-' || new.id::text
    );
    perform public.push_user_notification(
      new.buyer_id,
      'ORDER',
      'Đơn hàng đã hoàn tất',
      format('Đơn "%s" đã hoàn tất. Bạn có thể đánh giá người bán trong chi tiết đơn.', v_title),
      v_href,
      'order-completed-buyer-' || new.id::text
    );
  elsif new.status::text = 'PAID_OUT' then
    perform public.push_user_notification(
      new.seller_id,
      'ORDER',
      'Đã giải ngân thành công',
      format('Tiền đơn "%s" (%s đ) đã được chuyển về tài khoản của bạn.',
        v_title, trim(to_char(new.seller_payout, 'FM999G999G999G990'))),
      v_href,
      'order-paidout-' || new.id::text
    );
  elsif new.status::text = 'DISPUTED' then
    perform public.push_user_notification(
      new.seller_id,
      'ORDER',
      'Đơn hàng đang có khiếu nại',
      format('Người mua đã mở khiếu nại cho đơn "%s" (%s). Vui lòng theo dõi chi tiết đơn.', v_title, new.payment_code),
      v_href,
      'order-disputed-' || new.id::text
    );
  elsif new.status::text = 'REFUNDED' then
    perform public.push_user_notification(
      new.buyer_id,
      'ORDER',
      'Đơn hàng đã chuyển sang hoàn tiền',
      format('Đơn "%s" (%s) đã được hủy hoặc xử lý hoàn tiền.', v_title, new.payment_code),
      v_href,
      'order-refunded-buyer-' || new.id::text
    );
  end if;

  return null;
end;
$$;

drop trigger if exists trg_orders_notify on public.orders;
create trigger trg_orders_notify
  after update of status, refund_completed_at on public.orders
  for each row execute function public.trg_orders_notify_fn();

-- ---------------------------------------------------------------------
-- 5. C5 + H3 + H9 + M9: Anti-poisoning fingerprint, chuẩn hóa blacklist, ẩn cột nhạy cảm với anon
-- ---------------------------------------------------------------------
alter table public.user_warnings add column if not exists cleared_at timestamptz;

create or replace function public.normalize_ban_value(p_type text, p_value text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := btrim(coalesce(p_value, ''));
begin
  if v = '' then
    return '';
  end if;
  if p_type = 'facebook_url' then
    v := lower(v);
    v := regexp_replace(v, '[?#].*$', '');
    v := regexp_replace(v, '^https?://', '');
    v := regexp_replace(v, '^(www\.|m\.|mbasic\.|web\.)+', '');
    v := regexp_replace(v, '^fb\.com/', 'facebook.com/');
    v := regexp_replace(v, '/+$', '');
    return v;
  elsif p_type = 'phone' then
    v := regexp_replace(v, '[^0-9]', '', 'g');
    if char_length(v) = 11 and left(v, 2) = '84' then
      v := '0' || substr(v, 3);
    end if;
    return v;
  elsif p_type = 'email' then
    return lower(v);
  elsif p_type = 'bank_account' then
    return upper(regexp_replace(v, '\s+', '', 'g'));
  else
    return v;
  end if;
end;
$$;

-- Chuẩn hóa lại các dòng phone / facebook_url cũ trong banned_entities (idempotent)
do $$
declare
  r      record;
  v_norm text;
begin
  for r in
    select id, entity_type, entity_value
      from public.banned_entities
     where entity_type in ('phone', 'facebook_url')
  loop
    v_norm := public.normalize_ban_value(r.entity_type, r.entity_value);
    if v_norm <> '' and v_norm <> r.entity_value then
      if exists (
        select 1 from public.banned_entities
         where entity_type = r.entity_type and entity_value = v_norm and id <> r.id
      ) then
        delete from public.banned_entities where id = r.id;
      else
        update public.banned_entities set entity_value = v_norm where id = r.id;
      end if;
    end if;
  end loop;
end $$;

create or replace function public._ban_user_internal(
  p_user_id  uuid,
  p_reason   text,
  p_actor_id uuid default null
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_reason  text := left(btrim(coalesce(p_reason, 'Vi phạm quy định VAHA Market')), 1000);
  v_email   text;
  v_phone   text;
  v_fb      text;
begin
  if exists (select 1 from public.admins where user_id = p_user_id) then
    raise exception 'Không thể khóa tài khoản Quản trị viên.' using errcode = 'P0001';
  end if;

  update public.profiles
     set is_banned  = true,
         is_mod     = false,
         banned_at  = coalesce(banned_at, now()),
         ban_reason = v_reason,
         banned_by  = coalesce(p_actor_id, banned_by)
   where id = p_user_id
   returning * into v_profile;

  if not found then
    raise exception 'Không tìm thấy thành viên.' using errcode = 'P0001';
  end if;

  update public.listings
     set status           = 'rejected',
         rejection_reason = 'Tài khoản đã bị khóa vĩnh viễn do vi phạm quy định sàn',
         reviewed_by      = p_actor_id,
         reviewed_at      = now()
   where seller_id = p_user_id
     and status::text in ('active', 'pending_review', 'hidden');

  -- Thu hồi quyền Web Push, tắt săn kèo và hủy đề nghị giá đang mở
  delete from public.push_subscriptions where user_id = p_user_id;
  update public.saved_searches set is_active = false where user_id = p_user_id and is_active = true;
  update public.price_offers
     set status       = 'CANCELLED',
         responded_at = coalesce(responded_at, now())
   where (buyer_id = p_user_id or seller_id = p_user_id)
     and status in ('PENDING', 'ACCEPTED');

  -- Chỉ đưa tối đa 5 thiết bị gần nhất hợp lệ vào danh sách đen
  insert into public.banned_entities (entity_type, entity_value, reason, source_user_id, created_by)
  select 'fingerprint', btrim(d.visitor_id), v_reason, p_user_id, p_actor_id
    from (
      select visitor_id, last_seen_at
        from public.user_devices
       where user_id = p_user_id
         and btrim(visitor_id) ~ '^[A-Za-z0-9_-]{16,128}$'
         and btrim(visitor_id) not like 'fb_%'
       order by last_seen_at desc
       limit 5
    ) d
  on conflict (entity_type, entity_value) do nothing;

  -- Tài khoản ngân hàng hiện có và lịch sử giải ngân/hoàn tiền
  insert into public.banned_entities (entity_type, entity_value, reason, source_user_id, created_by)
  select 'bank_account',
         public.normalize_ban_value('bank_account', b.bank_bin || ':' || b.account_number),
         v_reason, p_user_id, p_actor_id
    from public.bank_accounts b
   where b.user_id = p_user_id
     and btrim(b.account_number) <> ''
  on conflict (entity_type, entity_value) do nothing;

  insert into public.banned_entities (entity_type, entity_value, reason, source_user_id, created_by)
  select 'bank_account',
         public.normalize_ban_value('bank_account', op.bank_bin || ':' || op.account_number),
         v_reason, p_user_id, p_actor_id
    from public.order_payouts op
   where op.seller_id = p_user_id
     and btrim(op.bank_bin) <> ''
     and btrim(op.account_number) <> ''
  on conflict (entity_type, entity_value) do nothing;

  insert into public.banned_entities (entity_type, entity_value, reason, source_user_id, created_by)
  select 'bank_account',
         public.normalize_ban_value('bank_account', r.bank_bin || ':' || r.account_number),
         v_reason, p_user_id, p_actor_id
    from public.order_refund_accounts r
   where r.buyer_id = p_user_id
     and btrim(r.bank_bin) <> ''
     and btrim(r.account_number) <> ''
  on conflict (entity_type, entity_value) do nothing;

  v_fb := public.normalize_ban_value('facebook_url', v_profile.facebook_url);
  if v_fb <> '' then
    insert into public.banned_entities (entity_type, entity_value, reason, source_user_id, created_by)
    values ('facebook_url', v_fb, v_reason, p_user_id, p_actor_id)
    on conflict (entity_type, entity_value) do nothing;
  end if;

  select public.normalize_ban_value('phone', c.phone)
    into v_phone
    from public.profile_contacts c
   where c.user_id = p_user_id;

  if coalesce(v_phone, '') <> '' then
    insert into public.banned_entities (entity_type, entity_value, reason, source_user_id, created_by)
    values ('phone', v_phone, v_reason, p_user_id, p_actor_id)
    on conflict (entity_type, entity_value) do nothing;
  end if;

  select public.normalize_ban_value('email', u.email)
    into v_email
    from auth.users u
   where u.id = p_user_id;

  if coalesce(v_email, '') <> '' then
    insert into public.banned_entities (entity_type, entity_value, reason, source_user_id, created_by)
    values ('email', v_email, v_reason, p_user_id, p_actor_id)
    on conflict (entity_type, entity_value) do nothing;
  end if;

  return v_profile;
end;
$$;

create or replace function public.register_device_and_check_ban(
  p_visitor_id text,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid           uuid := (select auth.uid());
  v_vid           text := left(btrim(coalesce(p_visitor_id, '')), 128);
  v_ua            text := nullif(left(btrim(coalesce(p_user_agent, '')), 500), '');
  v_valid_vid     boolean;
  v_profile       public.profiles%rowtype;
  v_email         text;
  v_is_admin      boolean := false;
  v_email_matched boolean := false;
  v_device_count  integer := 0;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập.' using errcode = '28000';
  end if;

  v_valid_vid := (v_vid ~ '^[A-Za-z0-9_-]{16,128}$' and v_vid not like 'fb_%');

  select * into v_profile from public.profiles where id = v_uid;
  select exists (select 1 from public.admins where user_id = v_uid) into v_is_admin;

  -- Chỉ ghi nhận thiết bị nếu chưa bị khóa (ngăn tài khoản bị khóa bơm visitor_id giả để đầu độc bảng banned_entities)
  if v_valid_vid and not coalesce(v_profile.is_banned, false) then
    if exists (select 1 from public.user_devices where user_id = v_uid and visitor_id = v_vid) then
      update public.user_devices
         set last_seen_at = now(),
             user_agent   = coalesce(v_ua, user_agent)
       where user_id = v_uid and visitor_id = v_vid;
    else
      select count(*) into v_device_count from public.user_devices where user_id = v_uid;
      if v_device_count < 20 then
        insert into public.user_devices (user_id, visitor_id, user_agent)
        values (v_uid, v_vid, v_ua)
        on conflict (user_id, visitor_id) do update
          set last_seen_at = now(),
              user_agent   = coalesce(excluded.user_agent, public.user_devices.user_agent);
      end if;
    end if;
  end if;

  if v_is_admin then
    return jsonb_build_object(
      'is_banned',     false,
      'ban_reason',    null,
      'banned_at',     null,
      'warning_count', coalesce(v_profile.warning_count, 0),
      'auto_banned',   false
    );
  end if;

  if coalesce(v_profile.is_banned, false) then
    return jsonb_build_object(
      'is_banned',     true,
      'ban_reason',    v_profile.ban_reason,
      'banned_at',     v_profile.banned_at,
      'warning_count', v_profile.warning_count,
      'auto_banned',   false
    );
  end if;

  -- Email khớp danh sách đen -> tự động Ban ngay
  select public.normalize_ban_value('email', u.email)
    into v_email
    from auth.users u
   where u.id = v_uid;

  if coalesce(v_email, '') <> '' and exists (
    select 1 from public.banned_entities
     where entity_type = 'email' and entity_value = v_email
  ) then
    v_email_matched := true;
  end if;

  if v_email_matched then
    v_profile := public._ban_user_internal(
      v_uid,
      'Phát hiện tạo tài khoản mới từ email đã bị khóa trên VAHA Market',
      null
    );

    insert into public.admin_audit_log (admin_id, action, target_user_id, note)
    values (null, 'AUTO_BAN_BLACKLISTED_DEVICE', v_uid, 'email_blacklist_match; visitor_id=' || coalesce(v_vid, ''));

    return jsonb_build_object(
      'is_banned',     true,
      'ban_reason',    v_profile.ban_reason,
      'banned_at',     v_profile.banned_at,
      'warning_count', v_profile.warning_count,
      'auto_banned',   true
    );
  end if;

  -- Nếu chỉ trùng visitor_id trong danh sách đen: KHÔNG tự động Ban oan, ghi cờ kiểm duyệt cho Admin (tối đa 1 lần / 24h)
  if v_valid_vid and exists (
    select 1 from public.banned_entities
     where entity_type = 'fingerprint' and entity_value = v_vid
  ) then
    if not exists (
      select 1
        from public.admin_audit_log
       where action = 'SUSPECTED_BANNED_DEVICE'
         and target_user_id = v_uid
         and created_at >= now() - interval '24 hours'
    ) then
      insert into public.admin_audit_log (admin_id, action, target_user_id, note)
      values (null, 'SUSPECTED_BANNED_DEVICE', v_uid, 'Trùng mã thiết bị trong danh sách đen (cần Admin xác minh): ' || v_vid);
    end if;
  end if;

  return jsonb_build_object(
    'is_banned',     false,
    'ban_reason',    null,
    'banned_at',     null,
    'warning_count', coalesce(v_profile.warning_count, 0),
    'auto_banned',   false
  );
end;
$$;

create or replace function public.admin_unban_user(p_user_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_email   text;
  v_phone   text;
  v_fb      text;
begin
  if not public.is_admin() then
    raise exception 'Không đủ quyền.' using errcode = '42501';
  end if;

  update public.profiles
     set is_banned     = false,
         banned_at     = null,
         ban_reason    = null,
         banned_by     = null,
         warning_count = 0
   where id = p_user_id
   returning * into v_profile;

  if not found then
    raise exception 'Không tìm thấy thành viên.' using errcode = 'P0001';
  end if;

  update public.user_warnings
     set cleared_at = now()
   where user_id = p_user_id
     and cleared_at is null;

  -- Xóa dấu vết của chính người dùng này (không làm ảnh hưởng người khác dùng chung thiết bị)
  select public.normalize_ban_value('email', u.email) into v_email from auth.users u where u.id = p_user_id;
  select public.normalize_ban_value('phone', c.phone) into v_phone from public.profile_contacts c where c.user_id = p_user_id;
  v_fb := public.normalize_ban_value('facebook_url', v_profile.facebook_url);

  delete from public.banned_entities
   where (entity_type <> 'fingerprint' and source_user_id = p_user_id)
      or (entity_type = 'email' and coalesce(v_email, '') <> '' and entity_value = v_email)
      or (entity_type = 'phone' and coalesce(v_phone, '') <> '' and entity_value = v_phone)
      or (entity_type = 'facebook_url' and coalesce(v_fb, '') <> '' and entity_value = v_fb)
      or (
        entity_type = 'bank_account'
        and entity_value in (
          select public.normalize_ban_value('bank_account', b.bank_bin || ':' || b.account_number)
            from public.bank_accounts b
           where b.user_id = p_user_id
        )
      )
      or (
        entity_type = 'fingerprint'
        and (
          source_user_id = p_user_id
          or entity_value in (select visitor_id from public.user_devices where user_id = p_user_id)
        )
        and not exists (
          select 1
            from public.user_devices ud
            join public.profiles op on op.id = ud.user_id
           where ud.visitor_id = public.banned_entities.entity_value
             and ud.user_id <> p_user_id
             and op.is_banned = true
        )
      );

  insert into public.admin_audit_log (admin_id, action, target_user_id, note)
  values ((select auth.uid()), 'UNBAN_USER', p_user_id, 'Gỡ khóa tài khoản, reset cảnh báo về 0 và dọn dấu vết khỏi danh sách đen.');

  return v_profile;
end;
$$;

create or replace function public.admin_set_mod(p_user_id uuid, p_is_mod boolean)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Không đủ quyền.' using errcode = '42501';
  end if;
  if p_is_mod is null then
    raise exception 'Thiếu giá trị Mod.' using errcode = '22023';
  end if;

  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Không tìm thấy thành viên.' using errcode = 'P0001';
  end if;
  if p_is_mod and v_profile.is_banned then
    raise exception 'Không thể gắn huy hiệu Mod cho tài khoản đang bị khóa.' using errcode = 'P0001';
  end if;

  update public.profiles set is_mod = p_is_mod where id = p_user_id returning * into v_profile;

  insert into public.admin_audit_log (admin_id, action, target_user_id, note)
  values ((select auth.uid()), case when p_is_mod then 'GRANT_MOD' else 'REVOKE_MOD' end, p_user_id, null);

  return v_profile;
end;
$$;

create or replace function public.admin_issue_warning(
  p_user_id    uuid,
  p_reason     text,
  p_listing_id uuid default null,
  p_order_id   uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason      text := btrim(coalesce(p_reason, ''));
  v_profile     public.profiles%rowtype;
  v_auto_banned boolean := false;
  v_combined    text;
begin
  if not public.is_admin() then
    raise exception 'Không đủ quyền.' using errcode = '42501';
  end if;
  if char_length(v_reason) not between 3 and 1000 then
    raise exception 'Hãy nhập lý do cảnh báo (3–1000 ký tự).' using errcode = '22023';
  end if;
  if exists (select 1 from public.admins where user_id = p_user_id) then
    raise exception 'Không thể gửi cảnh báo cho tài khoản Quản trị viên.' using errcode = 'P0001';
  end if;

  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Không tìm thấy thành viên.' using errcode = 'P0001';
  end if;

  insert into public.user_warnings (user_id, reason, listing_id, order_id, created_by)
  values (p_user_id, v_reason, p_listing_id, p_order_id, (select auth.uid()));

  update public.profiles
     set warning_count = warning_count + 1
   where id = p_user_id
   returning * into v_profile;

  insert into public.admin_audit_log (admin_id, action, target_user_id, listing_id, order_id, note)
  values (
    (select auth.uid()),
    'ISSUE_WARNING',
    p_user_id,
    p_listing_id,
    p_order_id,
    format('Cảnh báo #%s: %s', v_profile.warning_count, v_reason)
  );

  if v_profile.warning_count >= 3 and not v_profile.is_banned then
    select 'Tự động khóa vĩnh viễn do đạt 3 lần cảnh báo: ' || string_agg(w.reason, ' | ' order by w.created_at asc)
      into v_combined
      from (
        select reason, created_at
          from public.user_warnings
         where user_id = p_user_id
           and cleared_at is null
         order by created_at desc
         limit 3
      ) w;

    v_profile := public._ban_user_internal(
      p_user_id,
      'Tài khoản bị khóa vĩnh viễn do đạt 3 lần cảnh báo vi phạm quy định sàn.',
      (select auth.uid())
    );
    v_auto_banned := true;

    insert into public.admin_audit_log (admin_id, action, target_user_id, note)
    values (
      (select auth.uid()),
      'AUTO_BAN_3_STRIKES',
      p_user_id,
      left(coalesce(v_combined, 'Tự động khóa vĩnh viễn do đạt 3 lần cảnh báo.'), 1000)
    );
  end if;

  return jsonb_build_object(
    'profile',       to_jsonb(v_profile),
    'warning_count', v_profile.warning_count,
    'auto_banned',   v_auto_banned
  );
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name          text;
  v_avatar        text;
  v_email         text;
  v_email_banned  boolean := false;
begin
  v_name := left(
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Người dùng mới'
    ),
    60
  );
  v_avatar := left(
    coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture'),
    500
  );

  v_email := public.normalize_ban_value('email', new.email);
  if v_email <> '' then
    select exists (
      select 1
        from public.banned_entities
       where entity_type = 'email'
         and entity_value = v_email
    ) into v_email_banned;
  end if;

  insert into public.profiles (
    id, display_name, avatar_url, is_banned, banned_at, ban_reason
  ) values (
    new.id,
    v_name,
    v_avatar,
    v_email_banned,
    case when v_email_banned then now() else null end,
    case when v_email_banned then 'Email nằm trong danh sách hạn chế của VAHA Market.' else null end
  )
  on conflict (id) do nothing;

  insert into public.profile_contacts (user_id, email)
  values (new.id, new.email)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

-- H3: Thu hẹp quyền SELECT cho anon (ẩn ban_reason, warning_count, UUID Admin)
revoke select on table public.profiles from anon;
grant select (
  id, display_name, avatar_url, bio, sold_count, bought_count,
  is_mod, facebook_url, is_banned, seller_rating_avg, seller_rating_count,
  created_at, updated_at
) on table public.profiles to anon;

revoke select on table public.listings from anon;
grant select (
  id, seller_id, title, description, price, original_price, fee_payer,
  category, condition, brand, province, box_status, ship_cod, images,
  bank_account_id, status, verification_image_url, approved_at, reviewed_at,
  search_text, bumped_at, bump_count, expires_at, expired_at,
  created_at, updated_at
) on table public.listings to anon;

revoke select on table public.platform_settings from anon;
grant select (id, global_fee_rate, fee_cap_vnd, updated_at) on table public.platform_settings to anon;

-- ---------------------------------------------------------------------
-- 6. M3 + M4 + M5 + M6 + H9: Chat RLS, Offers, Saved Searches, Audit Log
-- ---------------------------------------------------------------------
-- M4: Bỏ nhánh `or public.is_admin()` khỏi RLS SELECT bảng chat để Admin bắt buộc đi qua RPC có ghi audit log
drop policy if exists "conversations_select_party_or_admin" on public.conversations;
create policy "conversations_select_party_or_admin" on public.conversations
  for select to authenticated
  using (
    buyer_id = (select auth.uid())
    or seller_id = (select auth.uid())
  );

drop policy if exists "price_offers_select_party_or_admin" on public.price_offers;
create policy "price_offers_select_party_or_admin" on public.price_offers
  for select to authenticated
  using (
    buyer_id = (select auth.uid())
    or seller_id = (select auth.uid())
  );

drop policy if exists "chat_messages_select_party_or_admin" on public.chat_messages;
create policy "chat_messages_select_party_or_admin" on public.chat_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.conversations c
       where c.id = chat_messages.conversation_id
         and (
           c.buyer_id = (select auth.uid())
           or c.seller_id = (select auth.uid())
         )
    )
  );

create or replace function public.toggle_block_conversation(
  p_conversation_id uuid,
  p_blocked         boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_conv     public.conversations%rowtype;
  v_msg      public.chat_messages%rowtype;
  v_sys_text text;
  v_want     boolean := coalesce(p_blocked, false);
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập.' using errcode = '28000';
  end if;
  if public.is_user_banned(v_uid) then
    raise exception 'Tài khoản của bạn đã bị khóa vĩnh viễn.' using errcode = 'P0001';
  end if;

  select * into v_conv from public.conversations where id = p_conversation_id for update;
  if not found then
    raise exception 'Không tìm thấy cuộc trò chuyện.' using errcode = 'P0002';
  end if;

  if v_conv.buyer_id <> v_uid and v_conv.seller_id <> v_uid then
    raise exception 'Bạn không thuộc cuộc trò chuyện này.' using errcode = '42501';
  end if;

  if v_conv.is_blocked and v_conv.blocked_by <> v_uid and not v_want then
    raise exception 'Chỉ người đã chặn mới có thể bỏ chặn cuộc trò chuyện này.' using errcode = '42501';
  end if;

  -- Lũy đẳng: tránh chèn tin SYSTEM trùng lặp nếu trạng thái chặn không đổi
  if v_conv.is_blocked = v_want then
    return jsonb_build_object('conversation', to_jsonb(v_conv), 'message', null);
  end if;

  if v_want then
    update public.conversations
       set is_blocked = true,
           blocked_by = v_uid
     where id = p_conversation_id
     returning * into v_conv;
    v_sys_text := 'Một bên đã tạm chặn gửi tin mới trong cuộc trò chuyện này.';
  else
    update public.conversations
       set is_blocked = false,
           blocked_by = null
     where id = p_conversation_id
     returning * into v_conv;
    v_sys_text := 'Đã bỏ chặn cuộc trò chuyện.';
  end if;

  insert into public.chat_messages (conversation_id, sender_id, message_type, body)
  values (p_conversation_id, v_uid, 'SYSTEM', v_sys_text)
  returning * into v_msg;

  update public.conversations
     set last_message_at      = v_msg.created_at,
         last_message_preview = v_sys_text,
         last_sender_id       = v_uid
   where id = p_conversation_id
   returning * into v_conv;

  return jsonb_build_object('conversation', to_jsonb(v_conv), 'message', to_jsonb(v_msg));
end;
$$;

create or replace function public.respond_price_offer(
  p_offer_id uuid,
  p_action   text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid           uuid := (select auth.uid());
  v_action        text := upper(btrim(coalesce(p_action, '')));
  v_offer         public.price_offers%rowtype;
  v_conv          public.conversations%rowtype;
  v_listing       public.listings%rowtype;
  v_msg           public.chat_messages%rowtype;
  v_sys_text      text;
  v_other_id      uuid;
  v_other_banned  boolean := false;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập.' using errcode = '28000';
  end if;
  if public.is_user_banned(v_uid) then
    raise exception 'Tài khoản của bạn đã bị khóa vĩnh viễn.' using errcode = 'P0001';
  end if;
  if v_action not in ('ACCEPT', 'DECLINE', 'CANCEL') then
    raise exception 'Hành động không hợp lệ.' using errcode = '22023';
  end if;

  select * into v_offer from public.price_offers where id = p_offer_id for update;
  if not found then
    raise exception 'Không tìm thấy đề nghị giá.' using errcode = 'P0002';
  end if;

  if v_offer.buyer_id <> v_uid and v_offer.seller_id <> v_uid then
    raise exception 'Bạn không thuộc giao dịch này.' using errcode = '42501';
  end if;

  select * into v_conv from public.conversations where id = v_offer.conversation_id for share;
  if found and v_conv.is_blocked and v_action in ('ACCEPT', 'DECLINE') then
    raise exception 'Cuộc trò chuyện đang bị chặn — không thể phản hồi đề nghị giá.' using errcode = 'P0001';
  end if;

  if v_offer.status in ('PENDING', 'ACCEPTED') and v_offer.expires_at <= now() then
    raise exception 'Đề nghị giá này đã hết hạn 24 giờ.' using errcode = 'P0001';
  end if;

  if v_action in ('ACCEPT', 'DECLINE') then
    if v_offer.status <> 'PENDING' then
      raise exception 'Chỉ có thể phản hồi đề nghị giá đang chờ.' using errcode = 'P0001';
    end if;
    if v_offer.proposer_id = v_uid then
      raise exception 'Bạn không thể tự phản hồi đề nghị giá do chính mình gửi.' using errcode = '42501';
    end if;

    if v_action = 'ACCEPT' then
      v_other_id := case when v_offer.buyer_id = v_uid then v_offer.seller_id else v_offer.buyer_id end;
      select coalesce(is_banned, false) into v_other_banned from public.profiles where id = v_other_id;
      if v_other_banned then
        raise exception 'Đối tác trong giao dịch này hiện bị hạn chế tài khoản.' using errcode = 'P0001';
      end if;

      select * into v_listing from public.listings where id = v_offer.listing_id for share;
      if not found or v_listing.status::text <> 'active' or not v_listing.ship_cod then
        raise exception 'Sản phẩm hiện không còn mở bán qua trung gian.' using errcode = 'P0001';
      end if;

      update public.price_offers
         set status       = 'ACCEPTED',
             responded_at = now(),
             expires_at   = now() + interval '24 hours'
       where id = p_offer_id
       returning * into v_offer;

      v_sys_text := 'Đã chấp nhận mức giá ' || trim(to_char(v_offer.offered_price, 'FM999G999G999G990')) || ' đ (hiệu lực 24 giờ).';
    else
      update public.price_offers
         set status       = 'DECLINED',
             responded_at = now()
       where id = p_offer_id
       returning * into v_offer;

      v_sys_text := 'Đã từ chối đề nghị giá ' || trim(to_char(v_offer.offered_price, 'FM999G999G999G990')) || ' đ.';
    end if;
  else
    if v_offer.status = 'PENDING' and v_offer.proposer_id <> v_uid then
      raise exception 'Chỉ người gửi đề nghị mới có thể hủy đề nghị đang chờ.' using errcode = '42501';
    end if;
    if v_offer.status not in ('PENDING', 'ACCEPTED') then
      raise exception 'Đề nghị giá này không thể hủy.' using errcode = 'P0001';
    end if;

    update public.price_offers
       set status       = 'CANCELLED',
           responded_at = coalesce(responded_at, now())
     where id = p_offer_id
     returning * into v_offer;

    v_sys_text := 'Đã hủy đề nghị giá ' || trim(to_char(v_offer.offered_price, 'FM999G999G999G990')) || ' đ.';
  end if;

  insert into public.chat_messages (conversation_id, sender_id, message_type, body, offer_id)
  values (v_offer.conversation_id, v_uid, 'SYSTEM', v_sys_text, v_offer.id)
  returning * into v_msg;

  update public.conversations
     set last_message_at      = v_msg.created_at,
         last_message_preview = v_sys_text,
         last_sender_id       = v_uid,
         buyer_unread_count   = case when buyer_id = v_uid then 0 else buyer_unread_count + 1 end,
         seller_unread_count  = case when seller_id = v_uid then 0 else seller_unread_count + 1 end,
         buyer_last_read_at   = case when buyer_id = v_uid then v_msg.created_at else buyer_last_read_at end,
         seller_last_read_at  = case when seller_id = v_uid then v_msg.created_at else seller_last_read_at end
   where id = v_offer.conversation_id;

  return jsonb_build_object('offer', to_jsonb(v_offer), 'message', to_jsonb(v_msg));
end;
$$;

-- M5: Tự động hủy các đề nghị giá đang mở khi giá niêm yết của tin đăng thay đổi
create or replace function public.trg_listings_price_cancel_offers_fn()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conv     record;
  v_msg      public.chat_messages%rowtype;
  v_sys_text text;
begin
  if new.price is not distinct from old.price then
    return null;
  end if;

  v_sys_text := 'Giá niêm yết vừa đổi thành ' || trim(to_char(new.price, 'FM999G999G999G990')) || ' đ; các đề nghị giá trước đó đã tự động hủy.';

  for v_conv in
    with cancelled as (
      update public.price_offers
         set status       = 'CANCELLED',
             responded_at = coalesce(responded_at, now())
       where listing_id = new.id
         and status in ('PENDING', 'ACCEPTED')
      returning id, conversation_id
    )
    select distinct on (conversation_id) conversation_id, id as offer_id
      from cancelled
  loop
    insert into public.chat_messages (conversation_id, sender_id, message_type, body, offer_id)
    values (v_conv.conversation_id, null, 'SYSTEM', v_sys_text, v_conv.offer_id)
    returning * into v_msg;

    update public.conversations
       set last_message_at      = v_msg.created_at,
           last_message_preview = v_sys_text,
           buyer_unread_count   = buyer_unread_count + 1
     where id = v_conv.conversation_id;
  end loop;

  return null;
end;
$$;

drop trigger if exists trg_listings_price_cancel_offers on public.listings;
create trigger trg_listings_price_cancel_offers
  after update of price on public.listings
  for each row execute function public.trg_listings_price_cancel_offers_fn();

-- M6 + L1: Bao gồm cả tin Mod/Admin INSERT trực tiếp ở trạng thái active & bỏ qua tài khoản bị Ban
create or replace function public.trg_listings_notify_and_match_fn()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_search_text text := coalesce(
    nullif(new.search_text, ''),
    lower(
      extensions.unaccent(
        concat_ws(
          ' ',
          coalesce(new.title, ''),
          coalesce(new.brand, ''),
          coalesce(new.description, ''),
          coalesce(new.province, '')
        )
      )
    )
  );
  v_matched_rec record;
  v_is_approved boolean := false;
begin
  if tg_op = 'INSERT' then
    if new.status::text <> 'active' then
      return null;
    end if;
    v_is_approved := false;
  else
    if new.status::text is not distinct from old.status::text then
      return null;
    end if;
    v_is_approved := (old.status::text = 'pending_review' and new.status::text = 'active');
  end if;

  if new.status::text = 'active' and (tg_op = 'INSERT' or old.status::text = 'pending_review') then
    if v_is_approved then
      perform public.push_user_notification(
        new.seller_id,
        'LISTING',
        'Tin đăng đã được duyệt',
        format('"%s" đã hiển thị công khai trên VAHA Market.', new.title),
        '/listing/' || new.id::text,
        'listing-approved-' || new.id::text || '-' || extract(epoch from now())::bigint::text
      );
    end if;

    for v_matched_rec in
      select distinct on (ss.user_id)
        ss.id as search_id,
        ss.user_id,
        ss.keyword
      from public.saved_searches ss
      join public.profiles p on p.id = ss.user_id
      where ss.is_active = true
        and not coalesce(p.is_banned, false)
        and ss.user_id <> new.seller_id
        and char_length(ss.normalized_keyword) >= 2
        and position(ss.normalized_keyword in v_search_text) > 0
        and (ss.category is null or ss.category = new.category)
        and (ss.province is null or ss.province = coalesce(new.province, ''))
        and (ss.max_price is null or new.price <= ss.max_price)
      order by ss.user_id, ss.created_at desc
      limit 200
    loop
      perform public.push_user_notification(
        v_matched_rec.user_id,
        'SAVED_SEARCH',
        format('Có tin mới khớp "%s"', v_matched_rec.keyword),
        format('"%s" — %s đ vừa được duyệt trên sàn.', new.title, trim(to_char(new.price, 'FM999G999G999G990'))),
        '/listing/' || new.id::text,
        'saved-search-' || v_matched_rec.search_id::text || '-' || new.id::text
      );

      update public.saved_searches
         set match_count     = match_count + 1,
             last_matched_at = now()
       where id = v_matched_rec.search_id;
    end loop;

  elsif tg_op = 'UPDATE' and new.status::text = 'rejected' then
    perform public.push_user_notification(
      new.seller_id,
      'LISTING',
      'Tin đăng cần chỉnh sửa',
      format('"%s" chưa được duyệt.%s',
        new.title,
        case when coalesce(new.rejection_reason, '') <> '' then ' Lý do: ' || new.rejection_reason else '' end
      ),
      '/my-listings',
      'listing-rejected-' || new.id::text || '-' || extract(epoch from now())::bigint::text
    );
  elsif tg_op = 'UPDATE' and new.status::text = 'removed' then
    perform public.push_user_notification(
      new.seller_id,
      'LISTING',
      'Tin đăng đã bị gỡ',
      format('"%s" đã bị gỡ khỏi sàn.%s',
        new.title,
        case when coalesce(new.moderation_note, '') <> '' then ' Lý do: ' || new.moderation_note else '' end
      ),
      '/my-listings',
      'listing-removed-' || new.id::text || '-' || extract(epoch from now())::bigint::text
    );
  elsif tg_op = 'UPDATE' and new.status::text = 'hidden' and new.expired_at is not null and old.expired_at is null then
    perform public.push_user_notification(
      new.seller_id,
      'LISTING',
      'Tin đăng đã hết hạn hiển thị 45 ngày',
      format('"%s" vừa tự động chuyển sang Đang ẩn sau 45 ngày. Bạn có thể gia hạn mở bán lại trong Tin của tôi.', new.title),
      '/my-listings',
      'listing-expired-' || new.id::text || '-' || to_char(new.expired_at, 'YYYYMMDD')
    );
  end if;

  return null;
end;
$$;

drop trigger if exists trg_listings_notify_and_match on public.listings;
create trigger trg_listings_notify_and_match
  after insert or update of status on public.listings
  for each row execute function public.trg_listings_notify_and_match_fn();

-- M3: Đồng bộ tên action trong admin_list_audit_logs
create or replace function public.admin_list_audit_logs(
  p_action text default 'all',
  p_query  text default null,
  p_limit  integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cat    text := lower(btrim(coalesce(p_action, 'all')));
  v_q      text := btrim(coalesce(p_query, ''));
  v_esc    text;
  v_limit  integer := greatest(1, least(coalesce(p_limit, 50), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_total  bigint := 0;
  v_items  jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Không đủ quyền.' using errcode = '42501';
  end if;

  v_esc := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');

  with base as (
    select
      al.id,
      al.admin_id,
      coalesce(ap.display_name, 'Hệ thống') as admin_name,
      al.action,
      al.order_id,
      o.payment_code,
      al.listing_id,
      al.transaction_id,
      al.target_user_id,
      tp.display_name as target_user_name,
      al.note,
      al.created_at
    from public.admin_audit_log al
    left join public.profiles ap on ap.id = al.admin_id
    left join public.profiles tp on tp.id = al.target_user_id
    left join public.orders o on o.id = al.order_id
    where (
      v_cat = 'all'
      or (v_cat = 'listings' and (al.action like 'REVIEW_LISTING_%' or al.action in ('UPDATE_LISTING_PRICE', 'REMOVE_LISTING', 'DELETE_LISTING', 'RESTORE_LISTING', 'RESOLVE_LISTING_REPORT')))
      or (v_cat = 'reviews'  and al.action in ('HIDE_REVIEW', 'SHOW_REVIEW'))
      or (v_cat = 'chat'     and al.action in ('VIEW_DISPUTE_CHAT', 'VIEW_REPORTED_CHAT', 'RESOLVE_CHAT_REPORT'))
      or (v_cat = 'bans'     and al.action in ('BAN_USER', 'UNBAN_USER', 'ISSUE_WARNING', 'AUTO_BAN_3_STRIKES', 'AUTO_BAN_BLACKLISTED_DEVICE', 'SUSPECTED_BANNED_DEVICE', 'ADD_BANNED_ENTITY', 'REMOVE_BANNED_ENTITY'))
      or (v_cat = 'orders'   and (al.action like 'RESOLVE_DISPUTE_%' or al.action in ('MARK_PAID_OUT', 'MARK_REFUNDED', 'FORCE_REFUND_ORDER', 'ADMIN_FORCE_REFUND', 'FORCE_COMPLETE_SHIPPED', 'ADMIN_FORCE_COMPLETE_SHIPPED', 'MANUAL_CONFIRM_PAYMENT', 'RESOLVE_TRANSACTION')))
      or (v_cat = 'members'  and al.action in ('GRANT_MOD', 'REVOKE_MOD', 'ADD_MEMBER_NOTE', 'DELETE_MEMBER_NOTE', 'UPDATE_MEMBER_IDENTITY'))
      or (v_cat = 'settings' and al.action in ('SET_GLOBAL_FEE_RATE', 'SET_FEE_CAP', 'SET_FEE_CAP_VND'))
    )
    and (
      v_q = ''
      or al.action ilike '%' || v_esc || '%' escape '\'
      or coalesce(al.note, '') ilike '%' || v_esc || '%' escape '\'
      or coalesce(ap.display_name, '') ilike '%' || v_esc || '%' escape '\'
      or coalesce(tp.display_name, '') ilike '%' || v_esc || '%' escape '\'
      or coalesce(o.payment_code, '') ilike '%' || v_esc || '%' escape '\'
    )
  )
  select
    (select count(*) from base),
    coalesce(
      (
        select jsonb_agg(to_jsonb(sub) order by sub.created_at desc)
          from (
            select *
              from base
             order by created_at desc
             limit v_limit offset v_offset
          ) sub
      ),
      '[]'::jsonb
    )
  into v_total, v_items;

  return jsonb_build_object('total', v_total, 'items', v_items);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Phân quyền thực thi chặt chẽ (KHÔNG cấp cho anon / trigger / helper nội bộ)
-- ---------------------------------------------------------------------
revoke all on function public.notify_send_order_email(jsonb)                        from public, anon, authenticated;
revoke all on function public.notify_send_web_push(jsonb)                           from public, anon, authenticated;
revoke all on function public.trg_orders_email_notify()                             from public, anon, authenticated;
revoke all on function public.trg_order_payouts_email_notify()                      from public, anon, authenticated;
revoke all on function public.trg_listings_email_notify()                           from public, anon, authenticated;
revoke all on function public.upsert_push_subscription(text, text, text, text)      from public, anon, authenticated;
revoke all on function public.identity_locked(uuid)                                 from public, anon, authenticated;
revoke all on function public.profile_contacts_identity_lock()                      from public, anon, authenticated;
revoke all on function public.bank_accounts_delete_lock()                           from public, anon, authenticated;
revoke all on function public.listings_moderation_check()                           from public, anon, authenticated;
revoke all on function public.listings_review_guard()                               from public, anon, authenticated;
revoke all on function public.trg_listings_lifecycle_defaults_fn()                  from public, anon, authenticated;
revoke all on function public.create_order(uuid, text, text, text, text, bigint, uuid) from public, anon, authenticated;
revoke all on function public.cancel_order(uuid)                                    from public, anon, authenticated;
revoke all on function public.expire_order_if_due(uuid)                             from public, anon, authenticated;
revoke all on function public.expire_pending_orders()                               from public, anon, authenticated;
revoke all on function public.admin_force_refund_order(uuid, text)                  from public, anon, authenticated;
revoke all on function public.process_bank_transaction(text, text, text, bigint, text, text, text, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.admin_mark_transaction_resolved(uuid, text)           from public, anon, authenticated;
revoke all on function public.mark_shipped(uuid, text, text, text)                  from public, anon, authenticated;
revoke all on function public.open_dispute(uuid, text, text)                        from public, anon, authenticated;
revoke all on function public.seller_cancel_paid_order(uuid, text, text)            from public, anon, authenticated;
revoke all on function public.admin_manual_confirm_payment(uuid, text)              from public, anon, authenticated;
revoke all on function public.admin_mark_paid_out(uuid, text)                       from public, anon, authenticated;
revoke all on function public.admin_review_listing(uuid, text, text)                from public, anon, authenticated;
revoke all on function public.trg_orders_notify_fn()                                from public, anon, authenticated;
revoke all on function public.normalize_ban_value(text, text)                       from public, anon, authenticated;
revoke all on function public._ban_user_internal(uuid, text, uuid)                  from public, anon, authenticated;
revoke all on function public.register_device_and_check_ban(text, text)             from public, anon, authenticated;
revoke all on function public.admin_unban_user(uuid)                                from public, anon, authenticated;
revoke all on function public.admin_set_mod(uuid, boolean)                          from public, anon, authenticated;
revoke all on function public.admin_issue_warning(uuid, text, uuid, uuid)           from public, anon, authenticated;
revoke all on function public.handle_new_user()                                     from public, anon, authenticated;
revoke all on function public.toggle_block_conversation(uuid, boolean)              from public, anon, authenticated;
revoke all on function public.respond_price_offer(uuid, text)                       from public, anon, authenticated;
revoke all on function public.trg_listings_price_cancel_offers_fn()                 from public, anon, authenticated;
revoke all on function public.trg_listings_notify_and_match_fn()                    from public, anon, authenticated;
revoke all on function public.admin_list_audit_logs(text, text, integer, integer)   from public, anon, authenticated;

grant execute on function public.upsert_push_subscription(text, text, text, text)      to authenticated;
grant execute on function public.identity_locked(uuid)                                 to authenticated;
grant execute on function public.create_order(uuid, text, text, text, text, bigint, uuid) to authenticated;
grant execute on function public.cancel_order(uuid)                                    to authenticated;
grant execute on function public.expire_order_if_due(uuid)                             to authenticated;
grant execute on function public.expire_pending_orders()                               to service_role;
grant execute on function public.admin_force_refund_order(uuid, text)                  to authenticated;
grant execute on function public.process_bank_transaction(text, text, text, bigint, text, text, text, timestamptz, jsonb) to service_role;
grant execute on function public.admin_mark_transaction_resolved(uuid, text)           to authenticated;
grant execute on function public.mark_shipped(uuid, text, text, text)                  to authenticated;
grant execute on function public.open_dispute(uuid, text, text)                        to authenticated;
grant execute on function public.seller_cancel_paid_order(uuid, text, text)            to authenticated;
grant execute on function public.admin_manual_confirm_payment(uuid, text)              to authenticated;
grant execute on function public.admin_mark_paid_out(uuid, text)                       to authenticated;
grant execute on function public.admin_review_listing(uuid, text, text)                to authenticated;
grant execute on function public.normalize_ban_value(text, text)                       to authenticated;
grant execute on function public.register_device_and_check_ban(text, text)             to authenticated;
grant execute on function public.admin_unban_user(uuid)                                to authenticated;
grant execute on function public.admin_set_mod(uuid, boolean)                          to authenticated;
grant execute on function public.admin_issue_warning(uuid, text, uuid, uuid)           to authenticated;
grant execute on function public.toggle_block_conversation(uuid, boolean)              to authenticated;
grant execute on function public.respond_price_offer(uuid, text)                       to authenticated;
grant execute on function public.admin_list_audit_logs(text, text, integer, integer)   to authenticated;
