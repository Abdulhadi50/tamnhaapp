-- 012_wheel_of_fortune.sql — tamnhaapp
-- Idempotent migration:
--   * transactions_kind_chk adds 'wheel'
--   * wheel_prizes (diamonds 10..2000, syp 5..200) + wheel_spins
--   * app_settings 'wheel' = {"daily_spins": 1}
--   * tamnha_wheel_spin(p_telegram_id) atomic daily spin (Damascus day), weighted prize, credits balance, kind='wheel'
--   * tamnha_wheel_state(p_telegram_id) -> {prizes, spins_left, daily_spins}
-- Requires 011_user_vouchers_and_search.sql.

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
      'voucher_buy', 'voucher_redeem', 'transfer_in', 'transfer_out', 'wheel'
    )
  );

-- ---------------------------------------------------------------------------
-- 2) Tables
-- ---------------------------------------------------------------------------
create table if not exists public.wheel_prizes (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('diamonds', 'syp')),
  amount numeric(14,2) not null check (amount > 0),
  weight int not null default 1 check (weight >= 1),
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists wheel_prizes_active_idx
  on public.wheel_prizes (active, sort_order, created_at);

create table if not exists public.wheel_spins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  prize_kind text not null check (prize_kind in ('diamonds', 'syp')),
  amount numeric(14,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

create index if not exists wheel_spins_user_created_idx
  on public.wheel_spins (user_id, created_at desc);

alter table public.wheel_prizes enable row level security;
alter table public.wheel_spins enable row level security;

revoke all on table public.wheel_prizes from public, anon, authenticated;
revoke all on table public.wheel_spins from public, anon, authenticated;
grant select, insert, update, delete on table public.wheel_prizes to service_role;
grant select, insert, update, delete on table public.wheel_spins to service_role;

-- ---------------------------------------------------------------------------
-- 3) Default prizes + settings (only seed once)
-- ---------------------------------------------------------------------------
insert into public.wheel_prizes (kind, amount, weight, active, sort_order)
select v.kind, v.amount, 1, true, v.sort_order
from (values
  ('diamonds', 10, 1),
  ('diamonds', 25, 2),
  ('diamonds', 50, 3),
  ('diamonds', 100, 4),
  ('diamonds', 250, 5),
  ('diamonds', 500, 6),
  ('diamonds', 1000, 7),
  ('diamonds', 2000, 8),
  ('syp', 5, 9),
  ('syp', 10, 10),
  ('syp', 25, 11),
  ('syp', 50, 12),
  ('syp', 100, 13),
  ('syp', 200, 14)
) as v(kind, amount, sort_order)
where not exists (select 1 from public.wheel_prizes);

insert into public.app_settings (key, value)
values ('wheel', '{"daily_spins": 1}'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 4) Helpers
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_wheel_daily_spins()
returns int
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_val jsonb;
  v_n int := 1;
begin
  select s.value into v_val from public.app_settings s where s.key = 'wheel';
  if v_val is not null and jsonb_typeof(v_val) = 'object' then
    if coalesce(v_val->>'daily_spins', '') ~ '^[0-9]+$' then
      v_n := least((v_val->>'daily_spins')::int, 100);
    end if;
  end if;
  return greatest(v_n, 0);
end;
$$;

revoke all on function public.tamnha_wheel_daily_spins() from public, anon, authenticated;
grant execute on function public.tamnha_wheel_daily_spins() to service_role;

-- ---------------------------------------------------------------------------
-- 5) Wheel state
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_wheel_state(p_telegram_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user_id uuid;
  v_daily int;
  v_used int := 0;
  v_prizes jsonb;
begin
  v_daily := public.tamnha_wheel_daily_spins();

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id,
           'kind', p.kind,
           'amount', p.amount,
           'weight', p.weight,
           'sort_order', p.sort_order
         ) order by p.sort_order asc, p.created_at asc), '[]'::jsonb)
    into v_prizes
    from public.wheel_prizes p
   where p.active = true;

  if p_telegram_id is not null and p_telegram_id > 0 then
    select u.id into v_user_id from public.users u where u.telegram_id = p_telegram_id;
  end if;

  if v_user_id is not null then
    select count(*)::int into v_used
      from public.wheel_spins s
     where s.user_id = v_user_id
       and (s.created_at at time zone 'Asia/Damascus')::date = (now() at time zone 'Asia/Damascus')::date;
  end if;

  return jsonb_build_object(
    'ok', true,
    'prizes', v_prizes,
    'daily_spins', v_daily,
    'spins_left', case when v_user_id is null then 0 else greatest(v_daily - v_used, 0) end
  );
