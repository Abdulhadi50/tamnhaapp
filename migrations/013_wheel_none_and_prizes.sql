-- 013_wheel_none_and_prizes.sql — tamnhaapp
-- Idempotent migration:
--   * wheel_prizes / wheel_spins accept kind 'none' (empty card, amount 0)
--   * replaces default prizes with the final 10-card distribution (weights sum 100)
--   * tamnha_wheel_spin handles 'none': logs spin, credits nothing, writes no transaction
-- Requires 012_wheel_of_fortune.sql.

-- ---------------------------------------------------------------------------
-- 1) Constraints: allow 'none' with amount = 0
-- ---------------------------------------------------------------------------
alter table public.wheel_prizes drop constraint if exists wheel_prizes_kind_check;
alter table public.wheel_prizes drop constraint if exists wheel_prizes_amount_check;
alter table public.wheel_prizes
  add constraint wheel_prizes_kind_check check (kind in ('diamonds', 'syp', 'none'));
alter table public.wheel_prizes
  add constraint wheel_prizes_amount_check check (
    (kind = 'none' and amount = 0) or (kind <> 'none' and amount > 0)
  );

alter table public.wheel_spins drop constraint if exists wheel_spins_prize_kind_check;
alter table public.wheel_spins drop constraint if exists wheel_spins_amount_check;
alter table public.wheel_spins
  add constraint wheel_spins_prize_kind_check check (prize_kind in ('diamonds', 'syp', 'none'));
alter table public.wheel_spins
  add constraint wheel_spins_amount_check check (
    (prize_kind = 'none' and amount = 0) or (prize_kind <> 'none' and amount > 0)
  );

-- ---------------------------------------------------------------------------
-- 2) Final 10-prize distribution (weights: 10 each = 100)
--    Order on wheel: 25 dia, 2000 dia, 50 syp, none, 100 dia, 200 syp,
--                    250 dia, 100 syp, 500 dia, none
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from public.wheel_prizes where kind = 'none') then
    delete from public.wheel_prizes;
    insert into public.wheel_prizes (kind, amount, weight, active, sort_order) values
      ('diamonds', 25,   10, true, 1),
      ('diamonds', 2000, 10, true, 2),
      ('syp',      50,   10, true, 3),
      ('none',     0,    10, true, 4),
      ('diamonds', 100,  10, true, 5),
      ('syp',      200,  10, true, 6),
      ('diamonds', 250,  10, true, 7),
      ('syp',      100,  10, true, 8),
      ('diamonds', 500,  10, true, 9),
      ('none',     0,    10, true, 10);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 3) Spin (handles 'none')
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

  v_diamonds := v_user.diamonds;
  v_balance_syp := v_user.balance_syp;

  if v_prize.kind = 'diamonds' then
    update public.users set diamonds = diamonds + v_prize.amount::int where id = v_user.id
      returning diamonds, balance_syp into v_diamonds, v_balance_syp;
    insert into public.transactions (user_id, kind, amount_syp, amount_diamonds, note)
    values (v_user.id, 'wheel', 0, v_prize.amount::int, 'عجلة الحظ');
  elsif v_prize.kind = 'syp' then
    update public.users set balance_syp = balance_syp + v_prize.amount where id = v_user.id
      returning diamonds, balance_syp into v_diamonds, v_balance_syp;
    insert into public.transactions (user_id, kind, amount_syp, amount_diamonds, note)
    values (v_user.id, 'wheel', v_prize.amount, 0, 'عجلة الحظ');
  end if;
  -- kind = 'none': empty card, no balance change, no transaction.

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
