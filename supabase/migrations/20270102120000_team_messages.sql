-- US 4.1: a private chat for each team. An author gives away a team, so messages
-- are protected like the draw itself. See docs/architecture.md.

-- One row per message. The team, the author, the time and the text are only in
-- the encrypted content: never add a column that tells teams or authors apart,
-- not even a hash.
create table private.team_messages (
  id uuid primary key default gen_random_uuid(),
  -- No cascade on purpose: a draw with messages has been revealed, and can no
  -- longer be cancelled.
  series_id uuid not null references private.draws (series_id),
  -- Once decrypted: {"year": integer, "author": uuid, "sent_at": timestamptz, "body": text}
  content bytea not null
);

create index team_messages_series_id on private.team_messages (series_id);

revoke all on private.team_messages from public, anon, authenticated;
-- No policy on purpose: only security definer functions may use this table.
alter table private.team_messages enable row level security;

-- The year organised by the caller, which identifies their team, or null without
-- a team. Internal: never grant it to the API, nor add a user as a parameter.
-- It counts as a reveal: the chat shows teammates, so the draw cannot be
-- cancelled afterwards (US 3.4). It also locks the draw, as reveal_my_team does.
create function private.my_team_year(target_series_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  encrypted bytea;
  decrypted jsonb;
  my_year integer;
begin
  if not private.is_participant(target_series_id) then
    return null;
  end if;

  select d.assignments into encrypted
  from private.draws d where d.series_id = target_series_id
  for update;
  if not found then
    return null;
  end if;

  begin
    decrypted := extensions.pgp_sym_decrypt(encrypted, private.assignments_key())::jsonb;
    if decrypted is null then
      raise exception 'Missing key';
    end if;

    select a.year into my_year
    from jsonb_to_recordset(decrypted) as a (profile_id uuid, year integer)
    join public.series_weekends w
      on w.series_id = target_series_id and w.year = a.year
    where a.profile_id = (select auth.uid());
  exception when others then
    -- The original error is dropped, as it could quote the decrypted content.
    raise exception 'The draw cannot be read' using errcode = 'data_exception';
  end;

  if my_year is not null then
    update private.draws d set revealed = true
    where d.series_id = target_series_id and not d.revealed;
  end if;
  return my_year;
end;
$$;

-- The messages of the caller's team, oldest first. The same error answers anyone
-- without a team, whatever the reason.
create function public.get_team_messages(target_series_id uuid)
returns table (id uuid, sent_at timestamptz, author text, is_mine boolean, body text)
language plpgsql security definer set search_path = ''
as $$
declare
  my_year integer := private.my_team_year(target_series_id);
begin
  if my_year is null then
    raise exception 'No team in this series' using errcode = 'insufficient_privilege';
  end if;

  begin
    return query
    with decrypted as materialized (
      select
        m.id,
        extensions.pgp_sym_decrypt(m.content, private.assignments_key())::jsonb as message
      from private.team_messages m
      where m.series_id = target_series_id
    )
    select
      d.id,
      (d.message ->> 'sent_at')::timestamptz,
      coalesce(p.first_name, p.email),
      (d.message ->> 'author')::uuid = (select auth.uid()),
      d.message ->> 'body'
    from decrypted d
    left join public.profiles p on p.id = (d.message ->> 'author')::uuid
    where (d.message ->> 'year')::integer = my_year
    order by 2, 1;
  exception when others then
    -- The original error is dropped, as it could quote the decrypted content.
    raise exception 'The messages cannot be read' using errcode = 'data_exception';
  end;
end;
$$;

-- Sends a message to the caller's team. Returns false, and stores nothing, when
-- the series is not in progress: the chat is then read-only.
create function public.send_team_message(target_series_id uuid, body text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  current_status public.series_status;
  my_year integer;
  trimmed text := btrim(body, E' \t\r\n');
begin
  -- Locked before the draw, in the same order as cancel_draw, to avoid deadlocks.
  -- The series cannot be finished until the message is stored.
  select s.status into current_status
  from public.series s where s.id = target_series_id
  for share;

  my_year := private.my_team_year(target_series_id);
  if my_year is null then
    raise exception 'No team in this series' using errcode = 'insufficient_privilege';
  end if;
  if current_status <> 'in_progress' then
    return false;
  end if;
  if trimmed is null or char_length(trimmed) not between 1 and 2000 then
    raise exception 'A message has 1 to 2000 characters' using errcode = 'check_violation';
  end if;

  insert into private.team_messages (series_id, content)
  values (
    target_series_id,
    extensions.pgp_sym_encrypt(
      jsonb_build_object(
        'year', my_year,
        'author', (select auth.uid()),
        'sent_at', clock_timestamp(),
        'body', trimmed
      )::text,
      private.assignments_key(),
      -- The key is random: stretching it, as for a password, would only slow
      -- down every refresh of the chat.
      'cipher-algo=aes256, s2k-mode=1'
    )
  );
  return true;
end;
$$;

revoke execute on function
  private.my_team_year(uuid),
  public.get_team_messages(uuid),
  public.send_team_message(uuid, text)
from public, anon, authenticated;
grant execute on function
  public.get_team_messages(uuid),
  public.send_team_message(uuid, text)
to authenticated;
