-- 권한 3단계(근무표작성자 / 관리자(부팀장)=1차 승인 / 관리자(기사장)=2차 승인), 2단계 승인, 병동채혈 사용 설정

-- ───────── 권한 ─────────
alter table public.staff drop constraint if exists staff_role_check;
update public.staff set role = 'writer' where role = 'admin';
alter table public.staff add constraint staff_role_check check (role in ('staff','writer','approver1','approver2'));

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from staff where id = auth.uid() and role in ('writer','approver1','approver2') and active);
$$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from staff where id = auth.uid() and active;
$$;
grant execute on function public.my_role() to authenticated;

-- 역할별 알림 (해당 역할이 없으면 근무표작성자에게)
create or replace function public.notify_role(p_role text, p_title text, p_body text, p_url text default './')
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists(select 1 from staff where role = p_role and active) then
    insert into outbox(staff_id, title, body, url) select id, p_title, p_body, p_url from staff where role = p_role and active;
  elsif p_role <> 'writer' then
    insert into outbox(staff_id, title, body, url) select id, p_title, p_body, p_url from staff where role = 'writer' and active;
  end if;
end $$;
revoke execute on function public.notify_role(text,text,text,text) from public, anon, authenticated;

-- 기존 '관리자 전원' 알림은 근무표작성자에게
create or replace function public.notify_admins(p_title text, p_body text, p_url text default './')
returns void language sql security definer set search_path = public as $$
  select notify_role('writer', p_title, p_body, p_url);
$$;

-- ───────── 2단계 승인 ─────────
alter table public.swap_requests drop constraint if exists swap_requests_status_check;
alter table public.swap_requests add constraint swap_requests_status_check
  check (status in ('pending_target','pending_admin','pending_admin2','approved','rejected_target','rejected_admin','canceled'));
alter table public.swap_requests
  add column if not exists approve1_by uuid references public.staff(id) on delete set null,
  add column if not exists approve1_at timestamptz,
  add column if not exists approve1_sign text,
  add column if not exists approve2_by uuid references public.staff(id) on delete set null,
  add column if not exists approve2_at timestamptz,
  add column if not exists approve2_sign text;

-- 상대방 사인 → 1차 승인자에게 알림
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
      staff_name(me) || '님이 ' || kdate(r.give_date) || ' ' || r.give_type || ' 근무변경에 사인했습니다. 승인 대기 중입니다.', './#swap');
    perform notify_role('approver1', '근무변경 1차 승인 요청',
      staff_name(r.requester_id) || ' → ' || staff_name(me) || ' : ' || kdate(r.give_date) || ' ' || r.give_type
      || coalesce(' / 맞교환 ' || kdate(r.take_date) || ' ' || r.take_type, ''), './#admin');
  else
    update swap_requests set status = 'rejected_target', decided_at = now() where id = p_id;
    perform notify(r.requester_id, '근무변경 거절',
      staff_name(me) || '님이 ' || kdate(r.give_date) || ' ' || r.give_type || ' 근무변경 요청을 거절했습니다.', './#swap');
  end if;
  perform write_log('swap_sign', jsonb_build_object('id', p_id, 'accept', p_accept));
end $$;

