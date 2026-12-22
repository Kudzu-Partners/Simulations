-- A read-only call for .github/workflows/keepalive.yml, so the Free-plan project
-- isn't paused for inactivity. Returns how many simulations are in the public
-- catalog and nothing else; the tables themselves stay closed to anon.
create or replace function public.keepalive() returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$ select count(*)::integer from known_sims $$;

revoke all on function public.keepalive() from public, anon, authenticated;
grant execute on function public.keepalive() to anon;
