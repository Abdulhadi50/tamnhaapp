-- 009_vouchers_and_transfers.sql — tamnhaapp
-- Idempotent migration:
--   * vouchers / voucher_codes / user_vouchers (voucher store + code inventory)
--   * redeem_codes / redeem_code_uses (promo/redeem codes)
--   * transfers (user-to-user SYP transfers)
--   * atomic RPCs: tamnha_voucher_buy, tamnha_redeem_code, tamnha_transfer
--   * admin RPCs for vouchers, voucher codes and redeem codes
-- Requires 008_referrals_and_tasks.sql.

-- ---------------------------------------------------------------------------
-- 1) Transaction kinds
-- ---------------------------------------------------------------------------
alter table public.transactions
  drop constraint if exists transactions_kind_chk;

alter table public.transactions
  add constraint transactions_kind_chk check (
    kind in (
      'task', 'deposit', 'withdraw', 'bonus', 'prize', 'reward', 'refund', 'admin',
      'admin_adjust', 'task_reward', 'withdraw_refund', 'diamond_deposit', 'referral',
      'voucher_buy', 'voucher_redeem', 'transfer_in', 'transfer_out'
    )
  );

-- ---------------------------------------------------------------------------
-- 2) Tables
-- ---------------------------------------------------------------------------
create table if not exists public.vouchers (
  id uuid primary key default gen_random_uuid(),
  title_ar text not null check (char_length(btrim(title_ar)) between 1 and 200),
  title_en text,
  image_url text,
  amount_syp numeric(14,2) not null default 0 check (amount_syp >= 0),
  price_syp numeric(14,2) not null default 0 check (price_syp >= 0),
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists vouchers_active_sort_idx
  on public.vouchers (active, sort_order, created_at desc);

create table if not exists public.voucher_codes (
  id uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.vouchers(id) on delete cascade,
  code text not null check (char_length(btrim(code)) between 1 and 200),
  status text not null default 'available' check (status in ('available', 'sold')),
  sold_to uuid references public.users(id) on delete set null,
  sold_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists voucher_codes_code_uidx
  on public.voucher_codes (upper(code));

create index if not exists voucher_codes_available_idx
  on public.voucher_codes (voucher_id, status, created_at);

create table if not exists public.user_vouchers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  voucher_id uuid not null references public.vouchers(id) on delete cascade,
  code text not null,
  amount_syp numeric(14,2) not null default 0,
  price_syp numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists user_vouchers_user_idx
  on public.user_vouchers (user_id, created_at desc);

create table if not exists public.redeem_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null check (char_length(btrim(code)) between 1 and 200),
  amount_syp numeric(14,2) not null default 0 check (amount_syp > 0),
  max_uses int not null default 1 check (max_uses >= 1),
  used_count int not null default 0 check (used_count >= 0),
  active boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists redeem_codes_code_uidx
  on public.redeem_codes (upper(code));

create table if not exists public.redeem_code_uses (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.redeem_codes(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (code_id, user_id)
);

create table if not exists public.transfers (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null references public.users(id) on delete cascade,
  to_user uuid not null references public.users(id) on delete cascade,
  amount_syp numeric(14,2) not null check (amount_syp > 0),
  created_at timestamptz not null default now(),
  ref text,
  constraint transfers_no_self check (from_user <> to_user)
);

create index if not exists transfers_from_idx on public.transfers (from_user, created_at desc);
create index if not exists transfers_to_idx on public.transfers (to_user, created_at desc);

-- RLS + service_role-only access for all new tables.
alter table public.vouchers enable row level security;
alter table public.voucher_codes enable row level security;
alter table public.user_vouchers enable row level security;
alter table public.redeem_codes enable row level security;
alter table public.redeem_code_uses enable row level security;
alter table public.transfers enable row level security;

revoke all on table public.vouchers from public, anon, authenticated;
revoke all on table public.voucher_codes from public, anon, authenticated;
revoke all on table public.user_vouchers from public, anon, authenticated;
revoke all on table public.redeem_codes from public, anon, authenticated;
revoke all on table public.redeem_code_uses from public, anon, authenticated;
revoke all on table public.transfers from public, anon, authenticated;

grant all on table public.vouchers to service_role;
grant all on table public.voucher_codes to service_role;
grant all on table public.user_vouchers to service_role;
grant all on table public.redeem_codes to service_role;
grant all on table public.redeem_code_uses to service_role;
grant all on table public.transfers to service_role;

-- ---------------------------------------------------------------------------
-- 3) Atomic voucher purchase
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_voucher_buy(
  p_user uuid,
  p_voucher uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user public.users%rowtype;
  v_voucher public.vouchers%rowtype;
  v_code public.voucher_codes%rowtype;
  v_balance numeric;
begin
  if p_user is null or p_voucher is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;

  select * into v_user from public.users u where u.id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
  end if;
  if v_user.is_banned or v_user.status = 'banned' then
    return jsonb_build_object('ok', false, 'code', 'banned');
  end if;
  if v_user.status = 'restricted' then
    return jsonb_build_object('ok', false, 'code', 'restricted');
  end if;

  select * into v_voucher from public.vouchers v where v.id = p_voucher and v.active = true;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'voucher_not_found');
  end if;

  if v_user.balance_syp < v_voucher.price_syp then
    return jsonb_build_object(
      'ok', false, 'code', 'insufficient_balance',
      'balance_syp', v_user.balance_syp, 'price_syp', v_voucher.price_syp
    );
  end if;

  select * into v_code
  from public.voucher_codes c
  where c.voucher_id = v_voucher.id and c.status = 'available'
  order by c.created_at asc, c.id asc
  limit 1
  for update skip locked;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'out_of_stock');
  end if;

  update public.users
     set balance_syp = balance_syp - v_voucher.price_syp
   where id = p_user
   returning balance_syp into v_balance;

  update public.voucher_codes
     set status = 'sold', sold_to = p_user, sold_at = now()
   where id = v_code.id;

  insert into public.user_vouchers (user_id, voucher_id, code, amount_syp, price_syp)
  values (p_user, v_voucher.id, v_code.code, v_voucher.amount_syp, v_voucher.price_syp);

  insert into public.transactions (user_id, kind, amount_syp, note, ref)
  values (
    p_user, 'voucher_buy', -v_voucher.price_syp,
    left('شراء قسيمة: ' || v_voucher.title_ar, 200), v_code.id::text
  );

  return jsonb_build_object(
    'ok', true,
    'code', v_code.code,
    'balance', v_balance,
    'voucher', jsonb_build_object(
      'id', v_voucher.id,
      'title_ar', v_voucher.title_ar,
      'title_en', v_voucher.title_en,
      'image_url', v_voucher.image_url,
      'amount_syp', v_voucher.amount_syp,
      'price_syp', v_voucher.price_syp,
      'active', v_voucher.active,
      'sort_order', v_voucher.sort_order
    )
  );
exception when unique_violation then
  return jsonb_build_object('ok', false, 'code', 'out_of_stock');
end;
$$;

revoke all on function public.tamnha_voucher_buy(uuid, uuid) from public, anon, authenticated;
grant execute on function public.tamnha_voucher_buy(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 4) Atomic redeem code
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_redeem_code(
  p_user uuid,
  p_code text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_user public.users%rowtype;
  v_rc public.redeem_codes%rowtype;
  v_balance numeric;
begin
  if p_user is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_code');
  end if;
  if v_code = '' or char_length(v_code) > 200 then
    return jsonb_build_object('ok', false, 'code', 'invalid_code');
  end if;

  select * into v_user from public.users u where u.id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
  end if;
  if v_user.is_banned or v_user.status = 'banned' then
    return jsonb_build_object('ok', false, 'code', 'banned');
  end if;
  if v_user.status = 'restricted' then
    return jsonb_build_object('ok', false, 'code', 'restricted');
  end if;

  select * into v_rc
  from public.redeem_codes r
  where upper(r.code) = v_code
  for update;

  if not found or v_rc.active is not true then
    return jsonb_build_object('ok', false, 'code', 'invalid_code');
  end if;
  if v_rc.expires_at is not null and v_rc.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if exists (
    select 1 from public.redeem_code_uses u
     where u.code_id = v_rc.id and u.user_id = p_user
  ) then
    return jsonb_build_object('ok', false, 'code', 'already_used');
  end if;
  if v_rc.used_count >= v_rc.max_uses then
    return jsonb_build_object('ok', false, 'code', 'used_up');
  end if;

  update public.redeem_codes
     set used_count = used_count + 1
   where id = v_rc.id;

  insert into public.redeem_code_uses (code_id, user_id)
  values (v_rc.id, p_user);

  update public.users
     set balance_syp = balance_syp + v_rc.amount_syp
   where id = p_user
   returning balance_syp into v_balance;

  insert into public.transactions (user_id, kind, amount_syp, note, ref)
  values (
    p_user, 'voucher_redeem', v_rc.amount_syp,
    left('استرداد كود: ' || upper(v_rc.code), 200), v_rc.id::text
  );

  return jsonb_build_object('ok', true, 'amount_syp', v_rc.amount_syp, 'balance', v_balance);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'code', 'already_used');
end;
$$;

revoke all on function public.tamnha_redeem_code(uuid, text) from public, anon, authenticated;
grant execute on function public.tamnha_redeem_code(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 5) Atomic user-to-user transfer
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_transfer(
  p_from uuid,
  p_to_username text,
  p_amount numeric
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_to_key text := lower(btrim(coalesce(p_to_username, '')));
  v_amount numeric := round(coalesce(p_amount, 0), 2);
  v_from public.users%rowtype;
  v_to public.users%rowtype;
  v_balance numeric;
  v_name text;
  v_transfer public.transfers%rowtype;
begin
  if v_to_key = '' then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_to_key like '@%' then
    v_to_key := substr(v_to_key, 2);
  end if;
  if p_amount is null or p_amount = 'NaN'::numeric or p_amount <= 0 or p_amount <> v_amount or v_amount > 100000000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;
  if p_from is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  select * into v_to
  from public.users u
  where (u.username is not null and lower(u.username) = v_to_key)
     or (v_to_key ~ '^[0-9]{1,18}$' and u.telegram_id = v_to_key::bigint)
  order by case when lower(coalesce(u.username, '')) = v_to_key then 0 else 1 end
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_to.id = p_from then
    return jsonb_build_object('ok', false, 'code', 'self');
  end if;

  -- Lock both accounts in a deterministic order to avoid deadlocks.
  if p_from < v_to.id then
    select * into v_from from public.users u where u.id = p_from for update;
    select * into v_to from public.users u where u.id = v_to.id for update;
  else
    select * into v_to from public.users u where u.id = v_to.id for update;
    select * into v_from from public.users u where u.id = p_from for update;
  end if;

  if v_from.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_from.is_banned or v_from.status = 'banned' then
    return jsonb_build_object('ok', false, 'code', 'banned');
  end if;
  if v_from.status = 'restricted' then
    return jsonb_build_object('ok', false, 'code', 'restricted');
  end if;
  if v_to.is_banned or v_to.status = 'banned' then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_from.balance_syp < v_amount then
    return jsonb_build_object('ok', false, 'code', 'insufficient', 'balance_syp', v_from.balance_syp);
  end if;

  update public.users
     set balance_syp = balance_syp - v_amount
   where id = v_from.id
   returning balance_syp into v_balance;

  update public.users
     set balance_syp = balance_syp + v_amount
   where id = v_to.id;

  v_name := coalesce(nullif(btrim(v_to.first_name), ''), nullif(v_to.username, ''), 'مستخدم');

  insert into public.transfers (from_user, to_user, amount_syp, ref)
  values (v_from.id, v_to.id, v_amount, 'TR-' || left(replace(gen_random_uuid()::text, '-', ''), 12))
  returning * into v_transfer;

  insert into public.transactions (user_id, kind, amount_syp, note, ref)
  values (
    v_from.id, 'transfer_out', -v_amount,
    left('تحويل إلى ' || v_name, 200), v_transfer.ref
  );

  insert into public.transactions (user_id, kind, amount_syp, note, ref)
  values (
    v_to.id, 'transfer_in', v_amount,
    left('تحويل من ' || coalesce(nullif(btrim(v_from.first_name), ''), nullif(v_from.username, ''), 'مستخدم'), 200),
    v_transfer.ref
  );

  return jsonb_build_object(
    'ok', true,
    'to_name', v_name,
    'to_username', v_to.username,
    'amount_syp', v_amount,
    'balance', v_balance,
    'ref', v_transfer.ref
  );
end;
$$;

revoke all on function public.tamnha_transfer(uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.tamnha_transfer(uuid, text, numeric) to service_role;

-- ---------------------------------------------------------------------------
-- 6) Admin vouchers
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_admin_list_vouchers()
returns jsonb
language sql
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
        'active', v.active,
        'sort_order', v.sort_order,
        'created_at', v.created_at,
        'available_count', (select count(*) from public.voucher_codes c where c.voucher_id = v.id and c.status = 'available'),
        'sold_count', (select count(*) from public.voucher_codes c where c.voucher_id = v.id and c.status = 'sold')
      ) order by v.sort_order asc, v.created_at desc)
      from public.vouchers v
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.tamnha_admin_list_vouchers() from public, anon, authenticated;
grant execute on function public.tamnha_admin_list_vouchers() to service_role;

