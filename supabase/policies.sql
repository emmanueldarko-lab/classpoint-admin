-- CLASSPOINT Supabase Row Level Security
--
-- All application data is read and written through Vercel Functions using the
-- Postgres role supplied by DATABASE_URL. Browser clients use only the anon key
-- for the optional Realtime subscription. Direct PostgREST access to business
-- tables is therefore denied, which prevents RLS from ever being bypassed by a
-- frontend route change.
--
-- Run this once in the Supabase SQL editor after applying prisma/migrations.

do $$
declare
  t text;
begin
  for t in
    select table_name
    from information_schema.tables
    where table_schema = 'public'
      and table_type = 'BASE TABLE'
      and table_name not like '_prisma%'
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

-- The only table exposed to the browser is a non-sensitive live counter:
-- session id + present count. It contains no student identity, location,
-- attendance record or personal data.
grant select on table public."AttendanceLiveCount" to anon, authenticated;

drop policy if exists "live counters are readable" on public."AttendanceLiveCount";
create policy "live counters are readable"
  on public."AttendanceLiveCount"
  for select
  to anon, authenticated
  using (true);

-- Publish only the safe counter table for Realtime.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'AttendanceLiveCount'
  ) then
    alter publication supabase_realtime add table public."AttendanceLiveCount";
  end if;
end $$;
