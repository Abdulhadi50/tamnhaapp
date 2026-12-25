-- 005_diamond_deposits.sql — tamnhaapp
-- إيداع الماسات عبر نجوم تيليجرام (Telegram Stars — عملة XTR)
-- السعر: كل 100 ماسة مقابل 10 نجوم (10 ماسات لكل نجمة واحدة).
-- كل الدوال تُستدعى من الـ Worker بمفتاح service_role فقط (SECURITY DEFINER + search_path ثابت).
-- لا تعدّل هذه المهاجرة 001-004؛ هي إضافة مستقلة.

-- 1) جدول طلبات إيداع الماسات بالنجوم
create table if not exists public.diamond_deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  ref text not null unique,
  diamonds integer not null check (diamonds > 0),
  stars integer not null check (stars > 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  invoice_link text,
  telegram_payment_charge_id text unique,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  constraint diamond_deposits_rate_chk check (diamonds = stars * 10)
);

create index if not exists diamond_deposits_user_idx
  on public.diamond_deposits (user_id, created_at desc);

alter table public.diamond_deposits enable row level security;

-- 2) إنشاء طلب إيداع (pending) — يتحقق من المستخدم والسعر والمرجع
create or replace function public.tamnha_create_diamond_deposit(
  p_user uuid, p_diamonds integer, p_stars integer, p_ref text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_dep public.diamond_deposits%rowtype;
begin
  if p_ref is null or length(btrim(p_ref)) < 3 or length(p_ref) > 128 then
    return jsonb_build_object('ok', false, 'code', 'invalid_ref');
  end if;
  if p_diamonds is null or p_stars is null or p_diamonds <= 0 or p_stars <= 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_quantity');
  end if;
  -- السعر: 100 ماسة = 10 نجوم (10 ماسات لكل نجمة)
  if p_diamonds <> p_stars * 10 then
    return jsonb_build_object('ok', false, 'code', 'invalid_quantity');
  end if;

  select * into v_user from public.users where id = p_user;
  if not found then return jsonb_build_object('ok', false, 'code', 'user_not_found'); end if;
  if v_user.is_banned or v_user.status = 'banned' then
    return jsonb_build_object('ok', false, 'code', 'banned');
  end if;

  insert into public.diamond_deposits (user_id, ref, diamonds, stars, status)
  values (p_user, btrim(p_ref), p_diamonds, p_stars, 'pending')
  returning * into v_dep;

  return jsonb_build_object('ok', true, 'deposit', to_jsonb(v_dep));
exception when unique_violation then
  return jsonb_build_object('ok', false, 'code', 'duplicate_ref');
end;
$$;

-- 3) حفظ رابط فاتورة النجوم بعد إنشائها من Telegram Bot API
create or replace function public.tamnha_set_diamond_invoice(p_ref text, p_link text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep public.diamond_deposits%rowtype;
begin
  select * into v_dep from public.diamond_deposits where ref = p_ref for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'deposit_not_found'); end if;
  if v_dep.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'deposit_not_pending');
  end if;
  if p_link is null or length(btrim(p_link)) = 0 or length(p_link) > 1024 then
    return jsonb_build_object('ok', false, 'code', 'invalid_link');
  end if;
  update public.diamond_deposits
     set invoice_link = btrim(p_link)
   where id = v_dep.id;
  return jsonb_build_object('ok', true);
end;
$$;

-- 4) تعليم الطلب فاشلاً إذا فشل إنشاء الفاتورة
create or replace function public.tamnha_fail_diamond_deposit(p_ref text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep public.diamond_deposits%rowtype;
begin
  select * into v_dep from public.diamond_deposits where ref = p_ref for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'deposit_not_found'); end if;
  if v_dep.status = 'failed' then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  if v_dep.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'deposit_not_pending');
  end if;
  update public.diamond_deposits set status = 'failed' where id = v_dep.id;
  return jsonb_build_object('ok', true, 'duplicate', false);
end;
$$;

-- 5) فحص طلب قبل الدفع (pre_checkout_query) — بدون أي تعديل على الرصيد
create or replace function public.tamnha_check_diamond_deposit(
  p_ref text, p_stars integer, p_currency text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep public.diamond_deposits%rowtype;
begin
  if p_currency is distinct from 'XTR' then
    return jsonb_build_object('ok', false, 'code', 'invalid_currency');
  end if;
  select * into v_dep from public.diamond_deposits where ref = p_ref;
  if not found then return jsonb_build_object('ok', false, 'code', 'deposit_not_found'); end if;
  if v_dep.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'deposit_not_pending');
  end if;
  if p_stars is null or p_stars <> v_dep.stars then
    return jsonb_build_object('ok', false, 'code', 'amount_mismatch');
  end if;
  return jsonb_build_object('ok', true, 'diamonds', v_dep.diamonds, 'stars', v_dep.stars);
end;
$$;

-- 6) تأكيد الدفع (successful_payment) — ذرّية و idempotent:
--    قفل الصف (FOR UPDATE) ثم فحص الحالة، إضافة الماسات، وتسجيل حركة واحدة فقط.
--    أي إعادة إرسال لنفس المرجع ترجع duplicate=true بدون أي إضافة جديدة.
create or replace function public.tamnha_confirm_diamond_deposit(
  p_ref text, p_charge text, p_stars integer, p_currency text
) returns jsonb
language plpgsql
security definer
set search_path = public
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

  -- القفل يمنع أي معالجة متزامنة لنفس الطلب (ويجعل التكرار آمنًا)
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
  values (v_dep.user_id, 'diamond_deposit', null, v_dep.diamonds, 'إيداع ماسات بالنجوم', v_dep.ref);

  return jsonb_build_object(
    'ok', true, 'duplicate', false, 'diamonds', v_dep.diamonds,
    'balance_diamonds', v_new_diamonds
  );
exception when unique_violation then
  -- نفس معرّف عملية الدفع استُخدم لطلب آخر في نفس اللحظة
  return jsonb_build_object('ok', false, 'code', 'charge_conflict');
end;
$$;

-- 7) الصلاحيات: الدوال والجدول للإدارة (service_role) فقط
revoke all on function public.tamnha_create_diamond_deposit(uuid, integer, integer, text) from public, anon, authenticated;
revoke all on function public.tamnha_set_diamond_invoice(text, text) from public, anon, authenticated;
revoke all on function public.tamnha_fail_diamond_deposit(text) from public, anon, authenticated;
revoke all on function public.tamnha_check_diamond_deposit(text, integer, text) from public, anon, authenticated;
revoke all on function public.tamnha_confirm_diamond_deposit(text, text, integer, text) from public, anon, authenticated;

grant execute on function public.tamnha_create_diamond_deposit(uuid, integer, integer, text) to service_role;
grant execute on function public.tamnha_set_diamond_invoice(text, text) to service_role;
grant execute on function public.tamnha_fail_diamond_deposit(text) to service_role;
grant execute on function public.tamnha_check_diamond_deposit(text, integer, text) to service_role;
grant execute on function public.tamnha_confirm_diamond_deposit(text, text, integer, text) to service_role;

grant all on table public.diamond_deposits to service_role;
revoke all on table public.diamond_deposits from public, anon, authenticated;
