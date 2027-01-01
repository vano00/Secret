-- US 3.4: lets the admin correct a mistake (someone missing, a wrong year) as
-- long as nobody has discovered their team. The series goes back to preparation,
-- then the usual draw runs again.

-- Returns false, and changes nothing, when the draw cannot be cancelled. It does
-- not tell why, and it never decrypts anything.
-- US 2.3 forbids going back to preparation because years would then have a secret
-- team: here the draw disappears in the same transaction.
create function public.cancel_draw(target_series_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only the admin can cancel the draw' using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.series
  where id = target_series_id and status = 'in_progress'
  for update;
  if not found then
    return false;
  end if;

  -- reveal_my_team locks the same row. If it comes first, this waits and then
  -- sees "revealed"; if it comes second, it finds no draw and returns nothing.
  delete from private.draws d where d.series_id = target_series_id and not d.revealed;
  if not found then
    return false;
  end if;

  update public.series set status = 'preparation' where id = target_series_id;
  return true;
end;
$$;

revoke execute on function public.cancel_draw(uuid) from public, anon, authenticated;
grant execute on function public.cancel_draw(uuid) to authenticated;
