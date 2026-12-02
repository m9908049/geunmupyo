-- 개인정보: 사번은 관리자(와 본인)만, 오래된 기록 1년 지나면 정리, 잠금화면 알림은 짧게(내용은 앱 [최근 알림]에서)

-- 1) 사번 숨기기: staff 테이블에서 사번 칸은 읽기 권한 제외
revoke select on public.staff from authenticated, anon;
grant select (id, name, role, blood_order, active, created_at, must_change_pin, part, blood_view) on public.staff to authenticated;

create or replace function public.staff_emp_nos()
returns table(id uuid, emp_no text) language sql stable security definer set search_path = public as $$
  select s.id, s.emp_no from staff s where is_admin() or s.id = auth.uid();
$$;
grant execute on function public.staff_emp_nos() to authenticated;

-- 2) 내 알림 (앱 [최근 알림]) — 본인 것만, 최근 60일
create or replace function public.my_notifications(p_limit int default 30)
returns table(id bigint, title text, body text, created_at timestamptz) language sql stable security definer set search_path = public as $$
  select o.id, o.title, o.body, o.created_at from outbox o
   where o.staff_id = auth.uid() and o.created_at > now() - interval '60 days'
   order by o.id desc limit least(greatest(coalesce(p_limit, 30), 1), 100);
$$;
grant execute on function public.my_notifications(int) to authenticated;

-- 3) 1년 지난 기록 정리 (매일 새벽 3시 반, 한국시간)
create or replace function public.purge_old_records()
returns jsonb language plpgsql security definer set search_path = public as $$
declare a int; b int; c int;
begin
  delete from outbox where created_at < now() - interval '1 year'; get diagnostics a = row_count;
  delete from change_log where at < now() - interval '1 year'; get diagnostics b = row_count;
  delete from blood_noted where work_date < (now() - interval '1 year')::date; get diagnostics c = row_count;
  return jsonb_build_object('outbox', a, 'change_log', b, 'blood_noted', c);
end $$;
revoke execute on function public.purge_old_records() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule(jobname) from cron.job where jobname = 'geunmu-purge';
  perform cron.schedule('geunmu-purge', '30 18 * * *', 'select public.purge_old_records()');
exception when others then
  raise notice 'purge 예약 실패: %', sqlerrm;
end $$;
select public.purge_old_records();
