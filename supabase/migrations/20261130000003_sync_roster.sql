-- 프로그램 직원명단(기본 명단)을 앱 직원목록과 맞춤
-- p = [{emp, name, active}]  (사번 기준)
--  · 사번이 같은 직원: 이름이 바뀌었으면 앱 이름도 바꿈, 사용/미사용 상태를 프로그램과 맞춤
--  · 프로그램 명단에 없는 일반 직원(역할 '직원'): 앱에서 미사용 처리 (근무 기록은 남음)
--  · 관리자 역할(근무표작성자·부팀장·기사장)과 본인은 자동으로 미사용 처리하지 않음
create or replace function public.sync_roster(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record; n_ren int := 0; n_on int := 0; n_off int := 0;
  emps text[] := '{}';
begin
  if not is_admin() then raise exception '관리자만 사용할 수 있습니다'; end if;
  if p is null or jsonb_typeof(p) <> 'array' then return jsonb_build_object('skipped', true); end if;

  for r in select upper(trim(x->>'emp')) emp, trim(x->>'name') nm, coalesce((x->>'active')::boolean, true) act
             from jsonb_array_elements(p) x
            where coalesce(trim(x->>'emp'), '') <> '' and coalesce(trim(x->>'name'), '') <> '' loop
    emps := array_append(emps, r.emp);
    update staff set name = r.nm where upper(emp_no) = r.emp and name <> r.nm
       and not exists(select 1 from staff o where o.name = r.nm and upper(o.emp_no) <> r.emp);
    if found then n_ren := n_ren + 1; end if;
    if r.act then
      update staff set active = true where upper(emp_no) = r.emp and not active;
      if found then n_on := n_on + 1; end if;
    else
      update staff set active = false where upper(emp_no) = r.emp and active and role = 'staff' and id <> auth.uid();
      if found then n_off := n_off + 1; end if;
    end if;
  end loop;

  -- 명단이 비정상적으로 짧으면(오류 가능) 미사용 처리는 하지 않음
  if array_length(emps, 1) >= 5 then
    with off as (
      update staff set active = false
       where active and role = 'staff' and id <> auth.uid() and not (upper(emp_no) = any(emps))
      returning 1)
    select n_off + count(*) into n_off from off;
  end if;

  if n_ren + n_on + n_off > 0 then
    perform write_log('직원명단 연동', jsonb_build_object('renamed', n_ren, 'activated', n_on, 'deactivated', n_off));
  end if;
  return jsonb_build_object('renamed', n_ren, 'activated', n_on, 'deactivated', n_off);
end $$;
revoke all on function public.sync_roster(jsonb) from public, anon;
grant execute on function public.sync_roster(jsonb) to authenticated;
