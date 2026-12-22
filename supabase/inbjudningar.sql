-- Inbjudningar till rum (Spela på distans): man bjuder in en vän till sitt rum, och vännen kan gå med eller
-- tacka nej. Kör den här filen en gång i Supabase: SQL Editor → New query → klistra in → Run.
-- (Den finns också i slutet av schema.sql, för den som sätter upp allt från början.)
--
-- Bara vänner kan bjuda in varandra. Ingen kan ändra tabellen direkt, allt går genom funktionerna nedan.
-- En inbjudan gäller i 30 minuter, sedan syns den inte längre; gamla tas bort efter ett dygn.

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
