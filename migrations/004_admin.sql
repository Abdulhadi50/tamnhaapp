-- 004_admin.sql — tamnhaapp
-- دوال الإدارة الذرية (تُستدعى من الـ Worker بمفتاح service_role فقط، بعد فحص ADMIN_IDS).
-- لا تعدّل أي دالة موجودة في 001/002/003؛ كل شيء هنا إضافي.

-- 0) أعمدة ملاحظات المراجعة (اختيارية، لا تكسر شيئًا)
alter table public.task_submissions add column if not exists review_note text;
alter table public.withdrawals      add column if not exists note text;
alter table public.deposits         add column if not exists note text;

-- 1) إحصائيات عامة
create or replace function public.tamnha_admin_stats()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'users',                 (select count(*) from public.users),
    'users_banned',          (select count(*) from public.users where is_banned or status = 'banned'),
    'users_active',          (select count(*) from public.users where not is_banned and status = 'active'),
    'balance_total_syp',     coalesce((select sum(balance_syp) from public.users), 0),
    'diamonds_total',        coalesce((select sum(diamonds) from public.users), 0),
    'tasks',                 (select count(*) from public.tasks),
    'tasks_active',          (select count(*) from public.tasks where active),
    'submissions',           (select count(*) from public.task_submissions),
    'submissions_pending',   (select count(*) from public.task_submissions where status = 'pending'),
    'withdrawals',           (select count(*) from public.withdrawals),
    'withdrawals_pending',   (select count(*) from public.withdrawals where status = 'pending'),
    'withdrawals_pending_syp', coalesce((select sum(amount_syp) from public.withdrawals where status = 'pending'), 0),
    'deposits',              (select count(*) from public.deposits),
    'deposits_pending',      (select count(*) from public.deposits where status = 'pending'),
    'deposits_pending_syp',  coalesce((select sum(amount_syp) from public.deposits where status = 'pending'), 0)
  );
$$;

-- 2) قائمة المستخدمين + بحث
create or replace function public.tamnha_admin_list_users(
  p_query text default null,
  p_limit int default 30,
  p_offset int default 0
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_q text := trim(coalesce(p_query, ''));
  v_like text := '%' || v_q || '%';
  v_limit int := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_items jsonb;
  v_total bigint;
begin
  select count(*) into v_total
  from public.users u
  where v_q = ''
     or coalesce(u.username, '') ilike v_like
     or coalesce(u.first_name, '') ilike v_like
     or coalesce(u.last_name, '') ilike v_like
     or coalesce(u.phone, '') ilike v_like
     or coalesce(u.telegram_id::text, '') like v_like;

  select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb) into v_items
  from (
    select jsonb_build_object(
      'id', u.id,
      'telegram_id', u.telegram_id,
      'username', u.username,
      'first_name', u.first_name,
      'last_name', u.last_name,
      'photo_url', u.photo_url,
      'phone', u.phone,
      'balance_syp', u.balance_syp,
      'diamonds', u.diamonds,
      'is_banned', u.is_banned,
      'status', u.status,
      'status_reason', u.status_reason,
      'created_at', u.created_at,
      'last_seen_at', u.last_seen_at
    ) as x
    from public.users u
    where v_q = ''
       or coalesce(u.username, '') ilike v_like
       or coalesce(u.first_name, '') ilike v_like
       or coalesce(u.last_name, '') ilike v_like
       or coalesce(u.phone, '') ilike v_like
       or coalesce(u.telegram_id::text, '') like v_like
    order by u.created_at desc
    limit v_limit offset v_offset
  ) s;

  return jsonb_build_object('ok', true, 'items', v_items, 'total', v_total, 'limit', v_limit, 'offset', v_offset);
end;
$$;

-- 3) حظر / رفع حظر
create or replace function public.tamnha_admin_set_ban(
  p_user uuid,
  p_banned boolean,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if p_banned is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;

  select * into v_user from public.users where id = p_user for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'user_not_found'); end if;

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
end;
$$;

