-- Dagens bana samma för alla, och 🏆 för vunna dagens banor. Kör hela filen en gång i Supabase:
-- SQL Editor → New query → klistra in → Run. (Samma som slutet av schema.sql, utom rättningen av
-- 2026-12-22 längst ner, som bara görs här.)

-- ---------------------------------------------------------------- Dagens bana, sparad på servern
-- The first to open a Dagens bana lays it in the game and keeps it here; everyone after skis exactly that
-- course, whatever version of the game they have (a new version may lay courses differently).
create table if not exists public.daily_courses (
  course_id text primary key,
  map_id text not null,
  controls jsonb not null,
  exchanges integer[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint daily_id_shape check (course_id ~ '^dagens-(sprint|medel|lang)-\d{4}-\d{2}-\d{2}$')
);
alter table public.daily_courses enable row level security;
drop policy if exists "alla ser dagens banor" on public.daily_courses;
create policy "alla ser dagens banor" on public.daily_courses for select using (true);
grant select on public.daily_courses to anon, authenticated;

-- Keeps a newly laid Dagens bana unless one is kept already; returns the one kept.
create or replace function public.pin_daily(p_course text, p_map text, p_controls jsonb, p_exchanges integer[])
returns setof public.daily_courses
language plpgsql security definer set search_path = public as $$
begin
  if p_course !~ '^dagens-(sprint|medel|lang)-\d{4}-\d{2}-\d{2}$' then raise exception 'not a daily course'; end if;
  if substring(p_course from '\d{4}-\d{2}-\d{2}$')::date not between current_date - 1 and current_date + 1 then
    raise exception 'not today';
  end if;
  if p_map !~ '^[a-z0-9-]{3,100}$' then raise exception 'odd map'; end if;
  if jsonb_typeof(p_controls) <> 'array' or jsonb_array_length(p_controls) not between 3 and 60 then
    raise exception 'odd controls';
  end if;
  if coalesce(array_length(p_exchanges, 1), 0) > 5 then raise exception 'odd exchanges'; end if;
  insert into public.daily_courses (course_id, map_id, controls, exchanges)
  values (p_course, p_map, p_controls, coalesce(p_exchanges, '{}'))
  on conflict (course_id) do nothing;
  return query select * from public.daily_courses where course_id = p_course;
end $$;
revoke all on function public.pin_daily(text, text, jsonb, integer[]) from public;
grant execute on function public.pin_daily(text, text, jsonb, integer[]) to anon, authenticated;

-- ---------------------------------------------------------------- times only on the kept course
-- A finished race on Dagens bana: kept if it is the player's best there, and only if it was skied on the course
-- kept above (p_controls the same). Returns the place. The older submit_run without the controls is removed,
-- so an old version of the game, which may have laid another course, cannot send times.
drop function if exists public.submit_run(text, real, real[], integer[]);
create or replace function public.submit_run(p_course text, p_seconds real, p_splits real[], p_route integer[],
  p_controls jsonb)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not logged in'; end if;
  if p_course !~ '^dagens-(sprint|medel|lang)-\d{4}-\d{2}-\d{2}$' then raise exception 'not a topplista course'; end if;
  if not exists (select 1 from public.daily_courses where course_id = p_course and controls = p_controls) then
    raise exception 'other course';
  end if;
  if p_seconds < 60 or p_seconds > 6 * 3600 then raise exception 'odd time'; end if;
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

-- ---------------------------------------------------------------- 🏆 vunna dagens banor
-- Each finished day (Swedish time) gives one 🏆 to the fastest on that day's course (if two have the same
-- time, the one who skied it first). Most wins first.
create or replace function public.daily_wins() returns table (user_id uuid, username text, wins integer)
language sql stable security definer set search_path = public as $$
  with winners as (
    select distinct on (b.course_id) b.course_id, b.user_id
    from public.best_runs b
    where b.course_id ~ '^dagens-(sprint|medel|lang)-\d{4}-\d{2}-\d{2}$'
      and substring(b.course_id from '\d{4}-\d{2}-\d{2}$')::date < (now() at time zone 'Europe/Stockholm')::date
    order by b.course_id, b.seconds, b.created_at
  )
  select w.user_id, p.username, count(*)::integer
  from winners w join public.profiles p on p.id = w.user_id
  group by w.user_id, p.username
  order by 3 desc, 2;
$$;
revoke all on function public.daily_wins() from public;
grant execute on function public.daily_wins() to anon, authenticated;

-- ---------------------------------------------------------------- rättning av Dagens bana 2026-12-22
-- Den dagen fick spelarna olika banor (olika versioner av spelet). Banan blir den som hmer17 åkte, och tiden
-- från Elias, som åkte en annan bana, tas bort så att Elias kan åka om.
insert into public.daily_courses (course_id, map_id, controls, exchanges)
values ('dagens-medel-2026-12-22', 'svenska-2026-d21-medel-2026-01-31',
  '[[486,1388],[370,1512],[534,1524],[387,1701],[185,1674],[381,1356],[601,1242],[446,915],[657,591],[1113,393],[1419,644],[749.5,863],[545,976],[816,1468.5],[693,1473]]',
  '{}')
on conflict (course_id) do update set map_id = excluded.map_id, controls = excluded.controls,
  exchanges = excluded.exchanges;
delete from public.best_runs
where course_id = 'dagens-medel-2026-12-22'
  and user_id = (select id from public.profiles where username = 'Elias');
