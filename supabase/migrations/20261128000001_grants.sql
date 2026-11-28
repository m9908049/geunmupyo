-- 새 Supabase 프로젝트는 테이블 권한을 자동으로 주지 않으므로 명시적으로 부여 (실제 접근 범위는 RLS가 제한)
grant usage on schema public to anon, authenticated, service_role;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

grant execute on function
  public.is_admin(), public.staff_name(uuid), public.kdate(date), public.shift_start(text, date),
  public.request_swap(bigint, uuid, bigint, text, text), public.sign_swap(bigint, boolean, text),
  public.cancel_swap(bigint), public.decide_swap(bigint, boolean, text),
  public.add_leave(date, text, text, uuid), public.delete_leave(bigint),
  public.get_ics_token(), public.test_push(), public.pin_changed()
to authenticated;

-- 앞으로 추가되는 테이블에도 같은 권한
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