-- 4) تعديل رصيد يدوي مع حركة transaction
create or replace function public.tamnha_admin_adjust_balance(
  p_user uuid,
  p_delta numeric,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_note text := coalesce(nullif(trim(coalesce(p_note, '')), ''), 'تعديل رصيد من الإدارة');
  v_new numeric;
  v_tx public.transactions%rowtype;
begin
  if p_delta is null or p_delta = 0 or p_delta <> p_delta or abs(p_delta) > 1000000000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;

  select * into v_user from public.users where id = p_user for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'user_not_found'); end if;

  v_new := v_user.balance_syp + p_delta;
  if v_new < 0 then
    return jsonb_build_object('ok', false, 'code', 'insufficient_balance', 'balance_syp', v_user.balance_syp);
  end if;

  update public.users set balance_syp = v_new where id = p_user;

  insert into public.transactions (user_id, kind, amount_syp, note, ref)
  values (p_user, 'admin_adjust', p_delta, left(v_note, 200), 'ADMIN-' || left(replace(gen_random_uuid()::text, '-', ''), 12))
  returning * into v_tx;

  return jsonb_build_object(
    'ok', true,
    'balance_syp', v_new,
    'transaction', jsonb_build_object(
      'id', v_tx.id, 'kind', v_tx.kind, 'amount_syp', v_tx.amount_syp,
      'note', v_tx.note, 'ref', v_tx.ref, 'created_at', v_tx.created_at
    )
  );
end;
$$;

