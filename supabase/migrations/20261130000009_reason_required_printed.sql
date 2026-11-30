-- 1) 앱에서 하는 근무변경 신청은 사유 필수
create or replace function public.swap_reason_required() returns trigger
language plpgsql as $$
begin
  if new.source is null and coalesce(trim(new.reason), '') = '' then
    raise exception '당직 변경 사유를 입력하세요';
  end if;
  return new;
end $$;
drop trigger if exists swap_reason_required on public.swap_requests;
create trigger swap_reason_required before insert on public.swap_requests
  for each row execute function public.swap_reason_required();

-- 2) 당직 변경 신청서 출력 완료 표시
alter table public.swap_requests add column if not exists printed_at timestamptz;
alter table public.swap_requests add column if not exists printed_by uuid;

create or replace function public.mark_swaps_printed(p_ids bigint[], p_done boolean default true)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception '관리자만 사용할 수 있습니다'; end if;
  update swap_requests set printed_at = case when p_done then now() end, printed_by = case when p_done then auth.uid() end
   where id = any(p_ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.mark_swaps_printed(bigint[], boolean) from public, anon;
grant execute on function public.mark_swaps_printed(bigint[], boolean) to authenticated;
