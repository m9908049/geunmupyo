-- 근무 증원: 토요일 미생물 K, L 다음 K2, L2, K3 …  /  휴일 당직 F1, F2 다음 F3, F4 …
-- 관리자(부팀장)·근무표작성자가 앱에서 '근무증원 신청' → 관리자(기사장) 승인 후 근무표에 추가 → 근무표 작성 프로그램에도 '추가' 근무변경으로 들어감

-- 1) 증원 근무코드 (같은 계열 설정 복사)
insert into shift_types(name, start_time, hours, color, sort, is_blood, description)
select c.code, k.start_time, k.hours, k.color, k.sort + c.ord, false, k.description || ' (증원)'
  from (values ('K2',2),('L2',3),('K3',4),('L3',5),('K4',6),('L4',7)) c(code, ord)
  cross join (select * from shift_types where name = 'L') k
on conflict (name) do nothing;
insert into shift_types(name, start_time, hours, color, sort, is_blood, description)
select c.code, f.start_time, f.hours, f.color, f.sort + c.ord, false, f.description || ' (증원)'
  from (values ('F3',1),('F4',2),('F5',3),('F6',4)) c(code, ord)
  cross join (select * from shift_types where name = 'F2') f
on conflict (name) do nothing;

alter table public.swap_requests add column if not exists kind text not null default 'swap';

-- 2) 그날 다음 증원 코드 (없는 코드면 근무코드도 만들어 둠)
create or replace function public.next_extra_code(p_date date, p_family text)
returns text language plpgsql security definer set search_path = public as $$
declare i int; code text; base text;
begin
  if p_family = 'micro' then i := 2; base := 'L'; else i := 3; base := 'F2'; end if;
  loop
    code := case when p_family = 'micro' then (case when i % 2 = 0 then 'K' else 'L' end) || (i / 2 + 1)::text else 'F' || i end;
    exit when not exists (select 1 from shifts where work_date = p_date and shift_type = code)
          and not exists (select 1 from swap_requests where kind = 'add' and give_date = p_date and give_type = code
                           and status in ('pending_admin', 'pending_admin2'));
    i := i + 1;
    if i > 40 then raise exception '증원 코드를 정할 수 없습니다'; end if;
  end loop;
  insert into shift_types(name, start_time, hours, color, sort, is_blood, description)
  select code, b.start_time, b.hours, b.color, b.sort + i, false, b.description || ' (증원)' from shift_types b where b.name = base
  on conflict (name) do nothing;
  return code;
end $$;
revoke execute on function public.next_extra_code(date, text) from public, anon, authenticated;