-- 5) المهام: قائمة كل المهام (نشطة ومعطلة)
create or replace function public.tamnha_admin_list_tasks()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object('ok', true, 'items', coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb))
  from (
    select jsonb_build_object(
      'id', t.id,
      'title', t.title,
      'description', t.description,
      'kind', t.kind,
      'url', t.url,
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

-- 6) إضافة / تعديل مهمة
create or replace function public.tamnha_admin_task_upsert(
  p_id uuid default null,
  p_title text default null,
  p_description text default null,
  p_kind text default 'visit',
  p_url text default null,
  p_reward_syp numeric default 0,
  p_reward_diamonds int default 0,
  p_active boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := trim(coalesce(p_title, ''));
  v_desc text := nullif(trim(coalesce(p_description, '')), '');
  v_kind text := lower(trim(coalesce(nullif(p_kind, ''), 'visit')));
  v_url text := nullif(trim(coalesce(p_url, '')), '');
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

  if p_id is null then
    insert into public.tasks (title, description, kind, url, reward_syp, reward_diamonds, active)
    values (v_title, v_desc, v_kind, v_url, v_syp, v_gems, coalesce(p_active, true))
    returning * into v_task;
  else
    update public.tasks
       set title = v_title,
           description = v_desc,
           kind = v_kind,
           url = v_url,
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

-- 7) تفعيل / إيقاف مهمة
create or replace function public.tamnha_admin_task_toggle(
  p_id uuid,
  p_active boolean
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.tasks%rowtype;
begin
  if p_active is null then return jsonb_build_object('ok', false, 'code', 'invalid_request'); end if;
  update public.tasks set active = p_active where id = p_id returning * into v_task;
  if not found then return jsonb_build_object('ok', false, 'code', 'task_not_found'); end if;
  return jsonb_build_object('ok', true, 'task', to_jsonb(v_task));
end;
$$;

-- 8) مراجعة تقديمات المهام (قائمة)
create or replace function public.tamnha_admin_list_submissions(
  p_status text default null,
  p_limit int default 30,
  p_offset int default 0
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text := nullif(trim(coalesce(p_status, '')), '');
  v_limit int := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_items jsonb;
  v_total bigint;
begin
  select count(*) into v_total
  from public.task_submissions s
  where v_status is null or s.status = v_status;

  select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb) into v_items
  from (
    select jsonb_build_object(
      'id', s.id,
      'user_id', s.user_id,
      'username', u.username,
      'first_name', u.first_name,
      'last_name', u.last_name,
      'telegram_id', u.telegram_id,
      'photo_url', u.photo_url,
      'task_id', s.task_id,
      'task_title', t.title,
      'task_kind', t.kind,
      'reward_syp', coalesce(t.reward_syp, 0),
      'reward_diamonds', coalesce(t.reward_diamonds, 0),
      'status', s.status,
      'proof', s.proof,
      'review_note', s.review_note,
      'created_at', s.created_at,
      'reviewed_at', s.reviewed_at
    ) as x
    from public.task_submissions s
    left join public.users u on u.id = s.user_id
    left join public.tasks t on t.id = s.task_id
    where v_status is null or s.status = v_status
    order by s.created_at desc
    limit v_limit offset v_offset
  ) q;

  return jsonb_build_object('ok', true, 'items', v_items, 'total', v_total, 'limit', v_limit, 'offset', v_offset);
end;
$$;

-- 9) موافقة / رفض تقديم مهمة + منح المكافأة ذرّياً
create or replace function public.tamnha_admin_review_submission(
  p_submission uuid,
  p_approve boolean,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub public.task_submissions%rowtype;
  v_task public.tasks%rowtype;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_syp numeric := 0;
  v_gems int := 0;
  v_balance numeric;
begin
  if p_approve is null then return jsonb_build_object('ok', false, 'code', 'invalid_request'); end if;

  select * into v_sub from public.task_submissions where id = p_submission for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'submission_not_found'); end if;
  if v_sub.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'already_reviewed', 'status', v_sub.status);
  end if;

  if not p_approve then
    update public.task_submissions
       set status = 'rejected', reviewed_at = now(), review_note = v_note
     where id = p_submission;
    return jsonb_build_object('ok', true, 'status', 'rejected');
  end if;

  select * into v_task from public.tasks where id = v_sub.task_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'task_not_found'); end if;

  v_syp := coalesce(v_task.reward_syp, 0);
  v_gems := coalesce(v_task.reward_diamonds, 0);

  update public.task_submissions
     set status = 'approved', reviewed_at = now(), review_note = v_note
   where id = p_submission;

  if v_syp > 0 or v_gems > 0 then
    update public.users
       set balance_syp = balance_syp + v_syp,
           diamonds = diamonds + v_gems
     where id = v_sub.user_id
     returning balance_syp into v_balance;

    insert into public.transactions (user_id, kind, amount_syp, amount_diamonds, note, ref)
    values (v_sub.user_id, 'task_reward', v_syp, v_gems, left('مكافأة مهمة: ' || v_task.title, 200), v_sub.id::text);
  else
    select balance_syp into v_balance from public.users where id = v_sub.user_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'status', 'approved',
    'reward_syp', v_syp,
    'reward_diamonds', v_gems,
    'balance_syp', v_balance
  );
end;
$$;

-- 10) طلبات السحب: قائمة
create or replace function public.tamnha_admin_list_withdrawals(
  p_status text default null,
  p_limit int default 30,
  p_offset int default 0
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text := nullif(trim(coalesce(p_status, '')), '');
  v_limit int := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_items jsonb;
  v_total bigint;
begin
  select count(*) into v_total from public.withdrawals w where v_status is null or w.status = v_status;

  select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb) into v_items
  from (
    select jsonb_build_object(
      'id', w.id,
      'user_id', w.user_id,
      'username', u.username,
      'first_name', u.first_name,
      'last_name', u.last_name,
      'telegram_id', u.telegram_id,
      'method_id', w.method_id,
      'method_name', m.name,
      'address', w.address,
      'amount_syp', w.amount_syp,
      'status', w.status,
      'note', w.note,
      'created_at', w.created_at,
      'processed_at', w.processed_at
    ) as x
    from public.withdrawals w
    left join public.users u on u.id = w.user_id
    left join public.withdraw_methods m on m.id = w.method_id
    where v_status is null or w.status = v_status
    order by w.created_at desc
    limit v_limit offset v_offset
  ) q;

  return jsonb_build_object('ok', true, 'items', v_items, 'total', v_total, 'limit', v_limit, 'offset', v_offset);
