-- 관리자(기사장)의 휴가는 모든 직원이 볼 수 있게 (다른 사람 휴가는 지금처럼 같은 파트만)
drop policy if exists leaves_read on public.leaves;
create policy leaves_read on public.leaves for select to authenticated using (
  staff_id = auth.uid()
  or my_role() = 'approver2'
  or my_part() = '기사장'
  or exists (select 1 from staff s where s.id = leaves.staff_id and s.role = 'approver2')
  or (my_part() is not null and exists (
        select 1 from staff s where s.id = leaves.staff_id and nullif(trim(s.part), '') = my_part()))
);