create or replace function public.tamnha_admin_voucher_upsert(
  p_id uuid default null,
  p_title_ar text default null,
  p_title_en text default null,
  p_image_url text default null,
  p_amount_syp numeric default 0,
  p_price_syp numeric default 0,
  p_active boolean default true,
  p_sort_order int default 0
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_title_ar text := trim(coalesce(p_title_ar, ''));
  v_title_en text := nullif(trim(coalesce(p_title_en, '')), '');
  v_image text := nullif(trim(coalesce(p_image_url, '')), '');
  v_amount numeric := coalesce(p_amount_syp, 0);
  v_price numeric := coalesce(p_price_syp, 0);
  v_sort int := coalesce(p_sort_order, 0);
  v_voucher public.vouchers%rowtype;
begin
  if char_length(v_title_ar) < 1 or char_length(v_title_ar) > 200 then
    return jsonb_build_object('ok', false, 'code', 'invalid_title');
  end if;
  if v_title_en is not null and char_length(v_title_en) > 200 then
    return jsonb_build_object('ok', false, 'code', 'invalid_title');
  end if;
  if v_image is not null and (char_length(v_image) > 1000 or v_image !~* '^https?://') then
    return jsonb_build_object('ok', false, 'code', 'invalid_url');
  end if;
  if v_amount < 0 or v_amount > 100000000 or v_price < 0 or v_price > 100000000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;
  if v_sort < -100000 or v_sort > 100000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;

  if p_id is null then
    insert into public.vouchers (title_ar, title_en, image_url, amount_syp, price_syp, active, sort_order)
    values (v_title_ar, v_title_en, v_image, v_amount, v_price, coalesce(p_active, true), v_sort)
    returning * into v_voucher;
  else
    update public.vouchers
       set title_ar = v_title_ar,
           title_en = v_title_en,
           image_url = v_image,
           amount_syp = v_amount,
           price_syp = v_price,
           active = coalesce(p_active, active),
           sort_order = v_sort
     where id = p_id
     returning * into v_voucher;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'voucher_not_found');
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'voucher', jsonb_build_object(
      'id', v_voucher.id,
      'title_ar', v_voucher.title_ar,
      'title_en', v_voucher.title_en,
      'image_url', v_voucher.image_url,
      'amount_syp', v_voucher.amount_syp,
      'price_syp', v_voucher.price_syp,
      'active', v_voucher.active,
      'sort_order', v_voucher.sort_order,
      'created_at', v_voucher.created_at,
      'available_count', (select count(*) from public.voucher_codes c where c.voucher_id = v_voucher.id and c.status = 'available'),
      'sold_count', (select count(*) from public.voucher_codes c where c.voucher_id = v_voucher.id and c.status = 'sold')
    )
  );
