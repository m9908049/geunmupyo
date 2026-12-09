-- 지난 날짜로는 휴가 등록·근무변경 신청 불가 (오늘부터)
create or replace function public.trg_leave_no_past()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- 앱에서 등록하는 휴가(로그인한 사용자)만 검사. 프로그램 게시·서버 작업은 그대로
  if auth.uid() is not null and new.prog_id is null and new.leave_date < (now() at time zone 'Asia/Seoul')::date then
    raise exception '지난 날짜(%)로는 휴가를 등록할 수 없습니다', kdate(new.leave_date);
  end if;
  return new;
end $$;
drop trigger if exists leave_no_past on public.leaves;
create trigger leave_no_past before insert on public.leaves for each row execute function public.trg_leave_no_past();

create or replace function public.trg_swap_no_blood()
returns trigger language plpgsql security definer set search_path = public as $$
declare today_k date := (now() at time zone 'Asia/Seoul')::date;
begin
  if new.source is null then
    if exists (select 1 from shift_types t where t.name = new.give_type and t.is_blood)
       or exists (select 1 from shift_types t where t.name = new.take_type and t.is_blood) then
      raise exception '병동채혈은 근무변경할 수 없습니다 (휴가를 등록하면 다음 순번이 자동으로 대체합니다)';
    end if;
    if new.give_date < today_k or (new.take_date is not null and new.take_date < today_k) then
      raise exception '지난 날짜 근무는 변경할 수 없습니다';
    end if;
  end if;
  return new;
end $$;
