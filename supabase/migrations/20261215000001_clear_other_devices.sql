-- 한 기기에서 앱을 열어 알림을 확인하면, 내 다른 기기(폰·PC)의 앱 아이콘 숫자와 남은 알림도 지우기
create table if not exists public.push_clear (
  id bigserial primary key,
  staff_id uuid not null references public.staff(id) on delete cascade,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  result text
);
alter table public.push_clear enable row level security;
grant all on public.push_clear to service_role;
grant usage, select on sequence public.push_clear_id_seq to service_role;

create or replace function public.mark_noti_seen()
returns void language plpgsql security definer set search_path = public as $$
declare had int;
begin
  if auth.uid() is null then return; end if;
  -- 마지막 확인 뒤 보낸 알림이 있었을 때만 다른 기기 지우기 신호 (불필요한 신호 줄이기)
  select count(*) into had from outbox o join staff s on s.id = o.staff_id
   where o.staff_id = auth.uid() and o.created_at > s.noti_seen_at and o.sent_at is not null;
  update staff set noti_seen_at = now() where id = auth.uid();
  if had > 0 and exists (select 1 from push_subs where staff_id = auth.uid() and endpoint not like '%push.apple.com%') then
    insert into push_clear(staff_id) values (auth.uid());
    perform call_dispatch();
  end if;
end $$;
grant execute on function public.mark_noti_seen() to authenticated;

create or replace function public.call_dispatch()
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  u text;
  k text;
begin
  if not exists(select 1 from outbox where sent_at is null)
     and not exists(select 1 from push_clear where sent_at is null) then return; end if;
  select value into u from app_settings where key = 'functions_url';
  select value into k from app_settings where key = 'anon_key';
  if u is null then return; end if;
  perform net.http_post(
    url := u || '/dispatch',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || coalesce(k,''),'apikey', coalesce(k,'')),
    body := '{}'::jsonb
  );
end $$;
revoke execute on function public.call_dispatch() from public, anon, authenticated;

-- 지우기 신호 기록은 7일 뒤 정리
create or replace function public.purge_old_records()
returns jsonb language plpgsql security definer set search_path = public as $$
declare a int; b int; c int; d int;
begin
  delete from outbox where created_at < now() - interval '1 year'; get diagnostics a = row_count;
  delete from change_log where at < now() - interval '1 year'; get diagnostics b = row_count;
  delete from blood_noted where work_date < (now() - interval '1 year')::date; get diagnostics c = row_count;
  delete from push_clear where created_at < now() - interval '7 days'; get diagnostics d = row_count;
  return jsonb_build_object('outbox', a, 'change_log', b, 'blood_noted', c, 'push_clear', d);
end $$;
