-- 근무표 '앱에 발표' 때 직원 전체에게 발표 알림 1번
create or replace function public.announce_schedule(p_start date, p_end date)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception '관리자만 사용할 수 있습니다'; end if;
  insert into outbox(staff_id, title, body, url)
  select id, '근무표 발표',
         kdate(p_start) || ' ~ ' || kdate(p_end) || ' 근무표가 발표되었습니다. 앱에서 내 근무를 확인하세요.', './'
    from staff where active;
  get diagnostics n = row_count;
  perform write_log('근무표 발표', jsonb_build_object('start', p_start, 'end', p_end, 'notified', n));
  return n;
end $$;
revoke all on function public.announce_schedule(date, date) from public, anon;
grant execute on function public.announce_schedule(date, date) to authenticated;