end;
$$;

revoke all on function public.tamnha_wheel_state(bigint) from public, anon, authenticated;
grant execute on function public.tamnha_wheel_state(bigint) to service_role;

-- ---------------------------------------------------------------------------
-- 6) Spin (atomic)
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_wheel_spin(p_telegram_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user public.users%rowtype;
  v_daily int;
  v_used int := 0;
  v_total numeric := 0;
  v_roll numeric;
  v_acc numeric := 0;
  v_prize public.wheel_prizes%rowtype;
  v_spins_left int;
  v_balance_syp numeric;
  v_diamonds int;
begin
  if p_telegram_id is null or p_telegram_id <= 0 then
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
  end if;

  -- Serialize spins per user.
  perform pg_advisory_xact_lock(p_telegram_id);

  select * into v_user from public.users u where u.telegram_id = p_telegram_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
  end if;
  if v_user.is_banned or v_user.status = 'banned' then
    return jsonb_build_object('ok', false, 'code', 'banned');
  end if;

  v_daily := public.tamnha_wheel_daily_spins();
  select count(*)::int into v_used
    from public.wheel_spins s
   where s.user_id = v_user.id
     and (s.created_at at time zone 'Asia/Damascus')::date = (now() at time zone 'Asia/Damascus')::date;

  if v_used >= v_daily then
    return jsonb_build_object('ok', false, 'code', 'no_spins', 'spins_left', 0, 'daily_spins', v_daily);
  end if;

  select coalesce(sum(p.weight), 0)::numeric into v_total
    from public.wheel_prizes p where p.active = true;
  if v_total <= 0 then
    return jsonb_build_object('ok', false, 'code', 'no_prizes');
  end if;

  v_roll := random() * v_total;
  for v_prize in
    select p.* from public.wheel_prizes p
     where p.active = true
     order by p.sort_order asc, p.created_at asc, p.id asc
  loop
    v_acc := v_acc + v_prize.weight;
    exit when v_roll < v_acc;
  end loop;

  if v_prize.id is null then
    select p.* into v_prize from public.wheel_prizes p
     where p.active = true order by p.sort_order asc, p.created_at asc, p.id asc limit 1;
  end if;
  if v_prize.id is null then
    return jsonb_build_object('ok', false, 'code', 'no_prizes');
  end if;

  if v_prize.kind = 'diamonds' then
    update public.users set diamonds = diamonds + v_prize.amount::int where id = v_user.id
      returning diamonds, balance_syp into v_diamonds, v_balance_syp;
    insert into public.transactions (user_id, kind, amount_syp, amount_diamonds, note)
    values (v_user.id, 'wheel', 0, v_prize.amount::int, 'عجلة الحظ');
  else
    update public.users set balance_syp = balance_syp + v_prize.amount where id = v_user.id
      returning diamonds, balance_syp into v_diamonds, v_balance_syp;
    insert into public.transactions (user_id, kind, amount_syp, amount_diamonds, note)
    values (v_user.id, 'wheel', v_prize.amount, 0, 'عجلة الحظ');
  end if;

  insert into public.wheel_spins (user_id, prize_kind, amount)
  values (v_user.id, v_prize.kind, v_prize.amount);

  v_spins_left := greatest(v_daily - (v_used + 1), 0);

  return jsonb_build_object(
    'ok', true,
    'prize', jsonb_build_object('kind', v_prize.kind, 'amount', v_prize.amount),
    'spins_left', v_spins_left,
    'daily_spins', v_daily,
    'balance_syp', v_balance_syp,
    'diamonds', v_diamonds
  );
end;
$$;

revoke all on function public.tamnha_wheel_spin(bigint) from public, anon, authenticated;
grant execute on function public.tamnha_wheel_spin(bigint) to service_role;
