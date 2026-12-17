-- 근무표 앱 보안 보강 (2026-12-17, 디벨롭님 승인 후 적용)
-- A. 로그인 안 한 사람(anon)이 부를 필요 없는 함수의 실행 권한 회수
--    (로그인한 직원 권한은 그대로 유지 → 앱 동작 변화 없음)
--    외부 대시보드용(연동 키 확인) blood_feed, dashboard_* 4개는 그대로 둠
do $$
declare f text;
begin
  foreach f in array array[
    'public.add_event(text, date, date, text)',
    'public.add_leave(date, text, text, uuid)',
    'public.admin_alert_status()',
    'public.admin_db_usage()',
    'public.approver2_alert_on()',
    'public.blood_feed_admin(text, text)',
    'public.blood_on()',
    'public.can_decide_cancel()',
    'public.cancel_swap(bigint)',
    'public.decide_swap(bigint, boolean, text, text)',
    'public.delete_event(bigint)',
    'public.delete_leave(bigint)',
    'public.get_approval_signs()',
    'public.get_ics_token()',
    'public.get_my_sign()',
    'public.get_settings()',
    'public.is_admin()',
    'public.is_trainee(uuid, date)',
    'public.kdate(date)',
    'public.mark_noti_seen()',
    'public.my_notifications(integer)',
    'public.my_part()',
    'public.my_role()',
    'public.pin_changed()',
    'public.push_status()',
    'public.request_swap(bigint, uuid, bigint, text, text)',
    'public.set_my_approval_sign(text)',
    'public.set_setting(text, text)',
    'public.shift_start(text, date)',
    'public.sign_swap(bigint, boolean, text)',
    'public.staff_emp_nos()',
    'public.staff_name(uuid)',
    'public.test_push()',
    'public.test_push_to(uuid)',
    'public.withdraw_cancel_swap(bigint)',
    'public.outbox_blood_filter()',
    'public.swap_reason_required()',
    'public.trg_leave_no_past()',
    'public.trg_shift_blood_conflict()',
    'public.trg_swap_no_blood()'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- B. 이중 안전장치: 로그인 정보가 없거나(또는 비활성 직원이라 역할이 비어 있으면) 바로 거절
--    (NULL 비교 때문에 권한 검사가 통과되는 문제 차단. 정상 직원 동작은 같음)
create or replace function public.can_decide_cancel() returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select coalesce(my_role() = 'approver1'
      or (my_role() = 'writer' and not exists (select 1 from staff where role = 'approver1' and active)), false);
$function$;

-- 아래는 현재 함수 본문을 그대로 읽어 한두 줄만 고쳐 다시 만드는 방식 (본문 나머지는 그대로)
do $$
declare
  fn text; d text; d2 text;
  guard text := E'\nbegin\n  if auth.uid() is null then raise exception ''로그인이 필요합니다''; end if;\n';
begin
  foreach fn in array array[
    'public.decide_swap(bigint, boolean, text, text)',
    'public.cancel_swap(bigint)',
    'public.sign_swap(bigint, boolean, text)',
    'public.delete_leave(bigint)',
    'public.delete_event(bigint)'
  ] loop
    d := pg_get_functiondef(fn::regprocedure);
    if position('로그인이 필요합니다' in d) > 0 then continue; end if;  -- 이미 적용됨 (다시 실행해도 안전)
    d2 := regexp_replace(d, E'\nbegin\n', guard);            -- 첫 begin 뒤에 로그인 확인 한 줄
    if fn like 'public.decide_swap%' then
      d2 := replace(d2, 'role_ text := my_role();', 'role_ text := coalesce(my_role(), '''');');
    elsif fn like 'public.delete_event%' then
      d2 := replace(d2, 'select role into r from staff where id = auth.uid();',
                        'select role into r from staff where id = auth.uid(); r := coalesce(r, '''');');
    end if;
    if d2 = d or position('로그인이 필요합니다' in d2) = 0 then
      raise exception '수정 실패: %', fn;  -- 예상한 본문이 아니면 전체 취소
    end if;
    execute d2;
  end loop;
end $$;

-- C. 검색 경로 고정 (경고 2개)
alter function public.kdate(date) set search_path = public;
alter function public.swap_reason_required() set search_path = public;
