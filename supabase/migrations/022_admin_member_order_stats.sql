-- =====================================================================
-- Migration 022: Tách bạch đơn mua/bán thành công và lịch sử hoạt động đơn
-- trong panel quản trị thành viên + đồng bộ lại bộ đếm sold_count/bought_count
-- Idempotent: có thể chạy lại an toàn nhiều lần.
-- =====================================================================

-- 1. Đồng bộ lại profiles.sold_count và profiles.bought_count theo đúng số đơn
--    thực sự hoàn tất (COMPLETED / PAID_OUT) trong bảng public.orders.
update public.profiles p
   set sold_count = coalesce(
         (
           select count(*)::integer
             from public.orders o
            where o.seller_id = p.id
              and o.status in ('COMPLETED', 'PAID_OUT')
         ),
         0
       ),
       bought_count = coalesce(
         (
           select count(*)::integer
             from public.orders o
            where o.buyer_id = p.id
              and o.status in ('COMPLETED', 'PAID_OUT')
         ),
         0
       );

-- 2. Cập nhật admin_search_members trả về đầy đủ số đơn thành công & lịch sử hoạt động
create or replace function public.admin_search_members(
  p_query  text default null,
  p_filter text default 'all',
  p_limit  integer default 30,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q        text := btrim(coalesce(p_query, ''));
  v_esc      text;
  v_unaccent text;
  v_filter   text := lower(btrim(coalesce(p_filter, 'all')));
  v_limit    integer := greatest(1, least(coalesce(p_limit, 30), 100));
  v_offset   integer := greatest(0, coalesce(p_offset, 0));
  v_is_uuid  boolean := false;
  v_total    bigint := 0;
  v_items    jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Không đủ quyền.' using errcode = '42501';
  end if;

  if v_filter not in ('all', 'mod', 'warned', 'banned', 'incomplete', 'sellers') then
    v_filter := 'all';
  end if;

  v_is_uuid := v_q ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_esc := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  v_unaccent := extensions.unaccent(lower(v_esc));

  with base as (
    select
      p,
      coalesce(c.email, u.email) as email,
      c.phone,
      c.province,
      u.last_sign_in_at,
      exists (select 1 from public.admins a where a.user_id = p.id) as is_admin,
      (select count(*)::integer from public.bank_accounts b where b.user_id = p.id) as bank_count,
      (select count(*)::integer from public.listings l where l.seller_id = p.id and l.status::text = 'active') as active_listings_count,
      (select count(*)::integer from public.listings l where l.seller_id = p.id) as total_listings_count,
      (
        select count(*)::integer
          from public.orders o
         where o.seller_id = p.id
           and o.status in ('COMPLETED', 'PAID_OUT')
      ) as completed_sold_count,
      (
        select count(*)::integer
          from public.orders o
         where o.buyer_id = p.id
           and o.status in ('COMPLETED', 'PAID_OUT')
      ) as completed_bought_count,
      (
        select count(*)::integer
          from public.orders o
         where o.seller_id = p.id
      ) as total_sell_orders_count,
      (
        select count(*)::integer
          from public.orders o
         where o.buyer_id = p.id
      ) as total_buy_orders_count,
      (
        select count(*)::integer
          from public.orders o
         where (o.seller_id = p.id or o.buyer_id = p.id)
           and o.status in ('PENDING_PAYMENT', 'PAID_HELD', 'SHIPPED', 'DISPUTED')
      ) as active_orders_count,
      (select count(*)::integer from public.user_devices d where d.user_id = p.id) as device_count,
      (
        select count(distinct d2.user_id)::integer
          from public.user_devices d1
          join public.user_devices d2
            on d2.visitor_id = d1.visitor_id
           and d2.user_id <> d1.user_id
         where d1.user_id = p.id
           and d1.visitor_id not like 'fb\_%' escape '\'
      ) as shared_device_count,
      public.listing_seller_missing(p.id) as missing_seller_fields
    from public.profiles p
    left join public.profile_contacts c on c.user_id = p.id
    left join auth.users u on u.id = p.id
    where (
      v_q = ''
      or (v_is_uuid and p.id = v_q::uuid)
      or p.display_name ilike '%' || v_esc || '%' escape '\'
      or extensions.unaccent(lower(p.display_name)) ilike '%' || v_unaccent || '%' escape '\'
      or coalesce(c.email, u.email, '') ilike '%' || v_esc || '%' escape '\'
      or coalesce(c.phone, '') ilike '%' || v_esc || '%' escape '\'
      or coalesce(p.facebook_url, '') ilike '%' || v_esc || '%' escape '\'
      or coalesce(c.province, '') ilike '%' || v_esc || '%' escape '\'
      or exists (
        select 1
          from public.bank_accounts b
         where b.user_id = p.id
           and (
             b.account_number ilike '%' || v_esc || '%' escape '\'
             or b.account_name ilike '%' || v_esc || '%' escape '\'
           )
      )
    )
    and (
      v_filter = 'all'
      or (v_filter = 'mod' and p.is_mod)
      or (v_filter = 'warned' and p.warning_count > 0 and not p.is_banned)
      or (v_filter = 'banned' and p.is_banned)
      or (v_filter = 'incomplete' and cardinality(public.listing_seller_missing(p.id)) > 0)
      or (v_filter = 'sellers' and (p.sold_count > 0 or exists (select 1 from public.listings l where l.seller_id = p.id)))
    )
  )
  select
    (select count(*) from base),
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'profile',                 to_jsonb(sub.p),
            'email',                   sub.email,
            'phone',                   sub.phone,
            'province',                sub.province,
            'is_admin',                sub.is_admin,
            'last_sign_in_at',         sub.last_sign_in_at,
            'bank_count',              sub.bank_count,
            'active_listings_count',   sub.active_listings_count,
            'total_listings_count',    sub.total_listings_count,
            'completed_sold_count',    sub.completed_sold_count,
            'completed_bought_count',  sub.completed_bought_count,
            'total_sell_orders_count', sub.total_sell_orders_count,
            'total_buy_orders_count',  sub.total_buy_orders_count,
            'active_orders_count',     sub.active_orders_count,
            'device_count',            sub.device_count,
            'shared_device_count',     sub.shared_device_count,
            'missing_seller_fields',   to_jsonb(sub.missing_seller_fields)
          )
          order by (sub.p).created_at desc
        )
        from (
          select *
            from base
           order by (p).created_at desc
           limit v_limit offset v_offset
        ) sub
      ),
      '[]'::jsonb
    )
  into v_total, v_items;

  return jsonb_build_object('total', v_total, 'items', v_items);
