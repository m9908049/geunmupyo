-- 외부 대시보드(다른 부서) 읽기 전용 조회 함수 — blood_feed와 같은 연동 키(p_key)·연동 켜기 설정 사용
-- 개인정보 기본값: 사번은 내보내지 않음. 휴가와 파트 일정은 '공개 파트'(기본: 혈액검사실)만 내보냄.
insert into public.app_settings(key, value) values ('dashboard_parts', '혈액검사실') on conflict (key) do nothing;

-- 공통: 연동 키 확인 + 날짜 범위 확인 (최대 100일, 1년 전 ~ 1년 뒤)
create or replace function public._dash_check(p_key text, p_start date, p_end date)
returns void language plpgsql stable security definer set search_path = public as $$
declare today_k date := (now() at time zone 'Asia/Seoul')::date;
begin
  if coalesce((select value from app_settings where key = 'blood_feed_enabled'), 'false') <> 'true'
     or p_key is null or p_key <> (select value from app_settings where key = 'blood_feed_key') then
    raise exception '접근 권한이 없습니다' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'p_start_date, p_end_date를 확인해 주세요'; end if;
  if p_end - p_start > 100 then raise exception '한 번에 100일까지 조회할 수 있습니다'; end if;
  if p_start < today_k - 366 or p_end > today_k + 366 then raise exception '1년 전부터 1년 뒤까지만 조회할 수 있습니다'; end if;
end $$;
revoke execute on function public._dash_check(text, date, date) from public, anon, authenticated;

create or replace function public._dash_parts()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array(select trim(x) from unnest(string_to_array((select value from app_settings where key = 'dashboard_parts'), ',')) x where trim(x) <> ''), '{}');
$$;
revoke execute on function public._dash_parts() from public, anon, authenticated;

-- 1) 근무표: 야간·주말·병동채혈 근무 + 야간 다음날 오프 + 휴가(공개 파트만)
create or replace function public.dashboard_schedules(p_key text, p_start_date date, p_end_date date, p_names text[] default null, p_part text default null)
returns table(work_date date, row_type text, name text, part text, shift_code text, shift_desc text, start_time text, hours numeric,
              is_blood boolean, is_substitute boolean, original_name text, leave_kind text, note text)
language plpgsql stable security definer set search_path = public as $$
declare pub text[];
begin
  perform _dash_check(p_key, p_start_date, p_end_date);
  pub := _dash_parts();
  return query
  with st as (
    select s.id, s.name, nullif(trim(coalesce(s.part, '')), '') as part from staff s
     where s.active and (p_names is null or s.name = any(p_names)) and (p_part is null or trim(coalesce(s.part, '')) = p_part)
  ),
  sh as (
    select x.work_date, 'shift'::text rt, st.name, st.part, x.shift_type code, t.description descr,
           to_char(case when extract(dow from x.work_date) in (0, 6) and t.weekend_start_time is not null then t.weekend_start_time else t.start_time end, 'HH24:MI') stime,
           case when extract(dow from x.work_date) in (0, 6) and t.weekend_hours is not null then t.weekend_hours else t.hours end hrs,
           t.is_blood, (x.original_staff_id is not null and x.original_staff_id <> x.staff_id) sub,
           (select o.name from staff o where o.id = x.original_staff_id and x.original_staff_id <> x.staff_id) orig,
           null::text lk, null::text nt
      from shifts x join st on st.id = x.staff_id join shift_types t on t.name = x.shift_type
     where x.work_date between p_start_date and p_end_date
  ),
  off as (
    select (x.work_date + 1) d, 'off'::text rt, st.name, st.part, '오프'::text code, '야간 다음날 오프'::text descr,
           null::text stime, 0::numeric hrs, false, false, null::text, null::text, null::text
      from shifts x join st on st.id = x.staff_id join shift_types t on t.name = x.shift_type
     where x.work_date between p_start_date - 1 and p_end_date - 1 and not t.is_blood and t.start_time >= time '15:00'
  ),
  lv as (
    select l.leave_date, 'leave'::text rt, st.name, st.part, null::text code, null::text descr, null::text stime, null::numeric hrs,
           false, false, null::text,
           case l.kind when '오전반차' then '반차(오전)' when '반차(오전)' then '반차(오전)' when '오후반차' then '반차(오후)' when '반차(오후)' then '반차(오후)' when '연차' then '연차' else '휴가' end,
           null::text
      from leaves l join st on st.id = l.staff_id
     where l.leave_date between p_start_date and p_end_date and st.part = any(pub)
  )
  select * from sh union all select * from off union all select * from lv
  order by 1, 2 desc, 3;
