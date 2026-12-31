-- US 3.5: each participant discovers their own team, and nothing else.

-- True once anyone in the series has seen their team. It deliberately tells
-- neither who nor when. US 3.4 will use it to refuse another draw.
alter table private.draws add column revealed boolean not null default false;

-- The caller's year and teammates. The caller comes from the session only: never
-- add a user, a team or a year as a parameter.
-- Returns no row, whatever the reason, to anyone without a team in the series.
create function public.reveal_my_team(target_series_id uuid)
returns table (year integer, teammates text[])
language plpgsql security definer set search_path = ''
as $$
declare
  encrypted bytea;
  decrypted jsonb;
begin
  if not private.is_participant(target_series_id) then
    return;
  end if;

  -- Locked, so that the draw cannot be replaced between being read and being
  -- marked as revealed.
  select d.assignments into encrypted
  from private.draws d where d.series_id = target_series_id
  for update;
  if not found then
    return;
  end if;

  begin
    decrypted := extensions.pgp_sym_decrypt(encrypted, private.assignments_key())::jsonb;
    if decrypted is null then
      raise exception 'Missing key';
    end if;

    -- Only people and years that still belong to the series. Teammates are in
    -- alphabetical order, which tells nothing about the draw.
    return query
    with members as (
      select a.profile_id, a.year
      from jsonb_to_recordset(decrypted) as a (profile_id uuid, year integer)
      join public.series_participants p
        on p.series_id = target_series_id and p.profile_id = a.profile_id
      join public.series_weekends w
        on w.series_id = target_series_id and w.year = a.year
    )
    select
      me.year,
      array(
        select coalesce(pr.first_name, pr.email)
        from members mate
        join public.profiles pr on pr.id = mate.profile_id
        where mate.year = me.year and mate.profile_id <> me.profile_id
        order by 1
      )
    from members me
    where me.profile_id = (select auth.uid());

    if found then
      update private.draws d set revealed = true
      where d.series_id = target_series_id and not d.revealed;
    end if;
  exception when others then
    -- The original error is dropped, as it could quote the decrypted content.
    raise exception 'The draw cannot be read' using errcode = 'data_exception';
  end;
end;
$$;

revoke execute on function public.reveal_my_team(uuid) from public, anon, authenticated;
grant execute on function public.reveal_my_team(uuid) to authenticated;