end;
$$;

-- 3. Cập nhật admin_get_member_detail tách rõ thống kê giao dịch thành công vs lịch sử hoạt động đơn
create or replace function public.admin_get_member_detail(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_profile      public.profiles%rowtype;
  v_contact      public.profile_contacts%rowtype;
  v_auth         jsonb;
  v_contact_json jsonb := null;
  v_is_admin     boolean := false;
begin
  if not public.is_admin() then
    raise exception 'Không đủ quyền.' using errcode = '42501';
  end if;

  select * into v_profile from public.profiles where id = p_user_id;
  if not found then
    raise exception 'Không tìm thấy thành viên.' using errcode = 'P0001';
  end if;

  select * into v_contact from public.profile_contacts where user_id = p_user_id;
  if found then
    v_contact_json := to_jsonb(v_contact);
  end if;

  select exists (select 1 from public.admins where user_id = p_user_id) into v_is_admin;

  select jsonb_build_object(
    'email',              u.email,
    'created_at',         u.created_at,
    'last_sign_in_at',    u.last_sign_in_at,
    'email_confirmed_at', u.email_confirmed_at
  )
    into v_auth
    from auth.users u
   where u.id = p_user_id;

  return jsonb_build_object(
    'profile',  to_jsonb(v_profile),
    'is_admin', v_is_admin,
    'auth',     coalesce(v_auth, '{}'::jsonb),
    'contact',  v_contact_json,
    'bank_accounts', coalesce(
      (
        select jsonb_agg(to_jsonb(b) order by b.is_default desc, b.created_at desc)
          from public.bank_accounts b
         where b.user_id = p_user_id
      ),
      '[]'::jsonb
    ),
    'missing_seller_fields', to_jsonb(public.listing_seller_missing(p_user_id)),
    'identity_lock', jsonb_build_object(
      'locked',   public.identity_locked(p_user_id),
      'listings', (select count(*) from public.listings where seller_id = p_user_id and status::text in ('pending_review', 'active', 'reserved')),
      'orders',   (select count(*) from public.orders where seller_id = p_user_id and status in ('PENDING_PAYMENT', 'PAID_HELD', 'SHIPPED', 'COMPLETED', 'DISPUTED'))
    ),
    'devices', coalesce(
      (
        select jsonb_agg(to_jsonb(d) order by d.last_seen_at desc)
          from public.user_devices d
         where d.user_id = p_user_id
      ),
      '[]'::jsonb
    ),
    'shared_device_users', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'user_id',            s.user_id,
            'display_name',       s.display_name,
            'avatar_url',         s.avatar_url,
            'is_banned',          s.is_banned,
            'warning_count',      s.warning_count,
            'shared_visitor_ids', to_jsonb(s.shared_visitor_ids)
          )
          order by s.is_banned desc, s.warning_count desc, s.display_name asc
        )
        from (
          select
            p2.id as user_id,
            p2.display_name,
            p2.avatar_url,
            p2.is_banned,
            p2.warning_count,
            array_agg(distinct d2.visitor_id order by d2.visitor_id) as shared_visitor_ids
          from public.user_devices d1
          join public.user_devices d2
            on d2.visitor_id = d1.visitor_id
           and d2.user_id <> d1.user_id
          join public.profiles p2 on p2.id = d2.user_id
         where d1.user_id = p_user_id
           and d1.visitor_id not like 'fb\_%' escape '\'
         group by p2.id, p2.display_name, p2.avatar_url, p2.is_banned, p2.warning_count
        ) s
      ),
      '[]'::jsonb
    ),
    'warnings', coalesce(
      (
        select jsonb_agg(to_jsonb(w) order by w.created_at desc)
          from public.user_warnings w
         where w.user_id = p_user_id
      ),
      '[]'::jsonb
    ),
    'banned_entities', coalesce(
      (
        select jsonb_agg(to_jsonb(e) order by e.created_at desc)
          from public.banned_entities e
         where e.source_user_id = p_user_id
      ),
      '[]'::jsonb
    ),
    'listings', coalesce(
      (
        select jsonb_agg(to_jsonb(l) order by l.created_at desc)
          from (
            select *
              from public.listings
             where seller_id = p_user_id
             order by created_at desc
             limit 50
          ) l
      ),
      '[]'::jsonb
    ),
    'orders', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id',               o.id,
            'payment_code',     o.payment_code,
            'listing_id',       o.listing_id,
            'listing_snapshot', o.listing_snapshot,
            'buyer_id',         o.buyer_id,
            'seller_id',        o.seller_id,
            'amount',           o.amount,
            'seller_payout',    o.seller_payout,
            'list_price',       o.list_price,
            'status',           o.status,
            'created_at',       o.created_at,
            'paid_at',          o.paid_at,
            'shipped_at',       o.shipped_at,
            'completed_at',     o.completed_at,
            'disputed_at',      o.disputed_at
          )
          order by o.created_at desc
        )
        from (
          select *
            from public.orders
           where buyer_id = p_user_id or seller_id = p_user_id
           order by created_at desc
           limit 50
        ) o
      ),
      '[]'::jsonb
    ),
    'notes', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id',         n.id,
            'user_id',    n.user_id,
            'admin_id',   n.admin_id,
            'admin_name', coalesce(ap.display_name, 'Quản trị viên'),
            'note',       n.note,
            'created_at', n.created_at
          )
          order by n.created_at desc
        )
        from public.admin_member_notes n
        left join public.profiles ap on ap.id = n.admin_id
       where n.user_id = p_user_id
      ),
      '[]'::jsonb
    ),
    'audit_logs', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id',               al.id,
            'admin_id',         al.admin_id,
            'admin_name',       coalesce(ap.display_name, 'Hệ thống'),
            'action',           al.action,
            'order_id',         al.order_id,
            'listing_id',       al.listing_id,
            'transaction_id',   al.transaction_id,
            'target_user_id',   al.target_user_id,
            'note',             al.note,
            'created_at',       al.created_at
          )
          order by al.created_at desc
        )
        from (
          select *
            from public.admin_audit_log
           where target_user_id = p_user_id
           order by created_at desc
           limit 30
        ) al
        left join public.profiles ap on ap.id = al.admin_id
      ),
      '[]'::jsonb
    ),
    'stats', jsonb_build_object(
      'total_listings',         (select count(*) from public.listings where seller_id = p_user_id),
      'active_listings',        (select count(*) from public.listings where seller_id = p_user_id and status::text = 'active'),
      'pending_listings',       (select count(*) from public.listings where seller_id = p_user_id and status::text = 'pending_review'),
      'rejected_listings',      (select count(*) from public.listings where seller_id = p_user_id and status::text = 'rejected'),
      'removed_listings',       (select count(*) from public.listings where seller_id = p_user_id and status::text = 'removed'),
      'total_sold_gmv',         coalesce((select sum(list_price) from public.orders where seller_id = p_user_id and status in ('COMPLETED', 'PAID_OUT')), 0),
      'total_bought_gmv',       coalesce((select sum(amount) from public.orders where buyer_id = p_user_id and status in ('COMPLETED', 'PAID_OUT')), 0),
      'completed_sold_count',   (select count(*) from public.orders where seller_id = p_user_id and status in ('COMPLETED', 'PAID_OUT')),
      'completed_bought_count', (select count(*) from public.orders where buyer_id = p_user_id and status in ('COMPLETED', 'PAID_OUT')),
      'total_sell_orders',      (select count(*) from public.orders where seller_id = p_user_id),
      'total_buy_orders',       (select count(*) from public.orders where buyer_id = p_user_id),
      'active_sell_orders',     (select count(*) from public.orders where seller_id = p_user_id and status in ('PENDING_PAYMENT', 'PAID_HELD', 'SHIPPED', 'DISPUTED')),
      'active_buy_orders',      (select count(*) from public.orders where buyer_id = p_user_id and status in ('PENDING_PAYMENT', 'PAID_HELD', 'SHIPPED', 'DISPUTED')),
      'failed_sell_orders',     (select count(*) from public.orders where seller_id = p_user_id and status in ('CANCELLED', 'EXPIRED', 'REFUNDED')),
      'failed_buy_orders',      (select count(*) from public.orders where buyer_id = p_user_id and status in ('CANCELLED', 'EXPIRED', 'REFUNDED')),
      'dispute_as_seller',      (select count(*) from public.orders where seller_id = p_user_id and disputed_at is not null),
      'dispute_as_buyer',       (select count(*) from public.orders where buyer_id = p_user_id and disputed_at is not null)
    )
  );
end;
$$;

revoke all on function public.admin_search_members(text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_get_member_detail(uuid)                      from public, anon, authenticated;

grant execute on function public.admin_search_members(text, text, integer, integer) to authenticated;
grant execute on function public.admin_get_member_detail(uuid)                      to authenticated;
