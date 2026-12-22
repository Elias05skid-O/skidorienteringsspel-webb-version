-- Konton, vänner och topplistan för Elias skidorienteringsspel. Kör hela filen en gång i Supabase:
-- SQL Editor → New query → klistra in → Run. Se README.md i samma mapp.
--
-- Alla får läsa topplistan och namnen. Var och en får bara ändra sitt eget: sina vänförfrågningar och sina
-- tider, och tider bara genom submit_run, som kollar dem.

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text not null,
  created_at timestamptz not null default now(),
  constraint username_shape check (username ~ '^[A-Za-z0-9ÅÄÖåäöÆØæøÜüÉé_ -]{3,20}$')
);
create unique index if not exists profiles_username_lower on public.profiles (lower(username));

create table if not exists public.friendships (
  requester uuid not null references public.profiles on delete cascade,
  addressee uuid not null references public.profiles on delete cascade,
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  constraint not_self check (requester <> addressee)
);

-- Each player's best time on each course, with the way skied (for watching it again).
create table if not exists public.best_runs (
  user_id uuid not null references public.profiles on delete cascade,
  course_id text not null,
  seconds real not null,
  splits real[] not null,
  route integer[] not null,
  created_at timestamptz not null default now(),
  primary key (user_id, course_id)
);
create index if not exists best_runs_course on public.best_runs (course_id, seconds);

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.best_runs enable row level security;

drop policy if exists "alla ser namnen" on public.profiles;
create policy "alla ser namnen" on public.profiles for select using (true);
drop policy if exists "alla ser topplistan" on public.best_runs;
create policy "alla ser topplistan" on public.best_runs for select using (true);
drop policy if exists "egna vänskaper" on public.friendships;
create policy "egna vänskaper" on public.friendships for select
  using (auth.uid() = requester or auth.uid() = addressee);
-- No insert, update or delete policies: all changes go through the functions below.

-- A new account gets its profile, with the name given when signing up.
create or replace function public.make_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username) values (new.id, trim(new.raw_user_meta_data ->> 'username'));
  return new;
end $$;
drop trigger if exists on_new_user on auth.users;
create trigger on_new_user after insert on auth.users for each row execute function public.make_profile();

create or replace function public.username_free(p_username text) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.profiles where lower(username) = lower(trim(p_username)));
$$;

-- Friends: asking someone by name. If they already asked you, you become friends at once.
create or replace function public.request_friend(p_username text) returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  other uuid;
begin
  if me is null then return 'not-logged-in'; end if;
  select id into other from public.profiles where lower(username) = lower(trim(p_username));
  if other is null then return 'no-such-player'; end if;
  if other = me then return 'self'; end if;
  if exists (select 1 from public.friendships where requester = other and addressee = me) then
    update public.friendships set accepted = true where requester = other and addressee = me;
    return 'friends';
  end if;
  insert into public.friendships (requester, addressee) values (me, other) on conflict do nothing;
  return 'asked';
end $$;

create or replace function public.accept_friend(p_other uuid) returns void
language sql security definer set search_path = public as $$
  update public.friendships set accepted = true where requester = p_other and addressee = auth.uid();
$$;

