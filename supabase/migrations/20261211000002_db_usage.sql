-- 관리자 화면: 서버 데이터베이스 사용량 (무료 한도 500MB 대비)
create or replace function public.admin_db_usage()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from staff where id = auth.uid() and role in ('writer', 'approver1')) then
    raise exception '관리자만 볼 수 있습니다';
  end if;
  return jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'tables', (select coalesce(jsonb_agg(jsonb_build_object('name', relname, 'bytes', b, 'rows', n) order by b desc), '[]'::jsonb)
                 from (select c.relname, pg_total_relation_size(c.oid) b, c.reltuples::bigint n
                         from pg_class c join pg_namespace s on s.oid = c.relnamespace
                        where s.nspname = 'public' and c.relkind = 'r'
                        order by pg_total_relation_size(c.oid) desc limit 8) t));
end $$;
grant execute on function public.admin_db_usage() to authenticated;
