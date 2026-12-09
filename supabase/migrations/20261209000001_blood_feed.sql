-- 외부 연동(다른 과·후배 앱): 날짜별 병동채혈자 명단만 읽기 전용으로 제공
-- 표를 직접 열지 않고, 비밀키가 맞을 때만 명단(날짜·순서·이름·대체여부)만 돌려주는 함수
insert into public.app_settings(key, value) values ('blood_feed_enabled', 'false') on conflict (key) do nothing;
insert into public.app_settings(key, value) values ('blood_feed_key', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (key) do nothing;

create or replace function public.blood_feed(p_key text, p_date date default null)
returns table(work_date date, ord int, name text, substitute boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  d date := coalesce(p_date, (now() at time zone 'Asia/Seoul')::date);
  today_k date := (now() at time zone 'Asia/Seoul')::date;
begin
  if coalesce((select value from app_settings where key = 'blood_feed_enabled'), 'false') <> 'true'
     or p_key is null or p_key <> (select value from app_settings where key = 'blood_feed_key') then
    raise exception '접근 권한이 없습니다' using errcode = '42501';
  end if;
  if d < today_k - 1 or d > today_k + 7 then raise exception '어제부터 7일 뒤까지만 조회할 수 있습니다'; end if;
  return query
    select s.work_date, (row_number() over (order by st.blood_order nulls last, st.name))::int, st.name,
           s.original_staff_id is not null and s.original_staff_id <> s.staff_id
      from shifts s join shift_types t on t.name = s.shift_type and t.is_blood
      join staff st on st.id = s.staff_id
     where s.work_date = d and blood_on()
     order by 2;
end $$;
revoke execute on function public.blood_feed(text, date) from public;
grant execute on function public.blood_feed(text, date) to anon, authenticated;

-- 관리자 화면용: 연동 켜기/끄기, 키 보기·새로 만들기
create or replace function public.blood_feed_admin(p_action text default 'get')
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from staff where id = auth.uid() and role in ('writer', 'approver1')) then
    raise exception '관리자만 할 수 있습니다';
  end if;
  if p_action = 'on' then update app_settings set value = 'true' where key = 'blood_feed_enabled';
  elsif p_action = 'off' then update app_settings set value = 'false' where key = 'blood_feed_enabled';
  elsif p_action = 'rotate' then update app_settings set value = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where key = 'blood_feed_key';
  end if;
  return jsonb_build_object(
    'enabled', (select value from app_settings where key = 'blood_feed_enabled') = 'true',
    'key', (select value from app_settings where key = 'blood_feed_key'));
end $$;
grant execute on function public.blood_feed_admin(text) to authenticated;
