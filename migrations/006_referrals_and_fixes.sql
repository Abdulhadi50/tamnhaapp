-- 006_referrals_and_fixes.sql — tamnhaapp
-- Idempotent migration: referral preference + referrals table + upsert referral contract,
-- transaction kind coverage for admin/diamond flows, and diamond deposit confirmation fix.
-- Requires 005_diamond_deposits.sql.

-- ---------------------------------------------------------------------------
-- 1) Friend-join notification preference on users
-- ---------------------------------------------------------------------------
alter table public.users
  add column if not exists notify_friend_join boolean not null default true;

-- ---------------------------------------------------------------------------
-- 2) Referrals: one recorded referrer per invited user
-- ---------------------------------------------------------------------------
create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.users(id) on delete cascade,
  referred_id uuid not null unique references public.users(id) on delete cascade,
  ref bigint not null check (ref > 0),
  created_at timestamptz not null default now(),
  constraint referrals_no_self check (referrer_id <> referred_id)
);

create index if not exists referrals_referrer_idx
  on public.referrals (referrer_id, created_at desc);

alter table public.referrals enable row level security;
revoke all on table public.referrals from public, anon, authenticated;
grant all on table public.referrals to service_role;

-- ---------------------------------------------------------------------------
-- 3) Transaction kinds used by 004 admin flows and 005 diamond deposits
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
-- 4) Fixed diamond deposit confirmation (transactions.amount_syp is NOT NULL)
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_confirm_diamond_deposit(
  p_ref text,
  p_charge text,
  p_stars integer,
  p_currency text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_dep public.diamond_deposits%rowtype;
  v_user public.users%rowtype;
  v_new_diamonds integer;
begin
  if p_currency is distinct from 'XTR' then
    return jsonb_build_object('ok', false, 'code', 'invalid_currency');
  end if;
  if p_charge is null or length(btrim(p_charge)) = 0 or length(p_charge) > 256 then
    return jsonb_build_object('ok', false, 'code', 'invalid_charge');
  end if;

  -- Lock the deposit row: concurrent webhook retries cannot double-credit.
  select * into v_dep from public.diamond_deposits where ref = p_ref for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'deposit_not_found'); end if;

  if v_dep.status = 'paid' then
    return jsonb_build_object(
      'ok', true, 'duplicate', true, 'diamonds', v_dep.diamonds,
      'balance_diamonds', (select diamonds from public.users where id = v_dep.user_id)
    );
  end if;
  if v_dep.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'deposit_not_pending');
  end if;

  if p_stars is null or p_stars <> v_dep.stars then
    return jsonb_build_object('ok', false, 'code', 'amount_mismatch');
  end if;

  if exists (
    select 1 from public.diamond_deposits
    where telegram_payment_charge_id = p_charge and id <> v_dep.id
  ) then
    return jsonb_build_object('ok', false, 'code', 'charge_conflict');
  end if;

  select * into v_user from public.users where id = v_dep.user_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'user_not_found'); end if;

  update public.diamond_deposits
     set status = 'paid',
         telegram_payment_charge_id = btrim(p_charge),
         paid_at = now()
   where id = v_dep.id;

  update public.users
     set diamonds = diamonds + v_dep.diamonds
   where id = v_dep.user_id
   returning diamonds into v_new_diamonds;

  insert into public.transactions (user_id, kind, amount_syp, amount_diamonds, note, ref)
  values (v_dep.user_id, 'diamond_deposit', 0, v_dep.diamonds, 'إيداع ماسات بالنجوم', v_dep.ref);

  return jsonb_build_object(
    'ok', true, 'duplicate', false, 'diamonds', v_dep.diamonds,
    'balance_diamonds', v_new_diamonds
  );
exception when unique_violation then
  return jsonb_build_object('ok', false, 'code', 'charge_conflict');
end;
$$;

revoke all on function public.tamnha_confirm_diamond_deposit(text, text, integer, text)
  from public, anon, authenticated;
grant execute on function public.tamnha_confirm_diamond_deposit(text, text, integer, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 5) Upsert user + record referral once + return referrer info for notification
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
  v_user public.users%rowtype;
  v_referrer public.users%rowtype;
  v_is_new boolean := false;
  v_recorded boolean := false;
  v_first text := nullif(btrim(p_first), '');
  v_last text := nullif(btrim(p_last), '');
  v_username text := nullif(btrim(p_username), '');
  v_lang text := coalesce(nullif(btrim(p_lang), ''), 'ar');
  v_photo text := nullif(btrim(p_photo), '');
begin
  if p_id is null or p_id <= 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_user');
  end if;

  -- Serialize concurrent first logins for the same Telegram user.
  perform pg_advisory_xact_lock(p_id);

  select * into v_user from public.users where telegram_id = p_id;
  if not found then
    insert into public.users (
      id, telegram_id, first_name, last_name, username, language_code, photo_url, status
    )
    values (
      gen_random_uuid(), p_id, v_first, v_last, v_username, v_lang, v_photo, 'active'
    )
    returning * into v_user;
    v_is_new := true;
  else
    update public.users
       set first_name = v_first,
           last_name = v_last,
           username = v_username,
           language_code = v_lang,
           photo_url = v_photo,
           last_seen_at = now()
     where id = v_user.id
     returning * into v_user;
  end if;

  -- Referral is recorded only on first creation and never for self-referral.
  if v_is_new and p_ref is not null and p_ref > 0 and p_ref <> p_id then
    select * into v_referrer from public.users where telegram_id = p_ref;
    if found then
      insert into public.referrals (referrer_id, referred_id, ref)
      values (v_referrer.id, v_user.id, p_ref)
      on conflict (referred_id) do nothing;
      if found then
        v_recorded := true;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'user', to_jsonb(v_user),
    'referral', jsonb_build_object(
      'recorded', v_recorded,
      'referrer', case
        when v_recorded and v_referrer.id is not null then jsonb_build_object(
          'telegram_id', v_referrer.telegram_id,
          'first_name', v_referrer.first_name,
          'notify_friend_join', v_referrer.notify_friend_join
        )
        else null
      end
    )
  );
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'username_conflict');
end;
$$;

revoke all on function public.tamnha_upsert_user(bigint, text, text, text, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.tamnha_upsert_user(bigint, text, text, text, text, text, bigint)
  to service_role;
