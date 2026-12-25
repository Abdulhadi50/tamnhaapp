-- 007_ton_topup_and_admin.sql — tamnhaapp
-- Idempotent migration:
--   * TON top-up settings, intents and payments
--   * atomic idempotent TON diamond credit RPC
--   * admin diamonds adjustment RPC
--   * protect the admin account (telegram_id 1199298908) from being banned
--   * seed the three withdrawal methods (شام كاش / بايننس / ليرتك)
-- Requires 006_referrals_and_fixes.sql.

-- ---------------------------------------------------------------------------
-- 1) TON settings (single row)
-- ---------------------------------------------------------------------------
create table if not exists public.ton_settings (
  id smallint primary key default 1 check (id = 1),
  diamonds_per_ton integer not null default 150 check (diamonds_per_ton > 0),
  min_ton numeric not null default 0.01 check (min_ton >= 0)
);

insert into public.ton_settings (id, diamonds_per_ton, min_ton)
values (1, 150, 0.01)
on conflict (id) do nothing;

alter table public.ton_settings enable row level security;
revoke all on table public.ton_settings from public, anon, authenticated;
grant all on table public.ton_settings to service_role;

-- ---------------------------------------------------------------------------
-- 2) TON top-up intents: one fixed memo per Telegram user
-- ---------------------------------------------------------------------------
create table if not exists public.ton_topup_intents (
  telegram_id bigint primary key check (telegram_id > 0),
  memo text not null unique check (char_length(btrim(memo)) > 0),
  created_at timestamptz not null default now()
);

alter table public.ton_topup_intents enable row level security;
revoke all on table public.ton_topup_intents from public, anon, authenticated;
grant all on table public.ton_topup_intents to service_role;

-- ---------------------------------------------------------------------------
-- 3) TON payments: one row per credited transaction hash (idempotency key)
-- ---------------------------------------------------------------------------
create table if not exists public.ton_payments (
  id uuid primary key default gen_random_uuid(),
  tx_hash text not null unique check (char_length(btrim(tx_hash)) > 0),
  lt bigint,
  utime bigint,
  from_addr text,
  amount_nano numeric,
  memo text,
  telegram_id bigint,
  diamonds integer not null default 0 check (diamonds >= 0),
  status text not null default 'credited' check (status in ('credited')),
  credited_at timestamptz not null default now()
);

create index if not exists ton_payments_telegram_idx
  on public.ton_payments (telegram_id, credited_at desc);

alter table public.ton_payments enable row level security;
revoke all on table public.ton_payments from public, anon, authenticated;
grant all on table public.ton_payments to service_role;

-- ---------------------------------------------------------------------------
-- 4) Transaction kinds: ensure diamond_deposit / admin_adjust are allowed
-- ---------------------------------------------------------------------------
alter table public.transactions
  drop constraint if exists transactions_kind_chk;

alter table public.transactions
  add constraint transactions_kind_chk check (
    kind in (
      'task', 'deposit', 'withdraw', 'bonus', 'prize', 'reward', 'refund', 'admin',
      'admin_adjust', 'task_reward', 'withdraw_refund', 'diamond_deposit'
    )
  );

-- ---------------------------------------------------------------------------
-- 5) Admin identity helper (DB-side protection)
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_is_admin_telegram_id(p_telegram_id bigint)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(
    p_telegram_id is not null and (
      p_telegram_id = 1199298908
      or exists (
        select 1
        from public.app_settings s
        cross join lateral jsonb_array_elements_text(
          case when jsonb_typeof(s.value) = 'array' then s.value else '[]'::jsonb end
        ) as e(val)
        where s.key in ('admin_ids', 'admin_telegram_ids')
          and btrim(e.val) = p_telegram_id::text
      )
    ),
    false
  );
$$;

revoke all on function public.tamnha_is_admin_telegram_id(bigint) from public, anon, authenticated;
grant execute on function public.tamnha_is_admin_telegram_id(bigint) to service_role;

-- Trigger preventing any direct UPDATE from banning the admin account.
create or replace function public.tamnha_users_protect_admin()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if not public.tamnha_is_admin_telegram_id(new.telegram_id) then
    return new;
  end if;

  if new.is_banned is true then
    if tg_op = 'INSERT' then
      raise exception 'admin_protected' using errcode = 'P0001';
    end if;
    if old.is_banned is distinct from true then
      raise exception 'admin_protected' using errcode = 'P0001';
    end if;
  end if;

  if new.status = 'banned' then
    if tg_op = 'INSERT' then
      raise exception 'admin_protected' using errcode = 'P0001';
    end if;
    if old.status is distinct from 'banned' then
      raise exception 'admin_protected' using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.tamnha_users_protect_admin() from public, anon, authenticated;

