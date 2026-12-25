-- 008_referrals_and_tasks.sql — tamnhaapp
-- Idempotent migration:
--   * short fixed ref_code per user + resolve helper
--   * referral reward columns + reward for both sides (configurable via app_settings 'referral')
--   * tamnha_referral_stats(p_telegram_id)
--   * tasks.image_url + tasks.is_daily; admin task upsert accepts them
--   * daily tasks are auto-approved on submit (no review, no description)
-- Requires 007_ton_topup_and_admin.sql.

-- ---------------------------------------------------------------------------
-- 1) Transaction kinds: add referral
-- ---------------------------------------------------------------------------
alter table public.transactions
  drop constraint if exists transactions_kind_chk;

alter table public.transactions
  add constraint transactions_kind_chk check (
    kind in (
      'task', 'deposit', 'withdraw', 'bonus', 'prize', 'reward', 'refund', 'admin',
      'admin_adjust', 'task_reward', 'withdraw_refund', 'diamond_deposit', 'referral'
    )
  );

-- ---------------------------------------------------------------------------
-- 2) Referral settings (editable from app_settings key 'referral')
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('referral', '{"reward_referrer_syp": 500, "reward_referred_syp": 500}'::jsonb)
on conflict (key) do nothing;

create or replace function public.tamnha_referral_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_val jsonb;
  v_ref numeric := 500;
  v_new numeric := 500;
begin
  select s.value into v_val from public.app_settings s where s.key = 'referral';
  if v_val is not null and jsonb_typeof(v_val) = 'object' then
    if coalesce(v_val->>'reward_referrer_syp', '') ~ '^[0-9]+(\.[0-9]{1,2})?$' then
      v_ref := least((v_val->>'reward_referrer_syp')::numeric, 1000000);
    end if;
    if coalesce(v_val->>'reward_referred_syp', '') ~ '^[0-9]+(\.[0-9]{1,2})?$' then
      v_new := least((v_val->>'reward_referred_syp')::numeric, 1000000);
    end if;
  end if;
  return jsonb_build_object('referrer_syp', v_ref, 'referred_syp', v_new);
end;
$$;

revoke all on function public.tamnha_referral_rewards() from public, anon, authenticated;
grant execute on function public.tamnha_referral_rewards() to service_role;

-- ---------------------------------------------------------------------------
-- 3) users.ref_code: fixed short code per user (T + base36 of telegram_id)
-- ---------------------------------------------------------------------------
alter table public.users add column if not exists ref_code text;

create or replace function public.tamnha_gen_ref_code(p_telegram_id bigint)
returns text
language plpgsql
immutable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_n bigint := abs(coalesce(p_telegram_id, 0));
  v_chars text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  v_s text := '';
  v_r int;
begin
  if v_n = 0 then
    return 'T000000';
  end if;
  while v_n > 0 loop
    v_r := (v_n % 36)::int;
    v_s := substr(v_chars, v_r + 1, 1) || v_s;
    v_n := v_n / 36;
  end loop;
  return 'T' || lpad(v_s, 6, '0');
end;
$$;

revoke all on function public.tamnha_gen_ref_code(bigint) from public, anon, authenticated;

update public.users
   set ref_code = public.tamnha_gen_ref_code(telegram_id)
 where ref_code is null and telegram_id is not null and telegram_id > 0;

update public.users
   set ref_code = 'T' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
 where ref_code is null;

create or replace function public.tamnha_users_ref_code()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.ref_code is null or btrim(new.ref_code) = '' then
    if new.telegram_id is not null and new.telegram_id > 0 then
      new.ref_code := public.tamnha_gen_ref_code(new.telegram_id);
    else
      new.ref_code := 'T' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.tamnha_users_ref_code() from public, anon, authenticated;

drop trigger if exists trg_users_ref_code on public.users;
create trigger trg_users_ref_code
before insert on public.users
for each row execute function public.tamnha_users_ref_code();

create unique index if not exists users_ref_code_uidx
  on public.users (ref_code) where ref_code is not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.users'::regclass and conname = 'users_ref_code_format'
  ) then
    alter table public.users
      add constraint users_ref_code_format
      check (ref_code is null or ref_code ~ '^[A-Z0-9]{4,16}$');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 4) referrals: reward columns
-- ---------------------------------------------------------------------------
alter table public.referrals add column if not exists reward_referrer numeric(14,2) not null default 0;
alter table public.referrals add column if not exists reward_referred numeric(14,2) not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.referrals'::regclass and conname = 'referrals_rewards_nonnegative'
  ) then
    alter table public.referrals
      add constraint referrals_rewards_nonnegative
      check (reward_referrer >= 0 and reward_referred >= 0);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 5) Resolve ref_code -> telegram_id (for startapp/start links)
-- ---------------------------------------------------------------------------
create or replace function public.tamnha_resolve_ref_code(p_code text)
returns bigint
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select u.telegram_id
  from public.users u
  where u.ref_code is not null
    and btrim(coalesce(p_code, '')) <> ''
    and upper(u.ref_code) = upper(btrim(p_code))
  limit 1;
$$;

