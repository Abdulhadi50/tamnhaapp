-- 010_referral_diamonds_and_transfer_fix.sql — tamnhaapp
-- Idempotent migration:
--   * referral rewards become diamonds: referrer 20, referred 10 (app_settings key 'referral')
--   * referrals: reward_referrer_diamonds / reward_referred_diamonds columns
--   * tamnha_upsert_user grants diamonds to both sides once
--   * tamnha_referral_stats returns diamond rewards
--   * tamnha_transfer accepts username or telegram_id, returns user_not_found + to object
-- Requires 009_vouchers_and_transfers.sql.

-- ---------------------------------------------------------------------------
-- 1) Settings: diamond rewards
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('referral', '{"reward_referrer_diamonds": 20, "reward_referred_diamonds": 10}'::jsonb)
on conflict (key) do update set value = excluded.value;

create or replace function public.tamnha_referral_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_val jsonb;
  v_ref int := 20;
  v_new int := 10;
begin
  select s.value into v_val from public.app_settings s where s.key = 'referral';
  if v_val is not null and jsonb_typeof(v_val) = 'object' then
    if coalesce(v_val->>'reward_referrer_diamonds', '') ~ '^[0-9]+$' then
      v_ref := least((v_val->>'reward_referrer_diamonds')::int, 1000000);
    elsif coalesce(v_val->>'reward_referrer', '') ~ '^[0-9]+$' then
      v_ref := least((v_val->>'reward_referrer')::int, 1000000);
    end if;
    if coalesce(v_val->>'reward_referred_diamonds', '') ~ '^[0-9]+$' then
      v_new := least((v_val->>'reward_referred_diamonds')::int, 1000000);
    elsif coalesce(v_val->>'reward_referred', '') ~ '^[0-9]+$' then
      v_new := least((v_val->>'reward_referred')::int, 1000000);
    end if;
  end if;
  return jsonb_build_object(
    'referrer_diamonds', v_ref,
    'referred_diamonds', v_new,
    'referrer_syp', 0,
    'referred_syp', 0
  );
end;
$$;

revoke all on function public.tamnha_referral_rewards() from public, anon, authenticated;
grant execute on function public.tamnha_referral_rewards() to service_role;

-- ---------------------------------------------------------------------------
-- 2) referrals: diamond reward columns
-- ---------------------------------------------------------------------------
alter table public.referrals add column if not exists reward_referrer_diamonds int not null default 0;
alter table public.referrals add column if not exists reward_referred_diamonds int not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.referrals'::regclass and conname = 'referrals_diamond_rewards_nonnegative'
  ) then
    alter table public.referrals
      add constraint referrals_diamond_rewards_nonnegative
      check (reward_referrer_diamonds >= 0 and reward_referred_diamonds >= 0);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 3) Referral stats (diamonds)
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_referral_stats(p_telegram_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user public.users%rowtype;
  v_code text;
  v_count int;
  v_earn bigint;
  v_rw jsonb;
begin
  v_rw := public.tamnha_referral_rewards();
  if p_telegram_id is null or p_telegram_id <= 0 then
    return jsonb_build_object(
      'code', null, 'invited_count', 0, 'earnings', 0,
      'reward_amount', (v_rw->>'referrer_diamonds')::int,
      'reward_referrer_diamonds', (v_rw->>'referrer_diamonds')::int,
      'reward_referred_diamonds', (v_rw->>'referred_diamonds')::int
    );
  end if;

  select * into v_user from public.users u where u.telegram_id = p_telegram_id;
  if not found then
    return jsonb_build_object(
      'code', null, 'invited_count', 0, 'earnings', 0,
      'reward_amount', (v_rw->>'referrer_diamonds')::int,
      'reward_referrer_diamonds', (v_rw->>'referrer_diamonds')::int,
      'reward_referred_diamonds', (v_rw->>'referred_diamonds')::int
    );
  end if;

  v_code := v_user.ref_code;
  if v_code is null or btrim(v_code) = '' then
    v_code := public.tamnha_gen_ref_code(p_telegram_id);
    update public.users set ref_code = v_code where id = v_user.id;
  end if;

  select count(*)::int, coalesce(sum(r.reward_referrer_diamonds), 0)::bigint
    into v_count, v_earn
    from public.referrals r
   where r.referrer_id = v_user.id;

  return jsonb_build_object(
    'code', v_code,
    'invited_count', v_count,
    'earnings', v_earn,
    'reward_amount', (v_rw->>'referrer_diamonds')::int,
    'reward_referrer_diamonds', (v_rw->>'referrer_diamonds')::int,
    'reward_referred_diamonds', (v_rw->>'referred_diamonds')::int
  );
end;
$$;

revoke all on function public.tamnha_referral_stats(bigint) from public, anon, authenticated;
grant execute on function public.tamnha_referral_stats(bigint) to service_role;

-- ---------------------------------------------------------------------------
-- 4) Upsert user: diamond referral rewards for both sides once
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
  v_rewards jsonb;
  v_is_new boolean := false;
  v_recorded boolean := false;
  v_ref_id uuid;
  v_rw_ref int := 0;
  v_rw_new int := 0;
  v_first text := nullif(btrim(p_first), '');
  v_last text := nullif(btrim(p_last), '');
  v_username text := nullif(btrim(p_username), '');
  v_lang text := coalesce(nullif(btrim(p_lang), ''), 'ar');
  v_photo text := nullif(btrim(p_photo), '');