drop function if exists public.decide_swap(bigint, boolean, text);
create or replace function public.decide_swap(p_id bigint, p_approve boolean, p_note text, p_sign text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  role_ text := my_role();
  r swap_requests;
  msg text;
  has1 boolean := exists(select 1 from staff where role = 'approver1' and active);
  has2 boolean := exists(select 1 from staff where role = 'approver2' and active);
  stage int;
begin
  select * into r from swap_requests where id = p_id for update;
  if not found then raise exception '요청을 찾을 수 없습니다'; end if;

  if r.status = 'pending_admin' then
    stage := 1;
    if not (role_ = 'approver1' or (not has1 and role_ in ('writer','approver2'))) then
      raise exception '1차 승인은 관리자(부팀장)만 할 수 있습니다';
    end if;
  elsif r.status = 'pending_admin2' then
    stage := 2;
    if role_ <> 'approver2' then raise exception '2차 승인은 관리자(기사장)만 할 수 있습니다'; end if;
  else
    raise exception '승인 대기 상태가 아닙니다';
  end if;

  msg := kdate(r.give_date) || ' ' || r.give_type || coalesce(' / ' || kdate(r.take_date) || ' ' || r.take_type, '');

  if not p_approve then
    update swap_requests set status = 'rejected_admin', decided_at = now(), decided_by = me, admin_note = nullif(trim(p_note),'') where id = p_id;
    perform notify(r.requester_id, '근무변경 반려', msg || ' 근무변경이 반려되었습니다.' || coalesce(' 사유: ' || nullif(trim(p_note),''), ''), './#swap');
    perform notify(r.target_id, '근무변경 반려', msg || ' 근무변경이 반려되었습니다.', './#swap');
    perform write_log('swap_decide', jsonb_build_object('id', p_id, 'approve', false, 'stage', stage));
    return 'rejected';
  end if;

  if coalesce(length(p_sign),0) < 200 then raise exception '승인 사인이 필요합니다'; end if;

  if stage = 1 then
    update swap_requests set approve1_by = me, approve1_at = now(), approve1_sign = p_sign, admin_note = coalesce(nullif(trim(p_note),''), admin_note) where id = p_id;
    if has2 then
      update swap_requests set status = 'pending_admin2' where id = p_id;
      perform notify_role('approver2', '근무변경 2차 승인 요청', staff_name(r.requester_id) || ' → ' || staff_name(r.target_id) || ' : ' || msg || ' (1차 승인 ' || staff_name(me) || ')', './#admin');
      perform notify(r.requester_id, '근무변경 1차 승인', msg || ' 1차 승인되었습니다. 2차 승인 대기 중입니다.', './#swap');
      perform write_log('swap_decide', jsonb_build_object('id', p_id, 'approve', true, 'stage', 1));
      return 'pending_admin2';
    end if;
  else
    update swap_requests set approve2_by = me, approve2_at = now(), approve2_sign = p_sign, admin_note = coalesce(nullif(trim(p_note),''), admin_note) where id = p_id;
  end if;

  -- 최종 승인 → 근무표 반영
  if not exists(select 1 from shifts where id = r.give_shift_id and staff_id = r.requester_id) then
    raise exception '신청자 근무가 이미 바뀌었습니다. 근무표를 확인하세요';
  end if;
  if r.take_shift_id is not null and not exists(select 1 from shifts where id = r.take_shift_id and staff_id = r.target_id) then
    raise exception '상대방 근무가 이미 바뀌었습니다. 근무표를 확인하세요';
  end if;
  update shifts set staff_id = r.target_id, original_staff_id = coalesce(original_staff_id, r.requester_id), updated_at = now() where id = r.give_shift_id;
  if r.take_shift_id is not null then
    update shifts set staff_id = r.requester_id, original_staff_id = coalesce(original_staff_id, r.target_id), updated_at = now() where id = r.take_shift_id;
  end if;
  update swap_requests set status = 'approved', decided_at = now(), decided_by = me where id = p_id;
  perform notify(r.requester_id, '근무변경 최종 승인', msg || ' 근무변경이 승인되어 근무표에 반영되었습니다.', './');
  perform notify(r.target_id, '근무변경 최종 승인', msg || ' 근무변경이 승인되어 근무표에 반영되었습니다.', './');
  perform notify_role('writer', '근무변경 반영', staff_name(r.requester_id) || ' → ' || staff_name(r.target_id) || ' : ' || msg || ' 최종 승인·반영', './#swap');
  perform write_log('swap_decide', jsonb_build_object('id', p_id, 'approve', true, 'stage', stage, 'final', true));
  return 'approved';
end $$;
grant execute on function public.decide_swap(bigint, boolean, text, text) to authenticated;

-- 취소 가능한 상태에 2차 대기 포함
create or replace function public.cancel_swap(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  r swap_requests;
begin
  select * into r from swap_requests where id = p_id for update;
  if not found or (r.requester_id <> auth.uid() and not is_admin()) then raise exception '취소할 수 없는 요청입니다'; end if;
  if r.status not in ('pending_target','pending_admin','pending_admin2') then raise exception '이미 처리된 요청입니다'; end if;
  update swap_requests set status = 'canceled', decided_at = now() where id = p_id;
  perform notify(r.target_id, '근무변경 신청 취소',
    staff_name(r.requester_id) || '님의 ' || kdate(r.give_date) || ' ' || r.give_type || ' 근무변경 신청이 취소되었습니다.', './#swap');
  perform write_log('swap_cancel', jsonb_build_object('id', p_id));
end $$;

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
  if exists(select 1 from swap_requests where give_shift_id = p_give_shift and status in ('pending_target','pending_admin','pending_admin2')) then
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

-- ───────── 병동채혈 사용 설정 ─────────
insert into public.app_settings(key, value) values ('blood_enabled', 'true') on conflict (key) do nothing;

create or replace function public.blood_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = 'blood_enabled'), 'true') = 'true';
$$;
grant execute on function public.blood_on() to authenticated, service_role;