revoke all on function public.tamnha_resolve_ref_code(text) from public, anon, authenticated;
grant execute on function public.tamnha_resolve_ref_code(text) to service_role;

-- ---------------------------------------------------------------------------
-- 6) Referral stats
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
  v_earn numeric;
  v_rw jsonb;
begin
  v_rw := public.tamnha_referral_rewards();
  if p_telegram_id is null or p_telegram_id <= 0 then
    return jsonb_build_object(
      'code', null, 'invited_count', 0, 'earnings', 0,
      'reward_amount', (v_rw->>'referrer_syp')::numeric,
      'reward_referred', (v_rw->>'referred_syp')::numeric
    );
  end if;

  select * into v_user from public.users u where u.telegram_id = p_telegram_id;
  if not found then
    return jsonb_build_object(
      'code', null, 'invited_count', 0, 'earnings', 0,
      'reward_amount', (v_rw->>'referrer_syp')::numeric,
      'reward_referred', (v_rw->>'referred_syp')::numeric
    );
  end if;

  v_code := v_user.ref_code;
  if v_code is null or btrim(v_code) = '' then
    v_code := public.tamnha_gen_ref_code(p_telegram_id);
    update public.users set ref_code = v_code where id = v_user.id;
  end if;

  select count(*)::int, coalesce(sum(r.reward_referrer), 0)
    into v_count, v_earn
    from public.referrals r
   where r.referrer_id = v_user.id;

  return jsonb_build_object(
    'code', v_code,
    'invited_count', v_count,
    'earnings', v_earn,
    'reward_amount', (v_rw->>'referrer_syp')::numeric,
    'reward_referred', (v_rw->>'referred_syp')::numeric
  );
end;
$$;

revoke all on function public.tamnha_referral_stats(bigint) from public, anon, authenticated;
grant execute on function public.tamnha_referral_stats(bigint) to service_role;

-- ---------------------------------------------------------------------------
-- 7) Upsert user: ref_code + referral reward for both sides once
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
  v_rw_ref numeric := 0;
  v_rw_new numeric := 0;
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

  -- Referral is recorded only on first creation, never for self-referral, never for banned referrers.
  if v_is_new and p_ref is not null and p_ref > 0 and p_ref <> p_id then
    select * into v_referrer from public.users u where u.telegram_id = p_ref;
    if found and not v_referrer.is_banned and v_referrer.status <> 'banned' then
      v_rewards := public.tamnha_referral_rewards();
      v_rw_ref := coalesce((v_rewards->>'referrer_syp')::numeric, 0);
      v_rw_new := coalesce((v_rewards->>'referred_syp')::numeric, 0);

      insert into public.referrals (referrer_id, referred_id, ref, reward_referrer, reward_referred)
      values (v_referrer.id, v_user.id, p_ref, v_rw_ref, v_rw_new)
      on conflict (referred_id) do nothing
      returning id into v_ref_id;

      if v_ref_id is not null then
        v_recorded := true;

        if v_rw_ref > 0 then
          update public.users
             set balance_syp = balance_syp + v_rw_ref
           where id = v_referrer.id;

          insert into public.transactions (user_id, kind, amount_syp, note, ref)
          values (v_referrer.id, 'referral', v_rw_ref, 'مكافأة إحالة صديق', v_ref_id::text);
        end if;

        if v_rw_new > 0 then
          update public.users
             set balance_syp = balance_syp + v_rw_new
           where id = v_user.id
           returning * into v_user;

          insert into public.transactions (user_id, kind, amount_syp, note, ref)
          values (v_user.id, 'referral', v_rw_new, 'مكافأة انضمام عبر رابط صديق', v_ref_id::text);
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
      'reward_referred', case when v_recorded then v_rw_new else 0 end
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
-- 8) tasks: image_url + is_daily
-- ---------------------------------------------------------------------------
alter table public.tasks add column if not exists image_url text;
alter table public.tasks add column if not exists is_daily boolean not null default false;

-- Existing daily-kind tasks follow the daily rule (no description, auto-approved).
update public.tasks set is_daily = true where kind = 'daily' and is_daily = false;
update public.tasks set description = null where is_daily = true and description is not null;

-- Admin task list includes the new fields.
create or replace function public.tamnha_admin_list_tasks()
returns jsonb
language sql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select jsonb_build_object('ok', true, 'items', coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb))
  from (
    select jsonb_build_object(
      'id', t.id,
      'title', t.title,
      'description', t.description,
      'kind', t.kind,
      'url', t.url,
      'image_url', t.image_url,
      'is_daily', t.is_daily,
      'reward_syp', t.reward_syp,
      'reward_diamonds', t.reward_diamonds,
      'active', t.active,
      'created_at', t.created_at,
      'pending_count', (select count(*) from public.task_submissions s where s.task_id = t.id and s.status = 'pending'),
      'submissions_count', (select count(*) from public.task_submissions s where s.task_id = t.id)
    ) as x
    from public.tasks t
  ) s;
$$;

revoke all on function public.tamnha_admin_list_tasks() from public, anon, authenticated;
grant execute on function public.tamnha_admin_list_tasks() to service_role;