end;
$$;

revoke all on function public.tamnha_admin_voucher_upsert(uuid, text, text, text, numeric, numeric, boolean, int)
  from public, anon, authenticated;
grant execute on function public.tamnha_admin_voucher_upsert(uuid, text, text, text, numeric, numeric, boolean, int)
  to service_role;

create or replace function public.tamnha_admin_voucher_toggle(
  p_id uuid,
  p_active boolean
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_voucher public.vouchers%rowtype;
begin
  if p_active is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;
  update public.vouchers set active = p_active where id = p_id returning * into v_voucher;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'voucher_not_found');
  end if;
  return jsonb_build_object(
    'ok', true,
    'voucher', jsonb_build_object(
      'id', v_voucher.id,
      'title_ar', v_voucher.title_ar,
      'title_en', v_voucher.title_en,
      'image_url', v_voucher.image_url,
      'amount_syp', v_voucher.amount_syp,
      'price_syp', v_voucher.price_syp,
      'active', v_voucher.active,
      'sort_order', v_voucher.sort_order,
      'created_at', v_voucher.created_at,
      'available_count', (select count(*) from public.voucher_codes c where c.voucher_id = v_voucher.id and c.status = 'available'),
      'sold_count', (select count(*) from public.voucher_codes c where c.voucher_id = v_voucher.id and c.status = 'sold')
    )
  );