end;
$$;

-- 11) طلب سحب: تعليم كمدفوع أو رفض مع إرجاع الرصيد
create or replace function public.tamnha_admin_withdraw_action(
  p_withdrawal uuid,
  p_action text,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wd public.withdrawals%rowtype;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_action text := lower(trim(coalesce(p_action, '')));
  v_balance numeric;
begin
  if v_action not in ('paid', 'reject') then
    return jsonb_build_object('ok', false, 'code', 'invalid_action');
  end if;

  select * into v_wd from public.withdrawals where id = p_withdrawal for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'withdrawal_not_found'); end if;
  if v_wd.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'already_processed', 'status', v_wd.status);
  end if;

  if v_action = 'paid' then
    update public.withdrawals
       set status = 'paid', processed_at = now(), note = v_note
     where id = p_withdrawal;
    return jsonb_build_object('ok', true, 'status', 'paid');
  end if;

  -- رفض: إرجاع المبلغ المحجوز للمستخدم + حركة
  update public.withdrawals
     set status = 'rejected', processed_at = now(), note = v_note
   where id = p_withdrawal;

  update public.users
     set balance_syp = balance_syp + v_wd.amount_syp
   where id = v_wd.user_id
   returning balance_syp into v_balance;

  insert into public.transactions (user_id, kind, amount_syp, note, ref)
  values (v_wd.user_id, 'withdraw_refund', v_wd.amount_syp, left('إرجاع طلب سحب مرفوض' || coalesce(' — ' || v_note, ''), 200), v_wd.id::text);

  return jsonb_build_object('ok', true, 'status', 'rejected', 'refunded_syp', v_wd.amount_syp, 'balance_syp', v_balance);
end;
$$;

-- 12) الإيداعات: قائمة
create or replace function public.tamnha_admin_list_deposits(
  p_status text default null,
  p_limit int default 30,
  p_offset int default 0
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text := nullif(trim(coalesce(p_status, '')), '');
  v_limit int := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_items jsonb;
  v_total bigint;
begin
  select count(*) into v_total from public.deposits d where v_status is null or d.status = v_status;

  select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb) into v_items
  from (
    select jsonb_build_object(
      'id', d.id,
      'user_id', d.user_id,
      'username', u.username,
      'first_name', u.first_name,
      'last_name', u.last_name,
      'telegram_id', u.telegram_id,
      'amount_syp', d.amount_syp,
      'method', d.method,
      'ref', d.ref,
      'status', d.status,
      'note', d.note,
      'created_at', d.created_at,
      'confirmed_at', d.confirmed_at
    ) as x
    from public.deposits d
    left join public.users u on u.id = d.user_id
    where v_status is null or d.status = v_status
    order by d.created_at desc
    limit v_limit offset v_offset
  ) q;

  return jsonb_build_object('ok', true, 'items', v_items, 'total', v_total, 'limit', v_limit, 'offset', v_offset);
end;
$$;