create or replace function public.get_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('blood_enabled', blood_on());
$$;
grant execute on function public.get_settings() to authenticated;

create or replace function public.set_setting(p_key text, p_value text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception '관리자만 바꿀 수 있습니다'; end if;
  if p_key not in ('blood_enabled') then raise exception '바꿀 수 없는 설정입니다'; end if;
  insert into app_settings(key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value;
  perform write_log('setting', jsonb_build_object('key', p_key, 'value', p_value));
end $$;
grant execute on function public.set_setting(text, text) to authenticated;

-- 채혈 알림(17시)은 사용 중일 때만
create or replace function public.queue_reminders(p_kind text)
returns int language plpgsql security definer set search_path = public as $$
declare
  d date := (now() at time zone 'Asia/Seoul')::date + 1;
  n int;
begin
  if p_kind = 'blood' and not blood_on() then return 0; end if;
  insert into outbox(staff_id, title, body, url)
  select s.staff_id,
         case when p_kind = 'blood' then '내일 병동채혈' else '내일 근무 알림' end,
         kdate(d) || ' ' || string_agg(s.shift_type || coalesce(' ' || to_char(shift_start(s.shift_type, d),'HH24:MI'), ''), ', ' order by t.sort) || ' 근무가 있습니다.',
         './'
    from shifts s join shift_types t on t.name = s.shift_type
   where s.work_date = d and (case when p_kind = 'blood' then t.is_blood else not t.is_blood end)
   group by s.staff_id;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.queue_reminders(text) from public, anon, authenticated;

-- 휴가 등록: 채혈 사용 중일 때만 자동 대체·채혈 알림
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

  if blood_on() then
    select s.* into b from shifts s join shift_types t on t.name = s.shift_type
     where s.staff_id = who and s.work_date = p_date and t.is_blood limit 1;
    if found then
      if exists(select 1 from blood_queue where work_date = p_date) then
        select q.staff_id into sub from blood_queue q join staff st on st.id = q.staff_id
         where q.work_date = p_date and st.active and q.staff_id <> who
           and not exists(select 1 from leaves l where l.staff_id = q.staff_id and l.leave_date = p_date)
           and not exists(select 1 from shifts s2 where s2.staff_id = q.staff_id and s2.work_date = p_date and s2.shift_type = b.shift_type)
         order by q.pos limit 1;
      else
        select st.id into sub from staff st
         where st.active and st.blood_order is not null and st.id <> who
           and not exists(select 1 from leaves l where l.staff_id = st.id and l.leave_date = p_date)
           and not exists(select 1 from shifts s2 where s2.staff_id = st.id and s2.work_date = p_date and s2.shift_type = b.shift_type)
         order by case when st.blood_order > coalesce(leaver.blood_order, 0) then 0 else 1 end, st.blood_order
         limit 1;
      end if;
      if sub is not null then
        update shifts set staff_id = sub, original_staff_id = coalesce(original_staff_id, who), updated_at = now() where id = b.id;
        update leaves set sub_shift_id = b.id, sub_staff_id = sub where id = lid;
        perform notify(sub, '병동채혈 대체 근무', kdate(p_date) || ' ' || leaver.name || '님 대신 병동채혈 근무입니다.', './');
        perform notify(who, '휴가 등록 완료', kdate(p_date) || ' 휴가가 등록되었습니다. 병동채혈은 ' || staff_name(sub) || '님이 대신합니다.', './');
        perform notify_admins('휴가·병동채혈 대체', kdate(p_date) || ' ' || leaver.name || ' 휴가 → 병동채혈 ' || staff_name(sub) || ' 대체', './');
      else
        perform notify_admins('병동채혈 대체자 없음', kdate(p_date) || ' ' || leaver.name || ' 휴가 — 대기 순번에 가능한 사람이 없습니다. 대체자를 지정해 주세요.', './#admin');
      end if;
    end if;
  end if;

  perform write_log('leave_add', jsonb_build_object('id', lid, 'staff', who, 'date', p_date));
  return lid;
end $$;

-- 게시할 때 채혈 알림도 사용 중일 때만
create or replace function public.publish_schedule_v2(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  today_k date := (now() at time zone 'Asia/Seoul')::date;
  x record;
begin
  r := publish_schedule(p);
  if coalesce((p->>'notify')::boolean, true) and blood_on() then
    for x in
      with nw as (select sh.work_date, sh.staff_id from shifts sh join shift_types t on t.name = sh.shift_type
                   where t.is_blood and sh.work_date between (p->'period'->>'start')::date and (p->'period'->>'end')::date),
           od as (select o.work_date, o.staff_id from _old o join shift_types t on t.name = o.shift_type where t.is_blood),
           diff as ((select staff_id, work_date, '+'::text k from nw except select staff_id, work_date, '+' from od)
                    union all
                    (select staff_id, work_date, '-'::text from od except select staff_id, work_date, '-' from nw))
      select staff_id, string_agg(case when k = '+' then '병동채혈 추가 ' else '병동채혈 빠짐 ' end || kdate(work_date), ', ' order by work_date) msg
        from diff where work_date >= today_k group by staff_id
    loop
      perform notify(x.staff_id, '병동채혈 변경', left(x.msg, 300), './');
    end loop;
  end if;
  perform update_blood_base(p);
  return r;
end $$;

-- ───────── 알림 테스트(관리자 → 전체 또는 한 사람) ─────────
create or replace function public.test_push_to(p_staff uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception '관리자만 사용할 수 있습니다'; end if;
  insert into outbox(staff_id, title, body, url)
  select id, '알림 테스트', staff_name(auth.uid()) || '님이 보낸 테스트 알림입니다. 이 알림이 보이면 정상입니다.', './'
    from staff where active and (p_staff is null or id = p_staff);
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.test_push_to(uuid) to authenticated;

-- 직원별 알림 등록 상태(관리자)
create or replace function public.push_status()
returns table(staff_id uuid, devices int, last_result text, last_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id,
         (select count(*)::int from push_subs p where p.staff_id = s.id),
         (select o.result from outbox o where o.staff_id = s.id and o.sent_at is not null order by o.id desc limit 1),
         (select o.sent_at from outbox o where o.staff_id = s.id and o.sent_at is not null order by o.id desc limit 1)
    from staff s where is_admin();
$$;
grant execute on function public.push_status() to authenticated;
