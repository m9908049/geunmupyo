-- 기존 구글 앱에서 11/26 14:37에 등록됐지만 PC 프로그램 저장본(11/26 09:33)에 반영되지 않았던 맞교환 1건
-- 12/5(토) C2 ↔ 12/12(토) C1  (승인 이력 + 근무표 반영, 한 번만 실행)
do $$
declare
  g public.shifts;
  t public.shifts;
begin
  if exists (select 1 from public.swap_requests where legacy_id = 'G26112614375741') then return; end if;
  select * into g from public.shifts where work_date = '2026-12-05' and shift_type = 'C2' order by id limit 1;
  select * into t from public.shifts where work_date = '2026-12-12' and shift_type = 'C1' order by id limit 1;
  if g.id is null or t.id is null or g.staff_id = t.staff_id then return; end if;

  insert into public.swap_requests(requester_id, target_id, give_shift_id, give_date, give_type,
      take_shift_id, take_date, take_type, reason, status, created_at, target_signed_at, decided_at, legacy_id)
  values (g.staff_id, t.staff_id, g.id, g.work_date, g.shift_type, t.id, t.work_date, t.shift_type,
      '맞교환 (기존 근무·휴가 앱 11/26 등록분)', 'approved',
      '2026-11-26 14:37+09', '2026-11-26 14:37+09', '2026-11-26 14:37+09', 'G26112614375741');

  update public.shifts set staff_id = t.staff_id, original_staff_id = g.staff_id, updated_at = now() where id = g.id;
  update public.shifts set staff_id = g.staff_id, original_staff_id = t.staff_id, updated_at = now() where id = t.id;
end $$;