create or replace function public.remove_friend(p_other uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.friendships
  where (requester = auth.uid() and addressee = p_other) or (requester = p_other and addressee = auth.uid());
$$;

-- My friends and asks: state is 'friend', 'incoming' (they asked me) or 'outgoing' (I asked them).
create or replace function public.my_friends() returns table (id uuid, username text, state text)
language sql stable security definer set search_path = public as $$
  select p.id, p.username,
    case when f.accepted then 'friend' when f.addressee = auth.uid() then 'incoming' else 'outgoing' end
  from public.friendships f
  join public.profiles p on p.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where f.requester = auth.uid() or f.addressee = auth.uid()
  order by p.username;
$$;

-- A finished race on a topplista course: kept if it is the player's best there. Returns the place.
create or replace function public.submit_run(p_course text, p_seconds real, p_splits real[], p_route integer[])
returns integer
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not logged in'; end if;
  if p_course !~ '^dagens-(sprint|medel|lang)-\d{4}-\d{2}-\d{2}$' then raise exception 'not a topplista course'; end if;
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

-- Reading the tables through the server (the rules above still decide which rows).
grant select on public.profiles, public.friendships, public.best_runs to anon, authenticated;

-- What may be run by whom.
revoke all on function public.make_profile() from public, anon, authenticated;
grant execute on function public.username_free(text) to anon, authenticated;
revoke all on function public.request_friend(text), public.accept_friend(uuid), public.remove_friend(uuid),
  public.my_friends(), public.submit_run(text, real, real[], integer[]) from public, anon;
grant execute on function public.request_friend(text), public.accept_friend(uuid), public.remove_friend(uuid),
  public.my_friends(), public.submit_run(text, real, real[], integer[]) to authenticated;

-- ---------------------------------------------------------------- inbjudningar till rum (samma som inbjudningar.sql)
create table if not exists public.room_invites (
  id bigint generated always as identity primary key,
  sender uuid not null references public.profiles on delete cascade,
  receiver uuid not null references public.profiles on delete cascade,
  room_code text not null,
  status text not null default 'waiting',
  created_at timestamptz not null default now(),
  constraint invite_not_self check (sender <> receiver),
  constraint invite_code_shape check (room_code ~ '^[A-Z0-9]{4}$'),
  constraint invite_status check (status in ('waiting', 'accepted', 'declined'))
);
create index if not exists room_invites_receiver on public.room_invites (receiver, created_at);
create index if not exists room_invites_sender on public.room_invites (sender, room_code);

alter table public.room_invites enable row level security;
drop policy if exists "egna inbjudningar" on public.room_invites;
create policy "egna inbjudningar" on public.room_invites for select
  using (auth.uid() = sender or auth.uid() = receiver);

-- Invites a friend to a room. Returns 'sent', or why not: 'not-logged-in', 'not-friends', 'bad-code', 'too-many'.
create or replace function public.send_invite(p_other uuid, p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if me is null then return 'not-logged-in'; end if;
  if p_code !~ '^[A-Z0-9]{4}$' then return 'bad-code'; end if;
  if not exists (select 1 from public.friendships
                 where accepted and ((requester = me and addressee = p_other) or (requester = p_other and addressee = me)))
  then return 'not-friends'; end if;
  if (select count(*) from public.room_invites where sender = me and created_at > now() - interval '10 minutes') >= 30
  then return 'too-many'; end if;
  delete from public.room_invites where created_at < now() - interval '1 day';
  -- A new invite to the same friend replaces one that waits for an answer.
  delete from public.room_invites where sender = me and receiver = p_other and status = 'waiting';
  insert into public.room_invites (sender, receiver, room_code) values (me, p_other, p_code);
  return 'sent';
end $$;

-- The invites to me that wait for an answer, newest first, with who sent them.
create or replace function public.my_invites() returns table (id bigint, username text, room_code text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, p.username, i.room_code, i.created_at
  from public.room_invites i join public.profiles p on p.id = i.sender
  where i.receiver = auth.uid() and i.status = 'waiting' and i.created_at > now() - interval '30 minutes'
  order by i.created_at desc;
$$;

-- Answers an invite to me. Returns the room code when accepted, otherwise null.
create or replace function public.answer_invite(p_id bigint, p_accept boolean) returns text
language plpgsql security definer set search_path = public as $$
declare
  code text;
begin
  update public.room_invites set status = case when p_accept then 'accepted' else 'declined' end
  where id = p_id and receiver = auth.uid() and status = 'waiting' and created_at > now() - interval '30 minutes'
  returning room_code into code;
  return case when p_accept then code else null end;
end $$;

-- How the invites I sent to a room were answered: one row per friend, the latest invite.
create or replace function public.invite_answers(p_code text) returns table (receiver uuid, status text)
language sql stable security definer set search_path = public as $$
  select distinct on (i.receiver) i.receiver, i.status
  from public.room_invites i
  where i.sender = auth.uid() and i.room_code = p_code and i.created_at > now() - interval '2 hours'
  order by i.receiver, i.created_at desc;
$$;

grant select on public.room_invites to authenticated;
revoke all on function public.send_invite(uuid, text), public.my_invites(), public.answer_invite(bigint, boolean),
  public.invite_answers(text) from public, anon;
grant execute on function public.send_invite(uuid, text), public.my_invites(), public.answer_invite(bigint, boolean),
  public.invite_answers(text) to authenticated;