-- Admin task upsert: new params p_image_url and p_is_daily.
drop function if exists public.tamnha_admin_task_upsert(uuid, text, text, text, text, numeric, int, boolean);

create or replace function public.tamnha_admin_task_upsert(
  p_id uuid default null,
  p_title text default null,
  p_description text default null,
  p_kind text default 'visit',
  p_url text default null,
  p_reward_syp numeric default 0,
  p_reward_diamonds int default 0,
  p_active boolean default true,
  p_image_url text default null,
  p_is_daily boolean default false
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_title text := trim(coalesce(p_title, ''));
  v_desc text := nullif(trim(coalesce(p_description, '')), '');
  v_kind text := lower(trim(coalesce(nullif(p_kind, ''), 'visit')));
  v_url text := nullif(trim(coalesce(p_url, '')), '');
  v_image text := nullif(trim(coalesce(p_image_url, '')), '');
  v_is_daily boolean := coalesce(p_is_daily, false);
  v_syp numeric := coalesce(p_reward_syp, 0);
  v_gems int := coalesce(p_reward_diamonds, 0);
  v_task public.tasks%rowtype;
begin
  if char_length(v_title) < 1 or char_length(v_title) > 200 then
    return jsonb_build_object('ok', false, 'code', 'invalid_title');
  end if;
  if v_kind !~ '^[a-z_]{1,30}$' then v_kind := 'visit'; end if;
  if v_syp < 0 or v_syp > 100000000 then return jsonb_build_object('ok', false, 'code', 'invalid_reward'); end if;
  if v_gems < 0 or v_gems > 1000000 then return jsonb_build_object('ok', false, 'code', 'invalid_reward'); end if;
  if v_url is not null and char_length(v_url) > 1000 then return jsonb_build_object('ok', false, 'code', 'invalid_url'); end if;
  if v_url is not null and v_url !~* '^https?://' then return jsonb_build_object('ok', false, 'code', 'invalid_url'); end if;
  if v_image is not null and (char_length(v_image) > 1000 or v_image !~* '^https?://') then
    return jsonb_build_object('ok', false, 'code', 'invalid_url');
  end if;

  -- Daily tasks have no description and no review.
  if v_is_daily then
    v_desc := null;
    if v_kind = 'visit' then v_kind := 'daily'; end if;
  end if;

  if p_id is null then
    insert into public.tasks (title, description, kind, url, image_url, is_daily, reward_syp, reward_diamonds, active)
    values (v_title, v_desc, v_kind, v_url, v_image, v_is_daily, v_syp, v_gems, coalesce(p_active, true))
    returning * into v_task;
  else
    update public.tasks
       set title = v_title,
           description = v_desc,
           kind = v_kind,
           url = v_url,
           image_url = v_image,
           is_daily = v_is_daily,
           reward_syp = v_syp,
           reward_diamonds = v_gems,
           active = coalesce(p_active, active)
     where id = p_id
     returning * into v_task;
    if not found then return jsonb_build_object('ok', false, 'code', 'task_not_found'); end if;
  end if;

  return jsonb_build_object('ok', true, 'task', to_jsonb(v_task));
end;
$$;

revoke all on function public.tamnha_admin_task_upsert(uuid, text, text, text, text, numeric, int, boolean, text, boolean)
  from public, anon, authenticated;
grant execute on function public.tamnha_admin_task_upsert(uuid, text, text, text, text, numeric, int, boolean, text, boolean)
  to service_role;

-- ---------------------------------------------------------------------------
-- 9) Submit task: daily tasks are auto-approved and rewarded immediately
-- ---------------------------------------------------------------------------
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
  v_syp numeric := 0;
  v_gems int := 0;
  v_bal_syp numeric;
  v_bal_gems int;
begin
  if p_user is null or p_task is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;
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

  if v_task.is_daily then
    insert into public.task_submissions (user_id, task_id, status, proof, reviewed_at)
    values (p_user, p_task, 'approved', null, now())
    returning * into v_sub;

    v_syp := coalesce(v_task.reward_syp, 0);
    v_gems := coalesce(v_task.reward_diamonds, 0);

    if v_syp > 0 or v_gems > 0 then
      update public.users
         set balance_syp = balance_syp + v_syp,
             diamonds = diamonds + v_gems
       where id = p_user
       returning balance_syp, diamonds into v_bal_syp, v_bal_gems;

      insert into public.transactions (user_id, kind, amount_syp, amount_diamonds, note, ref)
      values (p_user, 'task_reward', v_syp, v_gems, left('مكافأة مهمة يومية: ' || v_task.title, 200), v_sub.id::text);
    else
      select balance_syp, diamonds into v_bal_syp, v_bal_gems from public.users where id = p_user;
    end if;

    return jsonb_build_object(
      'ok', true,
      'submission_id', v_sub.id,
      'status', 'approved',
      'auto_approved', true,
      'reward_syp', v_syp,
      'reward_diamonds', v_gems,
      'balance_syp', v_bal_syp,
      'balance_diamonds', v_bal_gems
    );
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

revoke all on function public.tamnha_submit_task(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.tamnha_submit_task(uuid, uuid, text) to service_role;
