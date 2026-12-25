-- 003_telegram_auth.sql — tamnhaapp
-- Idempotent migration for Telegram Mini App identity, plus RLS/privilege and wallet hardening.
-- Safe to apply after 001/002 and after the live telegram_auth migration.

-- ---------------------------------------------------------------------------
-- 1) Telegram identity columns on public.users
-- ---------------------------------------------------------------------------
alter table public.users
  add column if not exists telegram_id bigint,
  add column if not exists first_name text,
  add column if not exists last_name text,
  add column if not exists photo_url text,
  add column if not exists language_code text default 'ar',
  add column if not exists status text not null default 'active',
  add column if not exists status_reason text,
  add column if not exists last_seen_at timestamptz default now();

update public.users
   set status = 'active'
 where status is null;

alter table public.users
  alter column status set default 'active',
  alter column status set not null,
  alter column language_code set default 'ar',
  alter column last_seen_at set default now();

-- Unique Telegram identity. IF NOT EXISTS is safe when the live unique constraint already exists.
create unique index if not exists users_telegram_id_key
  on public.users (telegram_id);

-- Telegram auth creates internal UUIDs; it does not use Supabase Auth users.
-- The original users.id -> auth.users FK blocks tamnha_upsert_user from creating a row.
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace tn on tn.oid = t.relnamespace
      join pg_class r on r.oid = c.confrelid
      join pg_namespace rn on rn.oid = r.relnamespace
     where tn.nspname = 'public'
       and t.relname = 'users'
       and c.contype = 'f'
       and rn.nspname = 'auth'
       and r.relname = 'users'
  loop
    execute format('alter table public.users drop constraint %I', v_conname);
  end loop;
end
$$;

alter table public.users
  alter column id set default gen_random_uuid();

-- ---------------------------------------------------------------------------
-- 2) Data-integrity constraints (idempotent)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.users'::regclass
       and conname = 'users_status_valid'
  ) then
    alter table public.users
      add constraint users_status_valid
      check (status in ('active', 'restricted', 'banned'));
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.users'::regclass
       and conname = 'users_telegram_id_positive'
  ) then
    alter table public.users
      add constraint users_telegram_id_positive
      check (telegram_id is null or telegram_id > 0);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.users'::regclass
       and conname = 'users_balance_syp_nonnegative'
  ) then
    alter table public.users
      add constraint users_balance_syp_nonnegative
      check (balance_syp >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.users'::regclass
       and conname = 'users_diamonds_nonnegative'
  ) then
    alter table public.users
      add constraint users_diamonds_nonnegative
      check (diamonds >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.tasks'::regclass
       and conname = 'tasks_reward_syp_nonnegative'
  ) then
    alter table public.tasks
      add constraint tasks_reward_syp_nonnegative
      check (reward_syp >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.tasks'::regclass
       and conname = 'tasks_reward_diamonds_nonnegative'
  ) then
    alter table public.tasks
      add constraint tasks_reward_diamonds_nonnegative
      check (reward_diamonds >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.withdrawals'::regclass
       and conname = 'withdrawals_amount_positive'
  ) then
    alter table public.withdrawals
      add constraint withdrawals_amount_positive
      check (amount_syp > 0);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.deposits'::regclass
       and conname = 'deposits_amount_scale'
  ) then
    alter table public.deposits
      add constraint deposits_amount_scale
      check (amount_syp = round(amount_syp, 2));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 3) RLS: all public tables are backend-only; no direct anon/authenticated access
-- ---------------------------------------------------------------------------
alter table public.users enable row level security;
alter table public.tasks enable row level security;
alter table public.task_submissions enable row level security;
alter table public.transactions enable row level security;
alter table public.withdraw_methods enable row level security;
alter table public.withdrawals enable row level security;
alter table public.app_settings enable row level security;
alter table public.deposits enable row level security;

