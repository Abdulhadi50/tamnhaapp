-- 011_user_vouchers_and_search.sql — tamnhaapp
-- Idempotent migration: user-facing read RPCs for the Worker (service_role only).
--   * tamnha_vouchers_list() -> active vouchers with available_count
--   * tamnha_my_vouchers(p_telegram_id) -> user's bought vouchers with codes
--   * tamnha_users_search(p_telegram_id, p_q) -> partial search username/telegram_id, max 10, no balance, excludes self & banned
-- Requires 009_vouchers_and_transfers.sql.

-- ---------------------------------------------------------------------------
-- 1) Active vouchers list
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_vouchers_list()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select jsonb_build_object(
    'ok', true,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id,
        'title_ar', v.title_ar,
        'title_en', v.title_en,
        'image_url', v.image_url,
        'amount_syp', v.amount_syp,
        'price_syp', v.price_syp,
        'sort_order', v.sort_order,
        'available_count', (
          select count(*)::int from public.voucher_codes c
           where c.voucher_id = v.id and c.status = 'available'
        )
      ) order by v.sort_order asc, v.created_at desc)
      from public.vouchers v
      where v.active = true
        and exists (
          select 1 from public.voucher_codes c
           where c.voucher_id = v.id and c.status = 'available'
        )
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.tamnha_vouchers_list() from public, anon, authenticated;
grant execute on function public.tamnha_vouchers_list() to service_role;

-- ---------------------------------------------------------------------------
-- 2) My vouchers
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_my_vouchers(p_telegram_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user_id uuid;
  v_items jsonb;
begin
  if p_telegram_id is null or p_telegram_id <= 0 then
    return jsonb_build_object('ok', true, 'items', '[]'::jsonb);
  end if;

  select u.id into v_user_id from public.users u where u.telegram_id = p_telegram_id;
  if v_user_id is null then
    return jsonb_build_object('ok', true, 'items', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', uv.id,
           'voucher_id', uv.voucher_id,
           'title_ar', v.title_ar,
           'title_en', v.title_en,
           'image_url', v.image_url,
           'code', uv.code,
           'amount_syp', uv.amount_syp,
           'price_syp', uv.price_syp,
           'created_at', uv.created_at
         ) order by uv.created_at desc), '[]'::jsonb)
    into v_items
    from public.user_vouchers uv
    left join public.vouchers v on v.id = uv.voucher_id
   where uv.user_id = v_user_id;

  return jsonb_build_object('ok', true, 'items', v_items);
end;
$$;

revoke all on function public.tamnha_my_vouchers(bigint) from public, anon, authenticated;
grant execute on function public.tamnha_my_vouchers(bigint) to service_role;

-- ---------------------------------------------------------------------------
-- 3) Users search (username partial or telegram_id prefix/exact)
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_users_search(
  p_telegram_id bigint,
  p_q text
) returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_me uuid;
  v_q text := lower(btrim(coalesce(p_q, '')));
  v_digits text;
  v_items jsonb;
begin
  v_q := ltrim(v_q, '@');
  if p_telegram_id is not null and p_telegram_id > 0 then
    select u.id into v_me from public.users u where u.telegram_id = p_telegram_id;
  end if;

  if char_length(v_q) < 2 then
    return jsonb_build_object('ok', true, 'items', '[]'::jsonb);
  end if;

  v_digits := case when v_q ~ '^[0-9]{2,18}$' then v_q else null end;

  select coalesce(jsonb_agg(jsonb_build_object(
           'telegram_id', x.telegram_id,
           'name', x.name,
           'username', x.username,
           'photo_url', x.photo_url
         ) order by x.rank, x.name), '[]'::jsonb)
    into v_items
    from (
      select
        u.telegram_id,
        coalesce(nullif(btrim(u.first_name), ''), nullif(u.username, ''), 'مستخدم') as name,
        u.username,
        u.photo_url,
        case
          when lower(coalesce(u.username, '')) = v_q then 0
          when v_digits is not null and u.telegram_id::text = v_digits then 0
          when lower(coalesce(u.username, '')) like v_q || '%' then 1
          when v_digits is not null and u.telegram_id::text like v_digits || '%' then 1
          else 2
        end as rank
      from public.users u
      where u.telegram_id is not null
        and u.telegram_id > 0
        and not coalesce(u.is_banned, false)
        and coalesce(u.status, 'active') <> 'banned'
        and (v_me is null or u.id <> v_me)
        and (
          lower(coalesce(u.username, '')) like '%' || v_q || '%'
          or (v_digits is not null and u.telegram_id::text like v_digits || '%')
        )
      order by rank asc, u.last_seen_at desc nulls last, u.created_at desc
      limit 10
    ) x;

  return jsonb_build_object('ok', true, 'items', v_items);
end;
$$;

revoke all on function public.tamnha_users_search(bigint, text) from public, anon, authenticated;
grant execute on function public.tamnha_users_search(bigint, text) to service_role;