-- 13) إيداع: تأكيد (يضيف الرصيد) أو رفض
create or replace function public.tamnha_admin_deposit_action(
  p_deposit uuid,
  p_action text,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep public.deposits%rowtype;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_action text := lower(trim(coalesce(p_action, '')));
  v_balance numeric;
begin
  if v_action not in ('confirm', 'reject') then
    return jsonb_build_object('ok', false, 'code', 'invalid_action');
  end if;

  select * into v_dep from public.deposits where id = p_deposit for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'deposit_not_found'); end if;
  if v_dep.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'already_processed', 'status', v_dep.status);
  end if;

  if v_action = 'reject' then
    update public.deposits set status = 'rejected', note = v_note where id = p_deposit;
    return jsonb_build_object('ok', true, 'status', 'rejected');
  end if;

  update public.deposits
     set status = 'confirmed', confirmed_at = now(), note = v_note
   where id = p_deposit;

  update public.users
     set balance_syp = balance_syp + v_dep.amount_syp
   where id = v_dep.user_id
   returning balance_syp into v_balance;

  insert into public.transactions (user_id, kind, amount_syp, note, ref)
  values (v_dep.user_id, 'deposit', v_dep.amount_syp, left(coalesce('إيداع مؤكد' || coalesce(' — ' || v_note, ''), 'إيداع مؤكد'), 200), v_dep.ref);

  return jsonb_build_object('ok', true, 'status', 'confirmed', 'credited_syp', v_dep.amount_syp, 'balance_syp', v_balance);
end;
$$;

-- 14) الإعدادات: قائمة / حفظ / حذف
create or replace function public.tamnha_admin_list_settings()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'ok', true,
    'items', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'value', value) order by key) from public.app_settings), '[]'::jsonb)
  );
$$;

create or replace function public.tamnha_admin_set_setting(
  p_key text,
  p_value jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := trim(coalesce(p_key, ''));
  v_row public.app_settings%rowtype;
begin
  if v_key !~ '^[a-z0-9_.-]{1,60}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_key');
  end if;
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return jsonb_build_object('ok', false, 'code', 'invalid_value');
  end if;

  insert into public.app_settings (key, value) values (v_key, p_value)
  on conflict (key) do update set value = excluded.value
  returning * into v_row;

  return jsonb_build_object('ok', true, 'setting', jsonb_build_object('key', v_row.key, 'value', v_row.value));
end;
$$;

create or replace function public.tamnha_admin_delete_setting(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted int;
begin
  delete from public.app_settings where key = trim(coalesce(p_key, ''));
  get diagnostics v_deleted = row_count;
  return jsonb_build_object('ok', true, 'deleted', v_deleted > 0);
end;
$$;

-- 15) طرق السحب: قائمة / حفظ / حذف (أو تعطيل إن كانت مستخدمة)
create or replace function public.tamnha_admin_list_methods()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'ok', true,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.name, 'icon', m.icon, 'active', m.active, 'min_syp', m.min_syp
      ) order by m.active desc, m.name)
      from public.withdraw_methods m
    ), '[]'::jsonb)
  );
$$;