end;
$$;

revoke all on function public.tamnha_admin_voucher_toggle(uuid, boolean) from public, anon, authenticated;
grant execute on function public.tamnha_admin_voucher_toggle(uuid, boolean) to service_role;

create or replace function public.tamnha_admin_voucher_codes_add(
  p_voucher uuid,
  p_codes text[]
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_code text;
  v_added int := 0;
  v_skipped int := 0;
  v_voucher_id uuid;
begin
  if p_voucher is null then
    return jsonb_build_object('ok', false, 'code', 'voucher_not_found');
  end if;
  select v.id into v_voucher_id from public.vouchers v where v.id = p_voucher;
  if v_voucher_id is null then
    return jsonb_build_object('ok', false, 'code', 'voucher_not_found');
  end if;
  if p_codes is null then
    return jsonb_build_object('ok', true, 'added', 0, 'skipped', 0);
  end if;

  foreach v_code in array p_codes loop
    v_code := upper(btrim(coalesce(v_code, '')));
    if v_code = '' or char_length(v_code) > 200 then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    insert into public.voucher_codes (voucher_id, code)
    values (v_voucher_id, v_code)
    on conflict do nothing;
    if found then
      v_added := v_added + 1;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'added', v_added, 'skipped', v_skipped);
end;
$$;

