-- 휴가 보기: 본인 · 같은 파트 · 기사장(관리자(기사장) 또는 소속파트 '기사장')만
drop policy if exists leaves_read on public.leaves;
drop policy if exists leaves_admin on public.leaves;   -- 예전 'for all' 정책은 관리자에게 모든 휴가 보기를 허용했으므로 쓰기 전용으로 나눔
create policy leaves_read on public.leaves for select to authenticated using (
  staff_id = auth.uid()
  or my_role() = 'approver2'
  or my_part() = '기사장'
  or (my_part() is not null and exists (select 1 from staff s where s.id = leaves.staff_id and nullif(trim(s.part), '') = my_part()))
);
create policy leaves_admin_ins on public.leaves for insert to authenticated with check (is_admin());
create policy leaves_admin_upd on public.leaves for update to authenticated using (is_admin()) with check (is_admin());
create policy leaves_admin_del on public.leaves for delete to authenticated using (is_admin());