begin
  if p_id is null or p_id <= 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_user');
  end if;

  perform pg_advisory_xact_lock(p_id);

  select * into v_user from public.users u where u.telegram_id = p_id;
  if not found then
    insert into public.users (
      id, telegram_id, first_name, last_name, username, language_code, photo_url, status, ref_code
    )
    values (
      gen_random_uuid(), p_id, v_first, v_last, v_username, v_lang, v_photo, 'active',
      public.tamnha_gen_ref_code(p_id)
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
           ref_code = coalesce(nullif(ref_code, ''), public.tamnha_gen_ref_code(p_id)),
           last_seen_at = now()
     where id = v_user.id
     returning * into v_user;
  end if;

  if v_is_new and p_ref is not null and p_ref > 0 and p_ref <> p_id then
    select * into v_referrer from public.users u where u.telegram_id = p_ref;
    if found and not v_referrer.is_banned and v_referrer.status <> 'banned' then
      v_rewards := public.tamnha_referral_rewards();
      v_rw_ref := coalesce((v_rewards->>'referrer_diamonds')::int, 0);
      v_rw_new := coalesce((v_rewards->>'referred_diamonds')::int, 0);

      insert into public.referrals (
        referrer_id, referred_id, ref, reward_referrer, reward_referred,
        reward_referrer_diamonds, reward_referred_diamonds
      )
      values (v_referrer.id, v_user.id, p_ref, 0, 0, v_rw_ref, v_rw_new)
      on conflict (referred_id) do nothing
      returning id into v_ref_id;

      if v_ref_id is not null then
        v_recorded := true;

        if v_rw_ref > 0 then
          update public.users
             set diamonds = diamonds + v_rw_ref
           where id = v_referrer.id;

          insert into public.transactions (user_id, kind, amount_syp, amount_diamonds, note, ref)
          values (v_referrer.id, 'referral', 0, v_rw_ref, 'مكافأة إحالة صديق', v_ref_id::text);
        end if;

        if v_rw_new > 0 then
          update public.users
             set diamonds = diamonds + v_rw_new
           where id = v_user.id
           returning * into v_user;

          insert into public.transactions (user_id, kind, amount_syp, amount_diamonds, note, ref)
          values (v_user.id, 'referral', 0, v_rw_new, 'مكافأة انضمام عبر رابط صديق', v_ref_id::text);
        end if;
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
      end,
      'reward_referrer', case when v_recorded then v_rw_ref else 0 end,
      'reward_referred', case when v_recorded then v_rw_new else 0 end,
      'reward_referrer_diamonds', case when v_recorded then v_rw_ref else 0 end,
      'reward_referred_diamonds', case when v_recorded then v_rw_new else 0 end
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

-- ---------------------------------------------------------------------------
-- 5) Transfer: accept username or telegram_id; user_not_found; to object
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
  if p_from is null then
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
  end if;
  if p_amount is null or p_amount = 'NaN'::numeric or p_amount <= 0 or p_amount <> v_amount or v_amount > 100000000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;
  if v_to_key = '' then
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
  end if;
  if v_to_key like '@%' then
    v_to_key := substr(v_to_key, 2);
  end if;

  select * into v_to
  from public.users u
  where (u.username is not null and lower(u.username) = v_to_key)
     or (v_to_key ~ '^[0-9]{1,18}$' and u.telegram_id = v_to_key::bigint)
  order by case when lower(coalesce(u.username, '')) = v_to_key then 0 else 1 end
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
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
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
  end if;
  if v_from.is_banned or v_from.status = 'banned' then
    return jsonb_build_object('ok', false, 'code', 'banned');
  end if;
  if v_from.status = 'restricted' then
    return jsonb_build_object('ok', false, 'code', 'restricted');
  end if;
  if v_to.is_banned or v_to.status = 'banned' then
    return jsonb_build_object('ok', false, 'code', 'user_not_found');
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
    'to_photo_url', v_to.photo_url,
    'to', jsonb_build_object(
      'telegram_id', v_to.telegram_id,
      'name', v_name,
      'username', v_to.username,
      'photo_url', v_to.photo_url
    ),
    'amount_syp', v_amount,
    'balance', v_balance,
    'ref', v_transfer.ref
  );
end;
$$;

revoke all on function public.tamnha_transfer(uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.tamnha_transfer(uuid, text, numeric) to service_role;