revoke all on function public.tamnha_admin_voucher_codes_add(uuid, text[]) from public, anon, authenticated;
grant execute on function public.tamnha_admin_voucher_codes_add(uuid, text[]) to service_role;

create or replace function public.tamnha_admin_voucher_code_delete(p_code uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_row public.voucher_codes%rowtype;
begin
  select * into v_row from public.voucher_codes c where c.id = p_code for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'code_not_found');
  end if;
  if v_row.status = 'sold' then
    return jsonb_build_object('ok', false, 'code', 'code_sold');
  end if;
  delete from public.voucher_codes where id = p_code;
  return jsonb_build_object('ok', true, 'deleted', true);
end;
$$;

revoke all on function public.tamnha_admin_voucher_code_delete(uuid) from public, anon, authenticated;
grant execute on function public.tamnha_admin_voucher_code_delete(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 7) Admin redeem codes
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_admin_list_redeem_codes()
returns jsonb
language sql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select jsonb_build_object(
    'ok', true,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'code', r.code,
        'amount_syp', r.amount_syp,
        'max_uses', r.max_uses,
        'used_count', r.used_count,
        'active', r.active,
        'expires_at', r.expires_at,
        'created_at', r.created_at
      ) order by r.created_at desc)
      from public.redeem_codes r
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.tamnha_admin_list_redeem_codes() from public, anon, authenticated;
grant execute on function public.tamnha_admin_list_redeem_codes() to service_role;

create or replace function public.tamnha_admin_redeem_code_add(
  p_code text default null,
  p_amount_syp numeric default 0,
  p_max_uses int default 1,
  p_expires_at timestamptz default null,
  p_active boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_amount numeric := coalesce(p_amount_syp, 0);
  v_max int := coalesce(p_max_uses, 1);
  v_rc public.redeem_codes%rowtype;
begin
  if v_code = '' or char_length(v_code) > 200 then
    return jsonb_build_object('ok', false, 'code', 'invalid_code');
  end if;
  if v_amount <= 0 or v_amount > 100000000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;
  if v_max < 1 or v_max > 1000000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;
  if exists (select 1 from public.redeem_codes r where upper(r.code) = v_code) then
    return jsonb_build_object('ok', false, 'code', 'code_exists');
  end if;

  insert into public.redeem_codes (code, amount_syp, max_uses, active, expires_at)
  values (v_code, v_amount, v_max, coalesce(p_active, true), p_expires_at)
  returning * into v_rc;

  return jsonb_build_object(
    'ok', true,
    'redeem_code', jsonb_build_object(
      'id', v_rc.id,
      'code', v_rc.code,
      'amount_syp', v_rc.amount_syp,
      'max_uses', v_rc.max_uses,
      'used_count', v_rc.used_count,
      'active', v_rc.active,
      'expires_at', v_rc.expires_at,
      'created_at', v_rc.created_at
    )
  );
exception when unique_violation then
  return jsonb_build_object('ok', false, 'code', 'code_exists');
end;
$$;

revoke all on function public.tamnha_admin_redeem_code_add(text, numeric, int, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function public.tamnha_admin_redeem_code_add(text, numeric, int, timestamptz, boolean)
  to service_role;

create or replace function public.tamnha_admin_redeem_code_toggle(
  p_id uuid,
  p_active boolean
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_rc public.redeem_codes%rowtype;
begin
  if p_active is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;
  update public.redeem_codes set active = p_active where id = p_id returning * into v_rc;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'redeem_code_not_found');
  end if;
  return jsonb_build_object(
    'ok', true,
    'redeem_code', jsonb_build_object(
      'id', v_rc.id,
      'code', v_rc.code,
      'amount_syp', v_rc.amount_syp,
      'max_uses', v_rc.max_uses,
      'used_count', v_rc.used_count,
      'active', v_rc.active,
      'expires_at', v_rc.expires_at,
      'created_at', v_rc.created_at
    )
  );
end;
$$;

revoke all on function public.tamnha_admin_redeem_code_toggle(uuid, boolean) from public, anon, authenticated;
grant execute on function public.tamnha_admin_redeem_code_toggle(uuid, boolean) to service_role;