drop trigger if exists trg_users_protect_admin on public.users;
create trigger trg_users_protect_admin
before insert or update on public.users
for each row execute function public.tamnha_users_protect_admin();

-- ---------------------------------------------------------------------------
-- 6) TON intent RPC: create/return the user's fixed memo
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_ton_intent(p_telegram_id bigint)
returns table (memo text)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_memo text;
  v_attempt int := 0;
begin
  if p_telegram_id is null or p_telegram_id <= 0 then
    raise exception 'invalid_telegram_id' using errcode = '22023';
  end if;

  select i.memo into v_memo
  from public.ton_topup_intents i
  where i.telegram_id = p_telegram_id;

  if v_memo is not null then
    return query select v_memo as memo;
    return;
  end if;

  loop
    v_attempt := v_attempt + 1;
    v_memo := 'TM' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

    begin
      insert into public.ton_topup_intents (telegram_id, memo)
      values (p_telegram_id, v_memo)
      on conflict (telegram_id) do nothing;
    exception when unique_violation then
      if v_attempt >= 8 then
        raise;
      end if;
      continue;
    end;

    select i.memo into v_memo
    from public.ton_topup_intents i
    where i.telegram_id = p_telegram_id;

    if v_memo is null then
      raise exception 'memo_generation_failed';
    end if;

    return query select v_memo as memo;
    return;
  end loop;
end;
$$;

revoke all on function public.tamnha_ton_intent(bigint) from public, anon, authenticated;
grant execute on function public.tamnha_ton_intent(bigint) to service_role;

-- ---------------------------------------------------------------------------
-- 7) Atomic idempotent TON credit RPC
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_ton_credit(
  p_tx_hash text,
  p_lt bigint,
  p_utime bigint,
  p_from_addr text,
  p_amount_nano numeric,
  p_memo text,
  p_telegram_id bigint,
  p_diamonds int
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_tx_hash text := btrim(coalesce(p_tx_hash, ''));
  v_user public.users%rowtype;
  v_payment_id uuid;
  v_balance numeric;
begin
  if p_telegram_id is null or p_telegram_id <= 0 then
    return jsonb_build_object('credited', false, 'balance', 0, 'code', 'invalid_telegram_id');
  end if;

  if v_tx_hash = '' or char_length(v_tx_hash) > 256 then
    select coalesce(u.diamonds, 0) into v_balance from public.users u where u.telegram_id = p_telegram_id;
    return jsonb_build_object('credited', false, 'balance', coalesce(v_balance, 0), 'code', 'invalid_tx_hash');
  end if;

  if p_diamonds is null or p_diamonds <= 0 or p_diamonds > 1000000000 then
    select coalesce(u.diamonds, 0) into v_balance from public.users u where u.telegram_id = p_telegram_id;
    return jsonb_build_object('credited', false, 'balance', coalesce(v_balance, 0), 'code', 'invalid_diamonds');
  end if;

  if p_amount_nano is not null and p_amount_nano < 0 then
    select coalesce(u.diamonds, 0) into v_balance from public.users u where u.telegram_id = p_telegram_id;
    return jsonb_build_object('credited', false, 'balance', coalesce(v_balance, 0), 'code', 'invalid_amount');
  end if;

  -- Serialize credits for the same user; tx_hash uniqueness handles cross-user races.
  select * into v_user
  from public.users u
  where u.telegram_id = p_telegram_id
  for update;

  if not found then
    return jsonb_build_object('credited', false, 'balance', 0, 'code', 'user_not_found');
  end if;

  insert into public.ton_payments (
    tx_hash, lt, utime, from_addr, amount_nano, memo, telegram_id, diamonds, status, credited_at
  )
  values (
    v_tx_hash,
    p_lt,
    p_utime,
    nullif(btrim(coalesce(p_from_addr, '')), ''),
    p_amount_nano,
    nullif(btrim(coalesce(p_memo, '')), ''),
    p_telegram_id,
    p_diamonds,
    'credited',
    now()
  )
  on conflict (tx_hash) do nothing
  returning id into v_payment_id;

  if v_payment_id is null then
    return jsonb_build_object('credited', false, 'balance', v_user.diamonds);
  end if;

  update public.users
     set diamonds = diamonds + p_diamonds
   where id = v_user.id
   returning diamonds into v_balance;

  insert into public.transactions (user_id, kind, amount_syp, amount_diamonds, note, ref)
  values (v_user.id, 'diamond_deposit', 0, p_diamonds, 'TON', v_tx_hash);

  return jsonb_build_object('credited', true, 'balance', v_balance);
end;
$$;

revoke all on function public.tamnha_ton_credit(text, bigint, bigint, text, numeric, text, bigint, int)
  from public, anon, authenticated;
grant execute on function public.tamnha_ton_credit(text, bigint, bigint, text, numeric, text, bigint, int)
  to service_role;

-- ---------------------------------------------------------------------------
-- 8) Admin diamonds adjustment RPC
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_admin_adjust_diamonds(
  p_user uuid,
  p_delta int,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user public.users%rowtype;
  v_note text := coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'تعديل ماسات من الإدارة');
  v_new bigint;
  v_tx public.transactions%rowtype;