-- Remove policies that allowed client-side writes/reads. The Worker uses service_role.
drop policy if exists users_self_select on public.users;
drop policy if exists tasks_public_read on public.tasks;
drop policy if exists subs_self_select on public.task_submissions;
drop policy if exists subs_self_insert on public.task_submissions;
drop policy if exists tx_self_select on public.transactions;
drop policy if exists wm_public_read on public.withdraw_methods;
drop policy if exists wd_self_select on public.withdrawals;
drop policy if exists wd_self_insert on public.withdrawals;
drop policy if exists settings_public_read on public.app_settings;

-- Least privilege: clients never talk to PostgREST tables directly.
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Future objects created by migrations (postgres) keep the same backend-only default.
alter default privileges for role postgres in schema public
  revoke all on tables from public, anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from public, anon, authenticated;
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres in schema public
  grant all on tables to service_role;
alter default privileges for role postgres in schema public
  grant all on sequences to service_role;
alter default privileges for role postgres in schema public
  grant execute on functions to service_role;

-- ---------------------------------------------------------------------------
-- 4) Atomic wallet and task RPCs (service_role only)
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_upsert_user(
  p_id bigint,
  p_first text,
  p_last text,
  p_username text,
  p_lang text,
  p_photo text,
  p_ref bigint default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  u public.users;
begin
  if p_id is null or p_id <= 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_user');
  end if;

  insert into public.users (
    id, telegram_id, first_name, last_name, username, language_code, photo_url, status
  )
  values (
    gen_random_uuid(),
    p_id,
    nullif(btrim(p_first), ''),
    nullif(btrim(p_last), ''),
    nullif(btrim(p_username), ''),
    coalesce(nullif(btrim(p_lang), ''), 'ar'),
    nullif(btrim(p_photo), ''),
    'active'
  )
  on conflict (telegram_id) do update set
    first_name = excluded.first_name,
    last_name = excluded.last_name,
    username = excluded.username,
    language_code = excluded.language_code,
    photo_url = excluded.photo_url,
    last_seen_at = now()
  returning * into u;

  return jsonb_build_object('ok', true, 'user', to_jsonb(u));
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'username_conflict');
end;
$$;

create or replace function public.tamnha_submit_task(
  p_user uuid,
  p_task uuid,
  p_proof text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user public.users%rowtype;
  v_task public.tasks%rowtype;
  v_sub public.task_submissions%rowtype;
begin
  if p_user is null or p_task is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;

  select * into v_user from public.users where id = p_user;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
  end if;
  if v_user.is_banned or v_user.status = 'banned' then
    return jsonb_build_object('ok', false, 'code', 'banned');
  end if;
  if v_user.status = 'restricted' then
    return jsonb_build_object('ok', false, 'code', 'restricted');
  end if;

  select * into v_task from public.tasks where id = p_task and active = true;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'task_not_found');
  end if;

  if p_proof is not null and length(p_proof) > 2000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_proof');
  end if;

  if exists (
    select 1 from public.task_submissions
     where user_id = p_user and task_id = p_task
  ) then
    return jsonb_build_object('ok', false, 'code', 'already_submitted');
  end if;

  insert into public.task_submissions (user_id, task_id, status, proof)
  values (p_user, p_task, 'pending', nullif(btrim(p_proof), ''))
  returning * into v_sub;

  return jsonb_build_object('ok', true, 'submission_id', v_sub.id, 'status', v_sub.status);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'already_submitted');
end;
$$;