-- 3) 근무증원 신청 (관리자(부팀장)·근무표작성자)
create or replace function public.admin_add_shift(p_date date, p_family text, p_staff uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  sg text; code text; rid bigint;
  dow int := extract(dow from p_date);
  today_k date := (now() at time zone 'Asia/Seoul')::date;
  hol boolean := exists (select 1 from holidays where day = p_date);
begin
  if me is null then raise exception '로그인이 필요합니다'; end if;
  if my_role() not in ('approver1', 'writer') then raise exception '관리자(부팀장)·근무표작성자만 할 수 있습니다'; end if;
  if p_family not in ('micro', 'hol') then raise exception '증원 구분을 선택하세요'; end if;
  if p_date is null or p_date < today_k then raise exception '오늘 이후 날짜만 증원할 수 있습니다'; end if;
  if p_family = 'micro' and dow <> 6 then raise exception '미생물 증원(K·L)은 토요일만 할 수 있습니다'; end if;
  if p_family = 'hol' and not (dow = 0 or hol) then raise exception '휴일 당직 증원(F)은 일요일·공휴일만 할 수 있습니다'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception '증원 사유를 입력하세요'; end if;
  if not exists (select 1 from staff where id = p_staff and active) then raise exception '직원을 선택하세요'; end if;
  if exists (select 1 from shifts s join shift_types t on t.name = s.shift_type
              where s.staff_id = p_staff and s.work_date = p_date and not t.is_blood) then
    raise exception '% 님은 그날 이미 근무가 있습니다', staff_name(p_staff);
  end if;
  if exists (select 1 from swap_requests where kind = 'add' and give_date = p_date and target_id = p_staff
              and status in ('pending_admin', 'pending_admin2')) then
    raise exception '이미 같은 날 증원 신청이 진행 중입니다';
  end if;
  select sign into sg from approval_signs where staff_id = me;
  if coalesce(length(sg), 0) < 200 then raise exception '관리 탭에서 내 서명을 먼저 등록하세요'; end if;
  code := next_extra_code(p_date, p_family);
  insert into swap_requests(kind, requester_id, target_id, give_date, give_type, reason, requester_sign, target_sign,
                            target_signed_at, status, approve1_by, approve1_at, proxy_by)
  values ('add', p_staff, p_staff, p_date, code, '근무 증원 · ' || trim(p_reason), sg, sg, now(), 'pending_admin2', me, now(), me)
  returning id into rid;
  perform notify_role('approver2', '근무증원 2차 승인 요청',
    kdate(p_date) || ' ' || code || ' 증원 → ' || staff_name(p_staff) || ' (신청 ' || staff_name(me) || ')', './#admin');
  perform notify(p_staff, '근무 증원 신청', kdate(p_date) || ' ' || code || ' 근무로 증원 신청되었습니다. 관리자(기사장) 승인 후 확정됩니다.', './#swap');
  perform write_log('shift_add_request', jsonb_build_object('id', rid, 'code', code));
  return jsonb_build_object('id', rid, 'code', code);
end $$;
revoke execute on function public.admin_add_shift(date, text, uuid, text) from public, anon;
grant execute on function public.admin_add_shift(date, text, uuid, text) to authenticated;

-- 4) 승인·취소 함수에 증원 처리 추가 (지금 서버에 있는 함수 본문에 끼워 넣음)
do $mig$
declare d text; a text;
begin
  d := pg_get_functiondef('public.decide_swap(bigint,boolean,text,text)'::regprocedure);
  a := '  -- 최종 승인 → 근무표 반영';
  if position(a in d) = 0 then raise exception 'decide_swap anchor not found'; end if;
  d := replace(d, a, $add$  -- 근무 증원: 새 근무를 추가
  if r.kind = 'add' then
    if exists (select 1 from shifts s join shift_types t on t.name = s.shift_type
                where s.staff_id = r.target_id and s.work_date = r.give_date and not t.is_blood) then
      raise exception '% 님은 그날 이미 근무가 있습니다', staff_name(r.target_id);
    end if;
    if exists (select 1 from shifts where work_date = r.give_date and shift_type = r.give_type) then
      update swap_requests set give_type = '__tmp__' where id = p_id;
      r.give_type := next_extra_code(r.give_date, case when r.give_type ~ '^[KL]' then 'micro' else 'hol' end);
      update swap_requests set give_type = r.give_type where id = p_id;
    end if;
    insert into shifts(work_date, shift_type, staff_id) values (r.give_date, r.give_type, r.target_id) returning id into r.give_shift_id;
    update swap_requests set give_shift_id = r.give_shift_id, status = 'approved', decided_at = now(), decided_by = me where id = p_id;
    perform notify(r.target_id, '근무 증원 확정', kdate(r.give_date) || ' ' || r.give_type || ' 근무가 추가되었습니다.', './');
    perform notify_role('writer', '근무 증원 반영', staff_name(r.target_id) || ' : ' || kdate(r.give_date) || ' ' || r.give_type || ' 증원 최종 승인·반영', './#swap');
    perform write_log('swap_decide', jsonb_build_object('id', p_id, 'approve', true, 'stage', stage, 'final', true, 'kind', 'add'));
    return 'approved';
  end if;

$add$ || a);
  a := $x$    perform notify(r.target_id, '근무변경 반려', msg || ' 근무변경이 반려되었습니다.', './#swap');$x$;
  if position(a in d) > 0 then
    d := replace(d, a, $x$    if r.target_id <> r.requester_id then perform notify(r.target_id, '근무변경 반려', msg || ' 근무변경이 반려되었습니다.', './#swap'); end if;$x$);
  end if;
  execute d;

  d := pg_get_functiondef('public.cancel_swap(bigint)'::regprocedure);
  a := '  if r.give_shift_id is not null and not exists(select 1 from shifts where id = r.give_shift_id and staff_id = r.target_id) then';
  if position(a in d) = 0 then raise exception 'cancel_swap anchor not found'; end if;
  d := replace(d, a, $add$  -- 근무 증원 취소: 추가했던 근무를 지움
  if r.kind = 'add' then
    delete from shifts where id = r.give_shift_id and staff_id = r.target_id;
    update swap_requests set status = 'canceled', decided_at = now(), decided_by = auth.uid() where id = p_id;
    perform notify(r.target_id, '근무 증원 취소', kdate(r.give_date) || ' ' || r.give_type || ' 증원 근무가 취소되었습니다.', './');
    perform notify_role('writer', '근무 증원 취소', staff_name(r.target_id) || ' : ' || kdate(r.give_date) || ' ' || r.give_type || ' 증원 취소 (' || staff_name(auth.uid()) || ')', './#swap');
    perform write_log('swap_cancel_approved', jsonb_build_object('id', p_id, 'kind', 'add'));
    return;
  end if;
$add$ || a);
  execute d;
