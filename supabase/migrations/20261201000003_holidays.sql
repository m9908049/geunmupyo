-- 공휴일: 프로그램 [05 휴일]에 등록된 날짜를 앱으로 (달력에 일요일 색)
create table if not exists public.holidays (day date primary key);
alter table public.holidays enable row level security;
drop policy if exists holidays_read on public.holidays;
create policy holidays_read on public.holidays for select to authenticated using (true);
grant select on public.holidays to authenticated;
grant all on public.holidays to service_role;

create or replace function public.sync_holidays(p jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception '관리자만 사용할 수 있습니다'; end if;
  if p is null or jsonb_typeof(p) <> 'array' then return 0; end if;
  delete from holidays;
  insert into holidays(day)
  select distinct (x #>> '{}')::date from jsonb_array_elements(p) x
   where (x #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.sync_holidays(jsonb) from public, anon;
grant execute on function public.sync_holidays(jsonb) to authenticated;