create or replace function public.tamnha_request_withdraw(
  p_user uuid,
  p_method uuid,
  p_address text,
  p_amount numeric
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user public.users%rowtype;
  v_method public.withdraw_methods%rowtype;
  v_wd public.withdrawals%rowtype;
  v_address text;
  v_new_balance numeric;
begin
  if p_user is null or p_method is null or p_amount is null
     or p_amount = 'NaN'::numeric
     or p_amount <= 0
     or p_amount <> round(p_amount, 2) then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;

  v_address := btrim(coalesce(p_address, ''));
  if length(v_address) < 3 or length(v_address) > 500 then
    return jsonb_build_object('ok', false, 'code', 'invalid_address');
  end if;

  -- Serialize withdrawals for this user; balance check and deduction are atomic.
  select * into v_user from public.users where id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
  end if;
  if v_user.is_banned or v_user.status = 'banned' then
    return jsonb_build_object('ok', false, 'code', 'banned');
  end if;
  if v_user.status = 'restricted' then
    return jsonb_build_object('ok', false, 'code', 'restricted');
  end if;

  select * into v_method
    from public.withdraw_methods
   where id = p_method and active = true;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'method_not_found');
  end if;

  if p_amount < coalesce(v_method.min_syp, 0) then
    return jsonb_build_object('ok', false, 'code', 'below_minimum', 'min_syp', v_method.min_syp);
  end if;

  if v_user.balance_syp < p_amount then
    return jsonb_build_object('ok', false, 'code', 'insufficient_balance');
  end if;

  update public.users
     set balance_syp = balance_syp - p_amount
   where id = p_user
   returning balance_syp into v_new_balance;

  insert into public.withdrawals (user_id, method_id, address, amount_syp, status)
  values (p_user, p_method, v_address, p_amount, 'pending')
  returning * into v_wd;

  insert into public.transactions (user_id, kind, amount_syp, note, ref)
  values (p_user, 'withdraw', -p_amount, 'طلب سحب قيد المراجعة', v_wd.id::text);

  return jsonb_build_object(
    'ok', true,
    'withdrawal', to_jsonb(v_wd),
    'balance_syp', v_new_balance
  );
end;
$$;

create or replace function public.tamnha_confirm_deposit(
  p_ref text,
  p_amount numeric default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_dep public.deposits%rowtype;
  v_user public.users%rowtype;
begin
  if p_ref is null or length(btrim(p_ref)) = 0 then
    return jsonb_build_object('ok', false, 'code', 'deposit_not_found');
  end if;

  -- Lock the deposit row first: concurrent webhook retries cannot double-credit.
  select * into v_dep
    from public.deposits
   where ref = btrim(p_ref)
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'deposit_not_found');
  end if;

  if v_dep.status = 'confirmed' then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  if v_dep.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'deposit_not_pending');
  end if;

  if p_amount is not null and p_amount <> v_dep.amount_syp then
    return jsonb_build_object('ok', false, 'code', 'amount_mismatch');
  end if;

  select * into v_user from public.users where id = v_dep.user_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
  end if;

  update public.deposits
     set status = 'confirmed', confirmed_at = now()
   where id = v_dep.id;

  update public.users
     set balance_syp = balance_syp + v_dep.amount_syp
   where id = v_dep.user_id;

  insert into public.transactions (user_id, kind, amount_syp, note, ref)
  values (v_dep.user_id, 'deposit', v_dep.amount_syp, 'إيداع مؤكد', v_dep.ref);

  return jsonb_build_object('ok', true, 'duplicate', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5) Function execution: service_role only
-- ---------------------------------------------------------------------------
revoke all on function public.tamnha_upsert_user(bigint, text, text, text, text, text, bigint)
  from public, anon, authenticated;
revoke all on function public.tamnha_submit_task(uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.tamnha_request_withdraw(uuid, uuid, text, numeric)
  from public, anon, authenticated;
revoke all on function public.tamnha_confirm_deposit(text, numeric)
  from public, anon, authenticated;

grant execute on function public.tamnha_upsert_user(bigint, text, text, text, text, text, bigint)
  to service_role;
grant execute on function public.tamnha_submit_task(uuid, uuid, text)
  to service_role;
grant execute on function public.tamnha_request_withdraw(uuid, uuid, text, numeric)
  to service_role;
grant execute on function public.tamnha_confirm_deposit(text, numeric)
  to service_role;
