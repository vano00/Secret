-- US 3.1: the draw is final, so it only runs on what the admin confirmed. Someone
-- joining, or a year changing, after the page was displayed now cancels it.

drop function public.draw_teams(uuid);

-- Same as before, plus the comparison with the confirmed participants and years
-- (in ascending order).
create function public.draw_teams(
  target_series_id uuid,
  confirmed_participant_count integer,
  confirmed_years integer[]
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  participant_count integer;
  current_years integer[];
  year_count integer;
begin
  if not private.is_admin() then
    raise exception 'Only the admin can start the draw' using errcode = 'insufficient_privilege';
  end if;

  -- Years cannot change, and nobody can join, until the draw is over. The table
  -- comes first, in the same order as an insert, to avoid deadlocks.
  lock table public.series_weekends in share row exclusive mode;
  perform 1 from public.series
  where id = target_series_id and status = 'preparation'
  for update;
  if not found then
    return false;
  end if;

  select count(*) into participant_count
  from public.series_participants where series_id = target_series_id;
  select array_agg(year order by year), count(*) into current_years, year_count
  from public.series_weekends where series_id = target_series_id;
  -- Participants can only be added, so their number is enough to spot a change.
  if participant_count is distinct from confirmed_participant_count
    or current_years is distinct from confirmed_years
  then
    return false;
  end if;
  if year_count = 0 or participant_count not between 3 * year_count and 4 * year_count then
    return false;
  end if;

  -- Both sides are shuffled with a cryptographic source, then dealt in turn:
  -- sizes differ by one at most, and larger teams land on random years.
  with people as (
    select profile_id, row_number() over (order by gen_random_uuid()) - 1 as position
    from public.series_participants
    where series_id = target_series_id
  ),
  years as (
    select year, row_number() over (order by gen_random_uuid()) - 1 as position
    from public.series_weekends
    where series_id = target_series_id
  )
  -- Without a key the result is null, which the table refuses.
  insert into private.draws (series_id, assignments)
  select
    target_series_id,
    extensions.pgp_sym_encrypt(
      jsonb_agg(jsonb_build_object('profile_id', people.profile_id, 'year', years.year))::text,
      private.assignments_key(),
      'cipher-algo=aes256'
    )
  from people
  join years on years.position = people.position % year_count;

  update public.series set status = 'in_progress' where id = target_series_id;
  return true;
end;
$$;

revoke execute on function public.draw_teams(uuid, integer, integer[])
  from public, anon, authenticated;
grant execute on function public.draw_teams(uuid, integer, integer[]) to authenticated;
