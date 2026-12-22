-- Tävla: en topplista för varje riktig bana, och 🥇 för varje bana man leder. Kör hela filen i Supabase, efter
-- dagens.sql: SQL Editor → New query → klistra in → Run. Det går att köra den flera gånger.

-- A finished race for a topplista: kept if it is the player's best there. Returns the place.
--  - Dagens bana (dagens-…): only on the course kept in daily_courses (p_controls the same).
--  - A real course (Tävla in Spela själv, its id as in the game, such as svenska-2026-h21-sprint-2026-11-29):
--    any time that looks right. New courses on chance (slump-…) have no topplista.
create or replace function public.submit_run(p_course text, p_seconds real, p_splits real[], p_route integer[],
  p_controls jsonb)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not logged in'; end if;
  if p_course ~ '^dagens-(sprint|medel|lang)-\d{4}-\d{2}-\d{2}$' then
    if not exists (select 1 from public.daily_courses where course_id = p_course and controls = p_controls) then
      raise exception 'other course';
    end if;
  elsif p_course ~ '^(dagens|slump)-' or p_course !~ '^[a-z0-9-]{5,100}$' then
    raise exception 'not a topplista course';
  end if;
  if p_seconds < 30 or p_seconds > 6 * 3600 then raise exception 'odd time'; end if;
  if coalesce(array_length(p_route, 1), 0) > 100000 or coalesce(array_length(p_splits, 1), 0) > 60 then
    raise exception 'too long';
  end if;
  insert into public.best_runs (user_id, course_id, seconds, splits, route)
  values (me, p_course, p_seconds, p_splits, p_route)
  on conflict (user_id, course_id) do update
    set seconds = excluded.seconds, splits = excluded.splits, route = excluded.route, created_at = now()
    where excluded.seconds < best_runs.seconds;
  return (select count(*) + 1 from public.best_runs b, public.best_runs mine
          where mine.user_id = me and mine.course_id = p_course
            and b.course_id = p_course and b.seconds < mine.seconds);
end $$;
revoke all on function public.submit_run(text, real, real[], integer[], jsonb) from public, anon;
grant execute on function public.submit_run(text, real, real[], integer[], jsonb) to authenticated;

-- 🥇 Banrekord: who has the fastest time on each real course (Tävla), if two the same the one who skied it first.
-- Each course one leads is a 🥇, shown on the topplistor and in the profile.
create or replace function public.course_leaders()
returns table (course_id text, user_id uuid, username text, seconds real)
language sql stable security definer set search_path = public as $$
  select distinct on (b.course_id) b.course_id, b.user_id, p.username, b.seconds
  from public.best_runs b join public.profiles p on p.id = b.user_id
  where b.course_id !~ '^(dagens|slump)-'
  order by b.course_id, b.seconds, b.created_at;
$$;
revoke all on function public.course_leaders() from public;
grant execute on function public.course_leaders() to anon, authenticated;
