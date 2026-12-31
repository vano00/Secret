-- US 3.3: lets the admin check that a draw is complete, through totals only.
-- Never add sizes per team or per year here: once someone leaves (US 7.1), a
-- size that changes would reveal their team.

-- Returns no row when the series has not been drawn.
create function public.get_draw_summary(target_series_id uuid)
returns table (assigned_count integer, participant_count integer, team_count integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  encrypted bytea;
  decrypted jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only the admin can check the draw' using errcode = 'insufficient_privilege';
  end if;

  select d.assignments into encrypted from private.draws d where d.series_id = target_series_id;
  if not found then
    return;
  end if;

  begin
    decrypted := extensions.pgp_sym_decrypt(encrypted, private.assignments_key())::jsonb;
    if decrypted is null then
      raise exception 'Missing key';
    end if;

    -- Only counts people and years that still belong to the series.
    return query
    select
      count(distinct p.profile_id)::integer,
      (select count(*)::integer from public.series_participants sp
        where sp.series_id = target_series_id),
      count(distinct w.year)::integer
    from jsonb_to_recordset(decrypted) as a (profile_id uuid, year integer)
    join public.series_participants p
      on p.series_id = target_series_id and p.profile_id = a.profile_id
    join public.series_weekends w
      on w.series_id = target_series_id and w.year = a.year;
  exception when others then
    -- The original error is dropped, as it could quote the decrypted content.
    raise exception 'The draw cannot be read' using errcode = 'data_exception';
  end;
end;
$$;

revoke execute on function public.get_draw_summary(uuid) from public, anon, authenticated;
grant execute on function public.get_draw_summary(uuid) to authenticated;
