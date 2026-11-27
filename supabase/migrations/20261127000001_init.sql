-- 근무표 시스템 초기 스키마
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
create extension if not exists pg_net with schema extensions;

-- ───────── 테이블 ─────────
create table public.staff (
  id uuid primary key references auth.users(id) on delete cascade,
  emp_no text not null unique,
  name text not null,
  role text not null default 'staff' check (role in ('admin','staff')),
  blood_order int,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.shift_types (
  name text primary key,
  start_time time,
  hours numeric(4,1) not null default 8,
  color text not null default '#534AB7',
  sort int not null default 0,
  is_blood boolean not null default false
);
insert into public.shift_types(name,start_time,hours,color,sort,is_blood) values
  ('야간','17:00',15,'#534AB7',1,false),
  ('주말주간','08:00',9,'#0F6E56',2,false),
  ('주말야간','17:00',15,'#993C1D',3,false),
  ('채혈','06:00',3,'#185FA5',4,true);

create table public.shifts (
  id bigint generated always as identity primary key,
  work_date date not null,
  shift_type text not null references public.shift_types(name) on update cascade,
  staff_id uuid not null references public.staff(id) on delete cascade,
  original_staff_id uuid references public.staff(id) on delete set null,
  note text,
  updated_at timestamptz not null default now(),
  unique (work_date, shift_type, staff_id)
);
create index shifts_date_idx on public.shifts(work_date);

create table public.leaves (
  id bigint generated always as identity primary key,
  staff_id uuid not null references public.staff(id) on delete cascade,
  leave_date date not null,
  kind text not null default '연차',
  note text,
  sub_shift_id bigint references public.shifts(id) on delete set null,
  sub_staff_id uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (staff_id, leave_date)
);
create index leaves_date_idx on public.leaves(leave_date);

create table public.swap_requests (
  id bigint generated always as identity primary key,
  requester_id uuid not null references public.staff(id) on delete cascade,
  target_id uuid not null references public.staff(id) on delete cascade,
  give_shift_id bigint references public.shifts(id) on delete set null,
  give_date date not null,
  give_type text not null,
  take_shift_id bigint references public.shifts(id) on delete set null,
  take_date date,
  take_type text,
  reason text,
  requester_sign text not null,
  target_sign text,
  status text not null default 'pending_target'
    check (status in ('pending_target','pending_admin','approved','rejected_target','rejected_admin','canceled')),
  created_at timestamptz not null default now(),
  target_signed_at timestamptz,
  decided_at timestamptz,
  decided_by uuid references public.staff(id) on delete set null,
  admin_note text
);

create table public.push_subs (
  id bigint generated always as identity primary key,
  staff_id uuid not null references public.staff(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create table public.outbox (
  id bigint generated always as identity primary key,
  staff_id uuid not null references public.staff(id) on delete cascade,
  title text not null,
  body text not null,
  url text not null default './',
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  result text
);
create index outbox_pending_idx on public.outbox(id) where sent_at is null;

create table public.app_settings (
  key text primary key,
  value text
);
insert into public.app_settings(key,value) values ('ics_token', replace(gen_random_uuid()::text,'-',''));

create table public.change_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  detail jsonb
);

-- ───────── 공용 함수 ─────────
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from staff where id = auth.uid() and role = 'admin' and active);
$$;

create or replace function public.staff_name(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select name from staff where id = p;
$$;

create or replace function public.kdate(d date) returns text
language sql immutable as $$
  select to_char(d,'MM/DD') || '(' || (array['일','월','화','수','목','금','토'])[extract(dow from d)::int + 1] || ')';
$$;

create or replace function public.notify(p_staff uuid, p_title text, p_body text, p_url text default './')
returns void language sql security definer set search_path = public as $$
  insert into outbox(staff_id,title,body,url) values (p_staff,p_title,p_body,p_url);
$$;

create or replace function public.notify_admins(p_title text, p_body text, p_url text default './')
returns void language sql security definer set search_path = public as $$
  insert into outbox(staff_id,title,body,url)
  select id, p_title, p_body, p_url from staff where role = 'admin' and active;
$$;

create or replace function public.write_log(p_action text, p_detail jsonb)
returns void language sql security definer set search_path = public as $$
  insert into change_log(actor,action,detail) values (auth.uid(), p_action, p_detail);
$$;

revoke execute on function public.notify(uuid,text,text,text) from public, anon, authenticated;
revoke execute on function public.notify_admins(text,text,text) from public, anon, authenticated;
revoke execute on function public.write_log(text,jsonb) from public, anon, authenticated;

-- ───────── 근무변경 ─────────
create or replace function public.request_swap(p_give_shift bigint, p_target uuid, p_take_shift bigint, p_reason text, p_sign text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  g shifts;
  t shifts;
  rid bigint;
begin
  if me is null then raise exception '로그인이 필요합니다'; end if;
  select * into g from shifts where id = p_give_shift;
  if not found or g.staff_id <> me then raise exception '본인 근무만 변경 신청할 수 있습니다'; end if;
  if p_target is null or p_target = me then raise exception '상대방을 선택하세요'; end if;
  if not exists(select 1 from staff where id = p_target and active) then raise exception '상대방 정보가 올바르지 않습니다'; end if;
  if p_take_shift is not null then
    select * into t from shifts where id = p_take_shift;
    if not found or t.staff_id <> p_target then raise exception '상대방 근무 정보가 올바르지 않습니다'; end if;
  end if;
  if coalesce(length(p_sign),0) < 200 then raise exception '사인이 필요합니다'; end if;
  if exists(select 1 from swap_requests where give_shift_id = p_give_shift and status in ('pending_target','pending_admin')) then
    raise exception '이 근무는 이미 변경 신청이 진행 중입니다';
  end if;

  insert into swap_requests(requester_id,target_id,give_shift_id,give_date,give_type,take_shift_id,take_date,take_type,reason,requester_sign)
  values (me, p_target, g.id, g.work_date, g.shift_type, t.id, t.work_date, t.shift_type, nullif(trim(p_reason),''), p_sign)
  returning id into rid;

  perform notify(p_target, '근무변경 사인 요청',
    staff_name(me) || '님이 ' || kdate(g.work_date) || ' ' || g.shift_type || ' 근무변경을 요청했습니다. 앱에서 확인 후 사인해 주세요.', './#swap');
  perform write_log('swap_request', jsonb_build_object('id', rid));
  return rid;
end $$;

create or replace function public.sign_swap(p_id bigint, p_accept boolean, p_sign text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  r swap_requests;
begin
  select * into r from swap_requests where id = p_id for update;
  if not found or r.target_id <> me then raise exception '처리할 수 없는 요청입니다'; end if;
  if r.status <> 'pending_target' then raise exception '이미 처리된 요청입니다'; end if;

  if p_accept then
    if coalesce(length(p_sign),0) < 200 then raise exception '사인이 필요합니다'; end if;
    update swap_requests set target_sign = p_sign, target_signed_at = now(), status = 'pending_admin' where id = p_id;
    perform notify(r.requester_id, '상대방 사인 완료',
      staff_name(me) || '님이 ' || kdate(r.give_date) || ' ' || r.give_type || ' 근무변경에 사인했습니다. 관리자 승인 대기 중입니다.', './#swap');
    perform notify_admins('근무변경 승인 요청',
      staff_name(r.requester_id) || ' → ' || staff_name(me) || ' : ' || kdate(r.give_date) || ' ' || r.give_type
      || coalesce(' / 맞교환 ' || kdate(r.take_date) || ' ' || r.take_type, ''), './#admin');
  else
    update swap_requests set status = 'rejected_target', decided_at = now() where id = p_id;
    perform notify(r.requester_id, '근무변경 거절',
      staff_name(me) || '님이 ' || kdate(r.give_date) || ' ' || r.give_type || ' 근무변경 요청을 거절했습니다.', './#swap');
  end if;
  perform write_log('swap_sign', jsonb_build_object('id', p_id, 'accept', p_accept));
end $$;

create or replace function public.cancel_swap(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  r swap_requests;
begin
  select * into r from swap_requests where id = p_id for update;
  if not found or (r.requester_id <> auth.uid() and not is_admin()) then raise exception '취소할 수 없는 요청입니다'; end if;
  if r.status not in ('pending_target','pending_admin') then raise exception '이미 처리된 요청입니다'; end if;
  update swap_requests set status = 'canceled', decided_at = now() where id = p_id;
  perform notify(r.target_id, '근무변경 신청 취소',
    staff_name(r.requester_id) || '님의 ' || kdate(r.give_date) || ' ' || r.give_type || ' 근무변경 신청이 취소되었습니다.', './#swap');
  perform write_log('swap_cancel', jsonb_build_object('id', p_id));
end $$;

create or replace function public.decide_swap(p_id bigint, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r swap_requests;
  msg text;
begin
  if not is_admin() then raise exception '관리자만 승인할 수 있습니다'; end if;
  select * into r from swap_requests where id = p_id for update;
  if not found then raise exception '요청을 찾을 수 없습니다'; end if;
  if r.status <> 'pending_admin' then raise exception '승인 대기 상태가 아닙니다'; end if;

  msg := kdate(r.give_date) || ' ' || r.give_type || coalesce(' / ' || kdate(r.take_date) || ' ' || r.take_type, '');

  if p_approve then
    if not exists(select 1 from shifts where id = r.give_shift_id and staff_id = r.requester_id) then
      raise exception '신청자 근무가 이미 바뀌었습니다. 근무표를 확인하세요';
    end if;
    if r.take_shift_id is not null and not exists(select 1 from shifts where id = r.take_shift_id and staff_id = r.target_id) then
      raise exception '상대방 근무가 이미 바뀌었습니다. 근무표를 확인하세요';
    end if;
    update shifts set staff_id = r.target_id, original_staff_id = coalesce(original_staff_id, r.requester_id), updated_at = now()
      where id = r.give_shift_id;
    if r.take_shift_id is not null then
      update shifts set staff_id = r.requester_id, original_staff_id = coalesce(original_staff_id, r.target_id), updated_at = now()
        where id = r.take_shift_id;
    end if;
    update swap_requests set status = 'approved', decided_at = now(), decided_by = auth.uid(), admin_note = nullif(trim(p_note),'') where id = p_id;
    perform notify(r.requester_id, '근무변경 승인', msg || ' 근무변경이 승인되어 근무표에 반영되었습니다.', './');
    perform notify(r.target_id, '근무변경 승인', msg || ' 근무변경이 승인되어 근무표에 반영되었습니다.', './');
  else
    update swap_requests set status = 'rejected_admin', decided_at = now(), decided_by = auth.uid(), admin_note = nullif(trim(p_note),'') where id = p_id;
    perform notify(r.requester_id, '근무변경 반려', msg || ' 근무변경이 반려되었습니다.' || coalesce(' 사유: ' || nullif(trim(p_note),''), ''), './#swap');
    perform notify(r.target_id, '근무변경 반려', msg || ' 근무변경이 반려되었습니다.', './#swap');
  end if;
  perform write_log('swap_decide', jsonb_build_object('id', p_id, 'approve', p_approve));
end $$;

-- ───────── 휴가 + 채혈 대체 ─────────
create or replace function public.add_leave(p_date date, p_kind text, p_note text, p_staff uuid default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  who uuid := coalesce(p_staff, auth.uid());
  leaver staff;
  b shifts;
  sub uuid;
  lid bigint;
  other text;
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다'; end if;
  if who <> auth.uid() and not is_admin() then raise exception '본인 휴가만 등록할 수 있습니다'; end if;
  select * into leaver from staff where id = who;
  if not found then raise exception '직원 정보를 찾을 수 없습니다'; end if;
  if exists(select 1 from leaves where staff_id = who and leave_date = p_date) then raise exception '이미 휴가가 등록된 날짜입니다'; end if;

  select string_agg(s.shift_type, ', ') into other
    from shifts s join shift_types t on t.name = s.shift_type
   where s.staff_id = who and s.work_date = p_date and not t.is_blood;
  if other is not null then
    raise exception '%에 % 근무가 있습니다. 근무변경을 먼저 신청하세요', kdate(p_date), other;
  end if;

  insert into leaves(staff_id, leave_date, kind, note) values (who, p_date, coalesce(nullif(trim(p_kind),''),'연차'), nullif(trim(p_note),''))
  returning id into lid;

  select s.* into b from shifts s join shift_types t on t.name = s.shift_type
   where s.staff_id = who and s.work_date = p_date and t.is_blood limit 1;

  if found then
    select st.id into sub from staff st
     where st.active and st.blood_order is not null and st.id <> who
       and not exists(select 1 from leaves l where l.staff_id = st.id and l.leave_date = p_date)
       and not exists(select 1 from shifts s2 where s2.staff_id = st.id and s2.work_date = p_date and s2.shift_type = b.shift_type)
     order by case when st.blood_order > coalesce(leaver.blood_order, 0) then 0 else 1 end, st.blood_order
     limit 1;

    if sub is not null then
      update shifts set staff_id = sub, original_staff_id = coalesce(original_staff_id, who), updated_at = now() where id = b.id;
      update leaves set sub_shift_id = b.id, sub_staff_id = sub where id = lid;
      perform notify(sub, '채혈 대체 근무', kdate(p_date) || ' ' || leaver.name || '님 대신 채혈 근무입니다.', './');
      perform notify(who, '휴가 등록 완료', kdate(p_date) || ' 휴가가 등록되었습니다. 채혈은 ' || staff_name(sub) || '님이 대신합니다.', './');
      perform notify_admins('휴가·채혈 대체', kdate(p_date) || ' ' || leaver.name || ' 휴가 → 채혈 ' || staff_name(sub) || ' 대체', './');
    else
      perform notify_admins('채혈 대체자 없음', kdate(p_date) || ' ' || leaver.name || ' 휴가 — 채혈 대체자를 지정해 주세요.', './#admin');
    end if;
  end if;

  perform write_log('leave_add', jsonb_build_object('id', lid, 'staff', who, 'date', p_date));
  return lid;
end $$;

create or replace function public.delete_leave(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  lv leaves;
begin
  select * into lv from leaves where id = p_id;
  if not found then raise exception '휴가를 찾을 수 없습니다'; end if;
  if lv.staff_id <> auth.uid() and not is_admin() then raise exception '본인 휴가만 삭제할 수 있습니다'; end if;
  if lv.leave_date < (now() at time zone 'Asia/Seoul')::date and not is_admin() then
    raise exception '지난 휴가는 관리자만 삭제할 수 있습니다';
  end if;
  if lv.sub_shift_id is not null then
    update shifts set staff_id = lv.staff_id, original_staff_id = null, updated_at = now()
     where id = lv.sub_shift_id and staff_id = lv.sub_staff_id;
    if found then
      perform notify(lv.sub_staff_id, '채혈 대체 취소',
        kdate(lv.leave_date) || ' ' || staff_name(lv.staff_id) || '님 휴가가 취소되어 채혈 대체 근무가 취소되었습니다.', './');
    end if;
  end if;
  delete from leaves where id = p_id;
  perform write_log('leave_delete', jsonb_build_object('id', p_id, 'staff', lv.staff_id, 'date', lv.leave_date));
end $$;

-- ───────── 예약 알림 ─────────
create or replace function public.queue_reminders(p_kind text)
returns int language plpgsql security definer set search_path = public as $$
declare
  d date := (now() at time zone 'Asia/Seoul')::date + 1;
  n int;
begin
  insert into outbox(staff_id, title, body, url)
  select s.staff_id,
         case when p_kind = 'blood' then '내일 채혈 근무' else '내일 근무 알림' end,
         kdate(d) || ' ' || string_agg(s.shift_type || coalesce(' ' || to_char(t.start_time,'HH24:MI'), ''), ', ' order by t.sort) || ' 근무가 있습니다.',
         './'
    from shifts s join shift_types t on t.name = s.shift_type
   where s.work_date = d and (case when p_kind = 'blood' then t.is_blood else not t.is_blood end)
   group by s.staff_id;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.queue_reminders(text) from public, anon, authenticated;

create or replace function public.call_dispatch()
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  u text;
  k text;
begin
  if not exists(select 1 from outbox where sent_at is null) then return; end if;
  select value into u from app_settings where key = 'functions_url';
  select value into k from app_settings where key = 'anon_key';
  if u is null then return; end if;
  perform net.http_post(
    url := u || '/dispatch',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || coalesce(k,''),'apikey', coalesce(k,'')),
    body := '{}'::jsonb
  );
end $$;
revoke execute on function public.call_dispatch() from public, anon, authenticated;

create or replace function public.configure_cron(p_url text, p_key text)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into app_settings(key, value) values ('functions_url', p_url), ('anon_key', p_key)
    on conflict (key) do update set value = excluded.value;
  perform cron.unschedule(jobname) from cron.job where jobname in ('geunmu-dispatch','geunmu-day-before','geunmu-blood');
  -- 매분: 대기 알림 발송 / 매일 09:00(KST)=00:00 UTC: 내일 근무자 / 매일 17:00(KST)=08:00 UTC: 내일 채혈자
  perform cron.schedule('geunmu-dispatch', '* * * * *', $c$select public.call_dispatch()$c$);
  perform cron.schedule('geunmu-day-before', '0 0 * * *', $c$select public.queue_reminders('day_before'); select public.call_dispatch();$c$);
  perform cron.schedule('geunmu-blood', '0 8 * * *', $c$select public.queue_reminders('blood'); select public.call_dispatch();$c$);
  return 'ok';
end $$;
revoke execute on function public.configure_cron(text,text) from public, anon, authenticated;
grant execute on function public.configure_cron(text,text) to service_role;

create or replace function public.get_ics_token()
returns text language sql stable security definer set search_path = public as $$
  select value from app_settings where key = 'ics_token' and exists(select 1 from staff where id = auth.uid() and active);
$$;

-- ───────── 보안 규칙(RLS) ─────────
alter table public.staff enable row level security;
alter table public.shift_types enable row level security;
alter table public.shifts enable row level security;
alter table public.leaves enable row level security;
alter table public.swap_requests enable row level security;
alter table public.push_subs enable row level security;
alter table public.outbox enable row level security;
alter table public.app_settings enable row level security;
alter table public.change_log enable row level security;

create policy staff_read on public.staff for select to authenticated using (true);
create policy staff_admin on public.staff for update to authenticated using (is_admin()) with check (is_admin());

create policy types_read on public.shift_types for select to authenticated using (true);
create policy types_admin on public.shift_types for all to authenticated using (is_admin()) with check (is_admin());

create policy shifts_read on public.shifts for select to authenticated using (true);
create policy shifts_admin on public.shifts for all to authenticated using (is_admin()) with check (is_admin());

create policy leaves_read on public.leaves for select to authenticated using (true);
create policy leaves_admin on public.leaves for all to authenticated using (is_admin()) with check (is_admin());

create policy swaps_read on public.swap_requests for select to authenticated
  using (requester_id = auth.uid() or target_id = auth.uid() or is_admin());

create policy subs_own on public.push_subs for all to authenticated
  using (staff_id = auth.uid()) with check (staff_id = auth.uid());

create policy outbox_admin on public.outbox for select to authenticated using (is_admin());
create policy log_admin on public.change_log for select to authenticated using (is_admin());

-- 실시간 반영
alter publication supabase_realtime add table public.shifts, public.leaves, public.swap_requests;

-- 알림 테스트(본인에게)
create or replace function public.test_push()
returns void language sql security definer set search_path = public as $$
  select notify(auth.uid(), '알림 테스트', '근무표 알림이 정상적으로 설정되었습니다.', './');
$$;
