-- 직원 권한에 '부팀장'(파트 소속, 승인 권한 없음) 추가
alter table public.staff drop constraint if exists staff_role_check;
alter table public.staff add constraint staff_role_check check (role in ('staff','leader','writer','approver1','approver2'));
