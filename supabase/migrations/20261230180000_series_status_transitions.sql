-- US 2.3: only the draw (Epic 3) may start a series, and nobody can bring it
-- back to preparation, which would unlock years that have a secret team.

-- Security invoker on purpose: current_user is "authenticated" for any request
-- to the Data API, but the owner inside a security definer function (the draw).
create function private.check_series_status_change()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
    and (old.status = 'preparation' or new.status = 'preparation')
  then
    raise exception 'This status change is not allowed'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function private.check_series_status_change() from public;

create trigger on_series_status_change
  before update of status on public.series
  for each row when (old.status is distinct from new.status)
  execute function private.check_series_status_change();
