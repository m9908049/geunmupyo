-- 기존 근무표 프로그램의 근무변경(사전변경 제외)을 근무변경 목록에 승인 이력으로 넣기
alter table public.swap_requests alter column requester_sign drop not null;
alter table public.swap_requests add column if not exists source text;
alter table public.swap_requests add column if not exists legacy_id text unique;

-- p: [{id, date, duty, exclude, include, reason, createdAt}] (exclude/include = 이름)
create or replace function public.import_legacy_changes(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  x jsonb;
  ex uuid; inc uuid; sid bigint; ts timestamptz;
  added int := 0; skipped text[] := '{}';
begin
  if not is_admin() then raise exception '관리자만 사용할 수 있습니다'; end if;
  for x in select * from jsonb_array_elements(p) loop
    select id into ex from staff where name = x->>'exclude';
    select id into inc from staff where name = x->>'include';
    if ex is null or inc is null then
      skipped := skipped || ((x->>'date') || ' ' || (x->>'duty') || ' ' || coalesce(x->>'exclude','?') || '→' || coalesce(x->>'include','?'));
      continue;
    end if;
    select id into sid from shifts where work_date = (x->>'date')::date and shift_type = x->>'duty' and staff_id = inc limit 1;
    if sid is not null then
      update shifts set original_staff_id = coalesce(original_staff_id, ex) where id = sid;
    end if;
    ts := coalesce(nullif(x->>'createdAt','')::date::timestamptz, now());
    insert into swap_requests(requester_id, target_id, give_shift_id, give_date, give_type, reason, status,
                              created_at, target_signed_at, decided_at, decided_by, source, legacy_id)
    values (ex, inc, sid, (x->>'date')::date, x->>'duty', nullif(x->>'reason',''), 'approved',
            ts, ts, ts, auth.uid(), '기존 근무표 프로그램', x->>'id')
    on conflict (legacy_id) do nothing;
    if found then added := added + 1; end if;
  end loop;
  perform write_log('legacy_changes_import', jsonb_build_object('added', added));
  return jsonb_build_object('added', added, 'skipped', to_jsonb(skipped));
end $$;
revoke execute on function public.import_legacy_changes(jsonb) from public, anon;
grant execute on function public.import_legacy_changes(jsonb) to authenticated, service_role;
