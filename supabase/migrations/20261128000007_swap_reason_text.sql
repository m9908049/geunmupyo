-- 근무변경 사유에 '맞교환' 표기 대신 출처만
update public.swap_requests set reason = '기존 근무·휴가 앱 11/26 등록' where legacy_id = 'G26112614375741';

create or replace function public.pull_for_program()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  ch jsonb; lv jsonb; del jsonb;
begin
  if not is_admin() then raise exception '관리자만 사용할 수 있습니다'; end if;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into ch from (
    select jsonb_build_object('id', 'S' || r.id || 'g', 'status', '등록', 'date', r.give_date, 'duty', r.give_type,
             'exclude', staff_name(r.requester_id), 'include', staff_name(r.target_id),
             'reason', coalesce(r.reason, '근무변경'), 'by', '앱 승인', 'at', r.decided_at) as x
      from swap_requests r where r.status = 'approved' and r.source is null
    union all
    select jsonb_build_object('id', 'S' || r.id || 't', 'status', '등록', 'date', r.take_date, 'duty', r.take_type,
             'exclude', staff_name(r.target_id), 'include', staff_name(r.requester_id),
             'reason', coalesce(r.reason, '근무변경'), 'by', '앱 승인', 'at', r.decided_at)
      from swap_requests r where r.status = 'approved' and r.source is null and r.take_date is not null
  ) t;
  select coalesce(jsonb_agg(jsonb_build_object('id', 'L' || l.id, 'status', '등록', 'name', staff_name(l.staff_id),
           'start', l.leave_date, 'end', l.leave_date, 'type', l.kind, 'reason', coalesce(l.note, ''), 'at', l.created_at)), '[]'::jsonb)
    into lv from leaves l where l.prog_id is null;
  select coalesce(jsonb_agg(jsonb_build_object('id', 'L' || (c.detail->>'id'), 'status', '취소')), '[]'::jsonb)
    into del from change_log c where c.action = 'leave_delete' and c.at > now() - interval '400 days';
  return jsonb_build_object('ok', true, 'changes', ch, 'leaves', lv || del);
end $$;
