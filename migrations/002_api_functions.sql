-- 002_api_functions.sql — tamnhaapp
-- جدول الإيداعات + دوال ذرية للرصيد (تُستدعى من الـ Worker بمفتاح service_role فقط)

-- 1) طلبات الإيداع
create table if not exists public.deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  amount_syp numeric not null check (amount_syp > 0),
  method text not null default 'sham_cash',
  ref text not null unique,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);

alter table public.deposits enable row level security;

create index if not exists deposits_user_id_idx on public.deposits (user_id, created_at desc);

-- 2) منع تكرار تقديم نفس المهمة من نفس المستخدم
create unique index if not exists task_submissions_user_task_uidx
  on public.task_submissions (user_id, task_id);

-- 3) تقديم مهمة (pending دائماً — الاعتماد من لوحة الإدارة/الـ Worker)
create or replace function public.tamnha_submit_task(p_user uuid, p_task uuid, p_proof text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_task public.tasks%rowtype;
  v_sub public.task_submissions%rowtype;
begin
  select * into v_user from public.users where id = p_user;
  if not found then return jsonb_build_object('ok', false, 'code', 'user_not_found'); end if;
  if v_user.is_banned then return jsonb_build_object('ok', false, 'code', 'banned'); end if;

  select * into v_task from public.tasks where id = p_task and active = true;
  if not found then return jsonb_build_object('ok', false, 'code', 'task_not_found'); end if;

  if exists (select 1 from public.task_submissions where user_id = p_user and task_id = p_task) then
    return jsonb_build_object('ok', false, 'code', 'already_submitted');
  end if;

  insert into public.task_submissions (user_id, task_id, status, proof)
  values (p_user, p_task, 'pending', p_proof)
  returning * into v_sub;

  return jsonb_build_object('ok', true, 'submission_id', v_sub.id, 'status', v_sub.status);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'code', 'already_submitted');
end;
$$;

-- 4) طلب سحب: يخصم الرصيد فوراً (حجز) وينشئ طلب pending + حركة
create or replace function public.tamnha_request_withdraw(
  p_user uuid, p_method uuid, p_address text, p_amount numeric
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_method public.withdraw_methods%rowtype;
  v_wd public.withdrawals%rowtype;
  v_new_balance numeric;
begin
  if p_amount is null or p_amount <= 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;

  select * into v_user from public.users where id = p_user for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'user_not_found'); end if;
  if v_user.is_banned then return jsonb_build_object('ok', false, 'code', 'banned'); end if;

  select * into v_method from public.withdraw_methods where id = p_method and active = true;
  if not found then return jsonb_build_object('ok', false, 'code', 'method_not_found'); end if;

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
  values (p_user, p_method, p_address, p_amount, 'pending')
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

-- 5) تأكيد إيداع من الويب هوك (idempotent حسب ref)
create or replace function public.tamnha_confirm_deposit(p_ref text, p_amount numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep public.deposits%rowtype;
  v_user public.users%rowtype;
begin
  select * into v_dep from public.deposits where ref = p_ref for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'deposit_not_found'); end if;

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
  if not found then return jsonb_build_object('ok', false, 'code', 'user_not_found'); end if;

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

-- 6) الصلاحيات: الدوال للإدارة (service_role) فقط، لا للزوار/المستخدمين
revoke all on function public.tamnha_submit_task(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.tamnha_request_withdraw(uuid, uuid, text, numeric) from public, anon, authenticated;
revoke all on function public.tamnha_confirm_deposit(text, numeric) from public, anon, authenticated;

grant execute on function public.tamnha_submit_task(uuid, uuid, text) to service_role;
grant execute on function public.tamnha_request_withdraw(uuid, uuid, text, numeric) to service_role;
grant execute on function public.tamnha_confirm_deposit(text, numeric) to service_role;

grant all on table public.deposits to service_role;
revoke all on table public.deposits from anon, authenticated;