begin
  if p_delta is null or p_delta = 0 or abs(p_delta::bigint) > 1000000000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;

  select * into v_user from public.users u where u.id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
  end if;

  v_new := v_user.diamonds::bigint + p_delta::bigint;
  if v_new < 0 then
    return jsonb_build_object('ok', false, 'code', 'insufficient_diamonds', 'balance_diamonds', v_user.diamonds);
  end if;
  if v_new > 2147483647 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;

  update public.users set diamonds = v_new::int where id = p_user;

  insert into public.transactions (user_id, kind, amount_syp, amount_diamonds, note, ref)
  values (p_user, 'admin_adjust', 0, p_delta, left(v_note, 200), 'ADMIN-' || left(replace(gen_random_uuid()::text, '-', ''), 12))
  returning * into v_tx;

  return jsonb_build_object(
    'ok', true,
    'balance_diamonds', v_new,
    'transaction', jsonb_build_object(
      'id', v_tx.id, 'kind', v_tx.kind, 'amount_syp', v_tx.amount_syp,
      'amount_diamonds', v_tx.amount_diamonds, 'note', v_tx.note,
      'ref', v_tx.ref, 'created_at', v_tx.created_at
    )
  );
end;
$$;

revoke all on function public.tamnha_admin_adjust_diamonds(uuid, int, text) from public, anon, authenticated;
grant execute on function public.tamnha_admin_adjust_diamonds(uuid, int, text) to service_role;

-- ---------------------------------------------------------------------------
-- 9) Admin ban RPC: refuse to ban protected admin accounts
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_admin_set_ban(
  p_user uuid,
  p_banned boolean,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user public.users%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if p_banned is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;

  select * into v_user from public.users u where u.id = p_user for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'user_not_found'); end if;

  if p_banned and public.tamnha_is_admin_telegram_id(v_user.telegram_id) then
    return jsonb_build_object('ok', false, 'code', 'admin_protected');
  end if;

  if p_banned then
    update public.users
       set is_banned = true,
           status = 'banned',
           status_reason = v_reason
     where id = p_user
     returning * into v_user;
  else
    update public.users
       set is_banned = false,
           status = case when status = 'banned' then 'active' else status end,
           status_reason = null
     where id = p_user
     returning * into v_user;
  end if;

  return jsonb_build_object(
    'ok', true,
    'user', jsonb_build_object(
      'id', v_user.id, 'telegram_id', v_user.telegram_id, 'username', v_user.username,
      'first_name', v_user.first_name, 'balance_syp', v_user.balance_syp,
      'diamonds', v_user.diamonds, 'is_banned', v_user.is_banned,
      'status', v_user.status, 'status_reason', v_user.status_reason
    )
  );
exception when raise_exception then
  if sqlerrm = 'admin_protected' then
    return jsonb_build_object('ok', false, 'code', 'admin_protected');
  end if;
  raise;
end;
$$;

revoke all on function public.tamnha_admin_set_ban(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.tamnha_admin_set_ban(uuid, boolean, text) to service_role;

-- ---------------------------------------------------------------------------
-- 10) Withdrawal methods: شام كاش (active), بايننس (active), ليرتك (disabled)
-- ---------------------------------------------------------------------------
update public.withdraw_methods
   set icon = 'wallet', active = true, min_syp = 5000
 where name = 'شام كاش';
insert into public.withdraw_methods (name, icon, active, min_syp)
select 'شام كاش', 'wallet', true, 5000
where not exists (select 1 from public.withdraw_methods where name = 'شام كاش');

update public.withdraw_methods
   set icon = 'exchange', active = true, min_syp = 5000
 where name = 'بايننس';
insert into public.withdraw_methods (name, icon, active, min_syp)
select 'بايننس', 'exchange', true, 5000
where not exists (select 1 from public.withdraw_methods where name = 'بايننس');

update public.withdraw_methods
   set icon = 'coin', active = false, min_syp = 5000
 where name = 'ليرتك';
insert into public.withdraw_methods (name, icon, active, min_syp)
select 'ليرتك', 'coin', false, 5000
where not exists (select 1 from public.withdraw_methods where name = 'ليرتك');
