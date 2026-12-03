-- 관리자 화면: 직원별 알림 상태 (알림 받을 폰 등록 수, 병동채혈 보기, 마지막 알림 결과)
create or replace function public.admin_alert_status()
returns table(staff_id uuid, devices int, blood_view boolean, last_title text, last_at timestamptz, last_result text, last_sent boolean)
language sql stable security definer set search_path = public as $$
  select s.id,
         (select count(*)::int from push_subs p where p.staff_id = s.id),
         s.blood_view,
         o.title, o.created_at, o.result, o.sent_at is not null
    from staff s
    left join lateral (select title, created_at, result, sent_at from outbox where outbox.staff_id = s.id order by id desc limit 1) o on true
   where is_admin() and exists (select 1 from staff m where m.id = auth.uid() and m.role in ('writer', 'approver1'));
$$;
grant execute on function public.admin_alert_status() to authenticated;