create or replace function public.tamnha_admin_method_upsert(
  p_id uuid default null,
  p_name text default null,
  p_icon text default null,
  p_min_syp numeric default 0,
  p_active boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := trim(coalesce(p_name, ''));
  v_icon text := nullif(trim(coalesce(p_icon, '')), '');
  v_min numeric := coalesce(p_min_syp, 0);
  v_method public.withdraw_methods%rowtype;
begin
  if char_length(v_name) < 1 or char_length(v_name) > 100 then
    return jsonb_build_object('ok', false, 'code', 'invalid_name');
  end if;
  if v_min < 0 or v_min > 100000000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_min');
  end if;

  if p_id is null then
    insert into public.withdraw_methods (name, icon, min_syp, active)
    values (v_name, v_icon, v_min, coalesce(p_active, true))
    returning * into v_method;
  else
    update public.withdraw_methods
       set name = v_name, icon = v_icon, min_syp = v_min, active = coalesce(p_active, active)
     where id = p_id
     returning * into v_method;
    if not found then return jsonb_build_object('ok', false, 'code', 'method_not_found'); end if;
  end if;

  return jsonb_build_object('ok', true, 'method', to_jsonb(v_method));
end;
$$;

create or replace function public.tamnha_admin_method_delete(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_method public.withdraw_methods%rowtype;
begin
  select * into v_method from public.withdraw_methods where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'method_not_found'); end if;

  if exists (select 1 from public.withdrawals where method_id = p_id) then
    update public.withdraw_methods set active = false where id = p_id;
    return jsonb_build_object('ok', true, 'deleted', false, 'deactivated', true);
  end if;

  delete from public.withdraw_methods where id = p_id;
  return jsonb_build_object('ok', true, 'deleted', true, 'deactivated', false);
end;
$$;

-- 16) الصلاحيات: service_role فقط
revoke all on function public.tamnha_admin_stats() from public, anon, authenticated;
revoke all on function public.tamnha_admin_list_users(text, int, int) from public, anon, authenticated;
revoke all on function public.tamnha_admin_set_ban(uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.tamnha_admin_adjust_balance(uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.tamnha_admin_list_tasks() from public, anon, authenticated;
revoke all on function public.tamnha_admin_task_upsert(uuid, text, text, text, text, numeric, int, boolean) from public, anon, authenticated;
revoke all on function public.tamnha_admin_task_toggle(uuid, boolean) from public, anon, authenticated;
revoke all on function public.tamnha_admin_list_submissions(text, int, int) from public, anon, authenticated;
revoke all on function public.tamnha_admin_review_submission(uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.tamnha_admin_list_withdrawals(text, int, int) from public, anon, authenticated;
revoke all on function public.tamnha_admin_withdraw_action(uuid, text, text) from public, anon, authenticated;
revoke all on function public.tamnha_admin_list_deposits(text, int, int) from public, anon, authenticated;
revoke all on function public.tamnha_admin_deposit_action(uuid, text, text) from public, anon, authenticated;
revoke all on function public.tamnha_admin_list_settings() from public, anon, authenticated;
revoke all on function public.tamnha_admin_set_setting(text, jsonb) from public, anon, authenticated;
revoke all on function public.tamnha_admin_delete_setting(text) from public, anon, authenticated;
revoke all on function public.tamnha_admin_list_methods() from public, anon, authenticated;
revoke all on function public.tamnha_admin_method_upsert(uuid, text, text, numeric, boolean) from public, anon, authenticated;
revoke all on function public.tamnha_admin_method_delete(uuid) from public, anon, authenticated;

grant execute on function public.tamnha_admin_stats() to service_role;
grant execute on function public.tamnha_admin_list_users(text, int, int) to service_role;
grant execute on function public.tamnha_admin_set_ban(uuid, boolean, text) to service_role;
grant execute on function public.tamnha_admin_adjust_balance(uuid, numeric, text) to service_role;
grant execute on function public.tamnha_admin_list_tasks() to service_role;
grant execute on function public.tamnha_admin_task_upsert(uuid, text, text, text, text, numeric, int, boolean) to service_role;
grant execute on function public.tamnha_admin_task_toggle(uuid, boolean) to service_role;
grant execute on function public.tamnha_admin_list_submissions(text, int, int) to service_role;
grant execute on function public.tamnha_admin_review_submission(uuid, boolean, text) to service_role;
grant execute on function public.tamnha_admin_list_withdrawals(text, int, int) to service_role;
grant execute on function public.tamnha_admin_withdraw_action(uuid, text, text) to service_role;
grant execute on function public.tamnha_admin_list_deposits(text, int, int) to service_role;
grant execute on function public.tamnha_admin_deposit_action(uuid, text, text) to service_role;
grant execute on function public.tamnha_admin_list_settings() to service_role;
grant execute on function public.tamnha_admin_set_setting(text, jsonb) to service_role;
grant execute on function public.tamnha_admin_delete_setting(text) to service_role;
grant execute on function public.tamnha_admin_list_methods() to service_role;
grant execute on function public.tamnha_admin_method_upsert(uuid, text, text, numeric, boolean) to service_role;
grant execute on function public.tamnha_admin_method_delete(uuid) to service_role;
