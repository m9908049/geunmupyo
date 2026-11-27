-- 기존 근무표 프로그램(KUMC 근무표 통합관리 v2.2)의 근무 코드 반영
alter table public.shift_types
  add column if not exists description text,
  add column if not exists weekend_start_time time,
  add column if not exists weekend_hours numeric(4,1);

-- 임시로 넣었던 기본 유형 정리 (사용 중이면 남겨둠)
delete from public.shift_types t
 where t.name in ('야간','주말주간','주말야간')
   and not exists (select 1 from public.shifts s where s.shift_type = t.name);
update public.shift_types set name = '병동채혈', description = '평일 병동채혈', sort = 90
 where name = '채혈' and not exists (select 1 from public.shift_types where name = '병동채혈');

insert into public.shift_types(name, description, start_time, hours, weekend_start_time, weekend_hours, color, sort, is_blood) values
  ('N1', '응급검사실 야간',            '17:30', 14, '19:30', 12, '#3C3489', 1, false),
  ('N2', '응급검사실 야간',            '17:30', 14, '19:30', 12, '#534AB7', 2, false),
  ('A',  '토 응급검사실 오후',          '08:30', 11, null, null, '#993C1D', 10, false),
  ('B1', '토 응급검사실 오후',          '08:30', 11, null, null, '#993C1D', 11, false),
  ('B2', '토 응급검사실 오후',          '08:30', 11, null, null, '#993C1D', 12, false),
  ('C1', '토 응급검사실 오전',          '08:30', 4.5, null, null, '#D85A30', 13, false),
  ('C2', '토 응급검사실 오전',          '08:30', 4.5, null, null, '#D85A30', 14, false),
  ('P',  '토 응급검사실 오전',          '08:30', 4.5, null, null, '#D85A30', 15, false),
  ('G',  '토 외래검사실 오전',          '07:00', 6, null, null, '#0F6E56', 20, false),
  ('I1', '토 외래검사실 오전',          '07:00', 6, null, null, '#0F6E56', 21, false),
  ('I2', '토 외래검사실 오전',          '07:00', 6, null, null, '#0F6E56', 22, false),
  ('K',  '토 미생물',                   '08:30', 4.5, null, null, '#3B6D11', 30, false),
  ('L',  '토 미생물',                   '08:30', 4.5, null, null, '#3B6D11', 31, false),
  ('F1', '일·휴일 응급검사실 오후',     '08:30', 11, null, null, '#854F0B', 40, false),
  ('F2', '일·휴일 응급검사실 오후',     '08:30', 11, null, null, '#854F0B', 41, false),
  ('H',  '일·휴일 응급검사실 오후',     '08:30', 11, null, null, '#854F0B', 42, false)
on conflict (name) do nothing;

-- 토·일이면 주말 시작시각/시간 사용
create or replace function public.shift_start(p_type text, p_date date)
returns time language sql stable security definer set search_path = public as $$
  select case when extract(dow from p_date) in (0,6) and weekend_start_time is not null then weekend_start_time else start_time end
    from shift_types where name = p_type;
$$;

create or replace function public.queue_reminders(p_kind text)
returns int language plpgsql security definer set search_path = public as $$
declare
  d date := (now() at time zone 'Asia/Seoul')::date + 1;
  n int;
begin
  insert into outbox(staff_id, title, body, url)
  select s.staff_id,
         case when p_kind = 'blood' then '내일 병동채혈' else '내일 근무 알림' end,
         kdate(d) || ' ' || string_agg(s.shift_type || coalesce(' ' || to_char(shift_start(s.shift_type, d),'HH24:MI'), ''), ', ' order by t.sort) || ' 근무가 있습니다.',
         './'
    from shifts s join shift_types t on t.name = s.shift_type
   where s.work_date = d and (case when p_kind = 'blood' then t.is_blood else not t.is_blood end)
   group by s.staff_id;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.queue_reminders(text) from public, anon, authenticated;