end $mig$;

-- 5) 근무표 작성 프로그램으로 가져가기: 증원은 '추가' 근무변경(제외 근무자 없음)
create or replace function public.pull_for_program()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  ch jsonb; lv jsonb; del jsonb; cx jsonb;
begin
  if not is_admin() then raise exception '관리자만 사용할 수 있습니다'; end if;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into ch from (
    select jsonb_build_object('id', 'S' || r.id || 'g', 'status', '등록', 'date', r.give_date, 'duty', r.give_type,
             'exclude', case when r.kind = 'add' then '' else staff_name(r.requester_id) end, 'include', staff_name(r.target_id),
             'isAdd', r.kind = 'add',
             'reason', coalesce(r.reason, '근무변경'), 'by', '앱 승인', 'at', r.decided_at) as x
      from swap_requests r where r.status = 'approved' and r.source is null
    union all
    select jsonb_build_object('id', 'S' || r.id || 't', 'status', '등록', 'date', r.take_date, 'duty', r.take_type,
             'exclude', staff_name(r.target_id), 'include', staff_name(r.requester_id),
             'reason', coalesce(r.reason, '근무변경'), 'by', '앱 승인', 'at', r.decided_at)
      from swap_requests r where r.status = 'approved' and r.source is null and r.take_date is not null
  ) t;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into cx from (
    select jsonb_build_object('id', 'S' || r.id || 'g', 'status', '취소') as x
      from swap_requests r where r.status = 'canceled' and r.source is null and r.approve1_by is not null
    union all
    select jsonb_build_object('id', 'S' || r.id || 't', 'status', '취소')
      from swap_requests r where r.status = 'canceled' and r.source is null and r.approve1_by is not null and r.take_date is not null
  ) t;
  select coalesce(jsonb_agg(jsonb_build_object('id', 'L' || l.id, 'status', '등록', 'name', staff_name(l.staff_id),
           'start', l.leave_date, 'end', l.leave_date, 'type', l.kind, 'reason', coalesce(l.note, ''), 'at', l.created_at)), '[]'::jsonb)
    into lv from leaves l where l.prog_id is null;
  select coalesce(jsonb_agg(jsonb_build_object('id', 'L' || (c.detail->>'id'), 'status', '취소')), '[]'::jsonb)
    into del from change_log c where c.action = 'leave_delete' and c.at > now() - interval '400 days';
  return jsonb_build_object('ok', true, 'changes', ch || cx, 'leaves', lv || del);
end $$;
