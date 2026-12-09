-- 일정: 파트 일정(같은 파트만 봄) / 진단검사의학과 일정(관리자·근무표작성자가 등록, 모든 직원이 봄)
create table if not exists public.events (
  id bigint generated always as identity primary key,
  scope text not null check (scope in ('part', 'dept')),
  part text,
  start_date date not null,
  end_date date not null,
  memo text not null,
  created_by uuid references public.staff(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists events_dates on public.events(start_date, end_date);
alter table public.events enable row level security;
grant select on public.events to authenticated;
grant all on public.events to service_role;
drop policy if exists events_read on public.events;
create policy events_read on public.events for select to authenticated using (
  scope = 'dept'
  or (scope = 'part' and (part = my_part()
      or exists (select 1 from staff s where s.id = auth.uid() and (s.role = 'approver2' or trim(coalesce(s.part, '')) = '기사장'))))
);

create or replace function public.add_event(p_scope text, p_start date, p_end date, p_memo text)
returns bigint language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r text; pt text; id_ bigint; today_k date := (now() at time zone 'Asia/Seoul')::date;
begin
  select role, trim(coalesce(part, '')) into r, pt from staff where id = me and active;
  if r is null then raise exception '등록된 직원만 일정을 넣을 수 있습니다'; end if;
  if coalesce(trim(p_memo), '') = '' then raise exception '일정 내용을 적어 주세요'; end if;
  if length(p_memo) > 200 then raise exception '일정 내용은 200자까지입니다'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception '기간을 확인해 주세요'; end if;
  if p_start < today_k then raise exception '지난 날짜로는 일정을 등록할 수 없습니다'; end if;
  if p_end - p_start > 92 then raise exception '한 번에 93일까지 등록할 수 있습니다'; end if;
  if p_scope = 'dept' then
    if r not in ('writer', 'approver1', 'approver2') then raise exception '진단검사의학과 일정은 관리자·근무표작성자만 등록할 수 있습니다'; end if;
    insert into events(scope, part, start_date, end_date, memo) values ('dept', null, p_start, p_end, trim(p_memo)) returning id into id_;
  elsif p_scope = 'part' then
    if pt = '' or pt = '기사장' then raise exception '소속 파트가 있어야 파트 일정을 등록할 수 있습니다'; end if;
    insert into events(scope, part, start_date, end_date, memo) values ('part', pt, p_start, p_end, trim(p_memo)) returning id into id_;
  else raise exception '일정 종류가 올바르지 않습니다'; end if;
  return id_;
end $$;
grant execute on function public.add_event(text, date, date, text) to authenticated;

create or replace function public.delete_event(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare e events%rowtype; r text;
begin
  select * into e from events where id = p_id;
  if not found then return; end if;
  select role into r from staff where id = auth.uid();
  if not (e.created_by = auth.uid() or r in ('writer', 'approver1') or (e.scope = 'dept' and r = 'approver2')) then
    raise exception '본인이 등록한 일정만 지울 수 있습니다';
  end if;
  delete from events where id = p_id;
end $$;
grant execute on function public.delete_event(bigint) to authenticated;
