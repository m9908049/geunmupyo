-- 2차(최종) 승인은 기사장이 있으면 항상 기사장 (알림 켜짐 여부와 상관없이)
-- decide_swap·앱이 이 함수로 2차 단계 여부를 판단함
create or replace function public.approver2_alert_on()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from staff s where s.role = 'approver2' and s.active);
$$;
grant execute on function public.approver2_alert_on() to authenticated;
