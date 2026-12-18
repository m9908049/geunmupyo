-- 날짜 팝업에서 같은 근무가 여러 번 바뀐 경로(A → B → C)를 모두 보여 주기
-- 사유·서명 없이 '누가 → 누구'만 돌려줌 (로그인한 직원 누구나)
create or replace function public.change_chain(p_from date, p_to date)
returns table(d date, t text, from_id uuid, to_id uuid, at timestamptz)
language sql stable security definer set search_path = public as $$
  select give_date, give_type, requester_id, target_id, coalesce(decided_at, created_at)
    from swap_requests
   where status = 'approved' and give_date between p_from and p_to and auth.uid() is not null
  union all
  select take_date, take_type, target_id, requester_id, coalesce(decided_at, created_at)
    from swap_requests
   where status = 'approved' and take_date between p_from and p_to and auth.uid() is not null
$$;
revoke execute on function public.change_chain(date, date) from public, anon;
grant execute on function public.change_chain(date, date) to authenticated;