end $$;

-- 2) 일정: 진단검사의학과 일정(항상) + 파트 일정(p_part가 공개 파트일 때만)
create or replace function public.dashboard_events(p_key text, p_start_date date, p_end_date date, p_part text default null)
returns table(id bigint, start_date date, end_date date, category text, part text, title text, content text, author text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _dash_check(p_key, p_start_date, p_end_date);
  return query
  select e.id, e.start_date, e.end_date,
         case e.scope when 'dept' then '진단검사의학과' else '파트' end, e.part, e.memo, e.memo,
         (select s.name from staff s where s.id = e.created_by), e.created_at
    from events e
   where e.start_date <= p_end_date and e.end_date >= p_start_date
     and (e.scope = 'dept' or (p_part is not null and e.scope = 'part' and e.part = p_part and p_part = any(_dash_parts())))
   order by e.start_date, e.scope, e.id;
end $$;

-- 3) 직원 명단 (사번 제외)
create or replace function public.dashboard_staff(p_key text, p_part text default null)
returns table(name text, part text, blood_order int, in_blood_group boolean)
language plpgsql stable security definer set search_path = public as $$
declare today_k date := (now() at time zone 'Asia/Seoul')::date;
begin
  perform _dash_check(p_key, today_k, today_k);
  return query
  select s.name, nullif(trim(coalesce(s.part, '')), ''), s.blood_order, s.blood_order is not null
    from staff s where s.active and coalesce(s.role, '') <> 'approver2'
     and (p_part is null or trim(coalesce(s.part, '')) = p_part)
   order by nullif(trim(coalesce(s.part, '')), '') nulls last, s.name;
end $$;

-- 4) 병동채혈 배정 (기간): 날짜·순서·이름·대체 여부·원래 채혈자·그날 필요 인원
create or replace function public.dashboard_blood(p_key text, p_start_date date, p_end_date date)
returns table(work_date date, ord int, name text, substitute boolean, original_name text, need int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _dash_check(p_key, p_start_date, p_end_date);
  return query
  select x.work_date, (row_number() over (partition by x.work_date order by st.blood_order nulls last, st.name))::int, st.name,
         (x.original_staff_id is not null and x.original_staff_id <> x.staff_id),
         (select o.name from staff o where o.id = x.original_staff_id and x.original_staff_id <> x.staff_id),
         (select n.need from blood_need n where n.work_date = x.work_date)
    from shifts x join shift_types t on t.name = x.shift_type and t.is_blood join staff st on st.id = x.staff_id
   where x.work_date between p_start_date and p_end_date and blood_on()
   order by 1, 2;
end $$;

revoke execute on function public.dashboard_schedules(text, date, date, text[], text) from public;
revoke execute on function public.dashboard_events(text, date, date, text) from public;
revoke execute on function public.dashboard_staff(text, text) from public;
revoke execute on function public.dashboard_blood(text, date, date) from public;
grant execute on function public.dashboard_schedules(text, date, date, text[], text) to anon, authenticated;
grant execute on function public.dashboard_events(text, date, date, text) to anon, authenticated;
grant execute on function public.dashboard_staff(text, text) to anon, authenticated;
grant execute on function public.dashboard_blood(text, date, date) to anon, authenticated;

-- 관리자 화면: 공개 파트 보기·바꾸기
create or replace function public.blood_feed_admin(p_action text default 'get', p_value text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from staff where id = auth.uid() and role in ('writer', 'approver1')) then
    raise exception '관리자만 할 수 있습니다';
  end if;
  if p_action = 'on' then update app_settings set value = 'true' where key = 'blood_feed_enabled';
  elsif p_action = 'off' then update app_settings set value = 'false' where key = 'blood_feed_enabled';
  elsif p_action = 'rotate' then update app_settings set value = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where key = 'blood_feed_key';
  elsif p_action = 'parts' then
    insert into app_settings(key, value) values ('dashboard_parts', coalesce(p_value, '')) on conflict (key) do update set value = excluded.value;
  end if;
  return jsonb_build_object(
    'enabled', (select value from app_settings where key = 'blood_feed_enabled') = 'true',
    'key', (select value from app_settings where key = 'blood_feed_key'),
    'parts', coalesce((select value from app_settings where key = 'dashboard_parts'), ''));
end $$;
drop function if exists public.blood_feed_admin(text);
grant execute on function public.blood_feed_admin(text, text) to authenticated;
