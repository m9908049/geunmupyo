-- 소속파트: 프로그램 직원명단에서 입력 → 앱 연동
alter table public.staff add column if not exists part text;

create or replace function public.my_part() returns text
language sql stable security definer set search_path = public as $$
  select nullif(trim(part), '') from staff where id = auth.uid();
$$;
grant execute on function public.my_part() to authenticated;

-- 휴가는 본인·같은 파트·관리자(근무표작성자·부팀장·기사장)에게만 보임
drop policy if exists leaves_read on public.leaves;
create policy leaves_read on public.leaves for select to authenticated using (
  staff_id = auth.uid()
  or is_admin()
  or (my_part() is not null and exists (select 1 from staff s where s.id = leaves.staff_id and nullif(trim(s.part), '') = my_part()))
);

-- 프로그램 직원명단 → 앱: 파트도 함께
create or replace function public.sync_roster_parts(p jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  if not is_admin() then raise exception '관리자만 사용할 수 있습니다'; end if;
  for r in select upper(trim(x->>'emp')) emp, nullif(trim(x->>'part'), '') part
             from jsonb_array_elements(coalesce(p, '[]'::jsonb)) x
            where coalesce(trim(x->>'emp'), '') <> '' loop
    update staff set part = r.part where upper(emp_no) = r.emp and coalesce(part, '') is distinct from coalesce(r.part, '');
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.sync_roster_parts(jsonb) from public, anon;
grant execute on function public.sync_roster_parts(jsonb) to authenticated;
