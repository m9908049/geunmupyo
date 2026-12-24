-- 휴가를 기간으로 등록하면 알림은 한 번만 (날짜마다 따로 보내지 않음)
-- 날짜마다 add_leave 를 그대로 돌린 뒤, 그 과정에서 만든 날짜별 알림을 지우고 사람마다 한 번씩 묶어 보냄
create or replace function public.add_leaves(p_dates date[], p_kind text, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  nm text;
  d date;
  had_blood boolean;
  ok date[] := '{}';
  fail jsonb := '[]'::jsonb;
  no_sub date[] := '{}';
  lv record;
  subs text := '';
  dropped text := '';
  nosub_txt text := '';
  rng text;
  body text;
  r record;
  pm boolean := coalesce(trim(p_kind), '') in ('오후반차', '반차(오후)');
begin
  if me is null then raise exception '로그인이 필요합니다'; end if;
  if p_dates is null or array_length(p_dates, 1) is null then raise exception '등록할 날짜가 없습니다'; end if;
  if array_length(p_dates, 1) > 31 then raise exception '한 번에 31일까지 등록할 수 있습니다'; end if;
  nm := staff_name(me);

  foreach d in array (select array_agg(x order by x) from (select distinct unnest(p_dates) x) t) loop
    had_blood := exists (select 1 from shifts s join shift_types t on t.name = s.shift_type
                          where s.staff_id = me and s.work_date = d and t.is_blood);
    begin
      perform add_leave(d, p_kind, p_note, null);
      ok := ok || d;
      if had_blood and not pm and blood_on() and not is_trainee(me, d)
         and exists (select 1 from leaves l where l.staff_id = me and l.leave_date = d and l.sub_staff_id is null and not coalesce(l.blood_dropped, false)) then
        no_sub := no_sub || d;
      end if;
    exception when others then
      fail := fail || jsonb_build_object('date', d, 'msg', sqlerrm);
    end;
  end loop;

  -- 날짜마다 만들어진 알림은 지우고 한 번으로 묶음 (같은 트랜잭션에서 방금 만든 것만)
  delete from outbox where created_at = now() and sent_at is null
     and title in ('휴가 등록 완료', '휴가·병동채혈', '휴가·병동채혈 대체', '병동채혈 대체 근무', '병동채혈 대체자 없음');

  if array_length(ok, 1) is null then
    return jsonb_build_object('ok', '[]'::jsonb, 'fail', fail);
  end if;

  rng := case when array_length(ok, 1) = 1 then kdate(ok[1])
              else kdate(ok[1]) || ' ~ ' || kdate(ok[array_length(ok, 1)]) || ' (' || array_length(ok, 1) || '일)' end;

  -- 대체자별 날짜 / 대체 없이 줄인 날짜
  for r in select l.sub_staff_id sid, string_agg(kdate(l.leave_date), ', ' order by l.leave_date) ds
             from leaves l where l.staff_id = me and l.leave_date = any(ok) and l.sub_staff_id is not null group by l.sub_staff_id loop
    perform notify(r.sid, '병동채혈 대체 근무', nm || '님 휴가로 ' || r.ds || ' 병동채혈 근무입니다.', './');
    subs := subs || case when subs = '' then '' else ' / ' end || staff_name(r.sid) || ' ' || r.ds;
  end loop;
  select coalesce(string_agg(kdate(l.leave_date), ', ' order by l.leave_date), '') into dropped
    from leaves l where l.staff_id = me and l.leave_date = any(ok) and coalesce(l.blood_dropped, false);
  if array_length(no_sub, 1) is not null then
    select string_agg(kdate(x), ', ' order by x) into nosub_txt from unnest(no_sub) x;
  end if;

  body := rng || ' 휴가가 등록되었습니다.';
  if subs <> '' then body := body || ' 병동채혈 대체: ' || subs || '.'; end if;
  if dropped <> '' then body := body || ' 대체 없이 1명 줄임: ' || dropped || '.'; end if;
  perform notify(me, '휴가 등록 완료', body, './');

  if subs <> '' or dropped <> '' or nosub_txt <> '' then
    perform notify_admins(case when nosub_txt <> '' then '병동채혈 대체자 없음' else '휴가·병동채혈 대체' end,
      nm || ' 휴가 ' || rng
      || case when subs <> '' then ' → 대체: ' || subs else '' end
      || case when dropped <> '' then ' · 대체 없이 1명 줄임: ' || dropped else '' end
      || case when nosub_txt <> '' then ' · 대체자 없음(지정 필요): ' || nosub_txt else '' end,
      case when nosub_txt <> '' then './#admin' else './' end);
  end if;

  return jsonb_build_object('ok', to_jsonb(ok), 'fail', fail);
end $$;
revoke execute on function public.add_leaves(date[], text, text) from public, anon;
grant execute on function public.add_leaves(date[], text, text) to authenticated;
