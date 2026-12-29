-- Initial schema for Epics 1-2: profiles, series, years and participants.
-- Team assignments are deliberately absent: they depend on the US 3.2 spike.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create type public.series_status as enum ('preparation', 'in_progress', 'finished');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  first_name text check (char_length(btrim(first_name)) between 1 and 50),
  email text not null,
  -- Never writable through the API: set by hand in the SQL editor.
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

-- The application has a single administrator.
create unique index profiles_single_admin on public.profiles (is_admin) where is_admin;

create table public.series (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  status public.series_status not null default 'preparation',
  created_at timestamptz not null default now()
);

-- One secret weekend per year. Exact dates may be filled in after the draw.
create table public.series_weekends (
  series_id uuid not null references public.series (id),
  year integer not null check (year between 2000 and 2100),
  starts_on date,
  ends_on date,
  primary key (series_id, year),
  constraint series_weekends_dates_together check ((starts_on is null) = (ends_on is null)),
  constraint series_weekends_dates_ordered check (ends_on >= starts_on),
  constraint series_weekends_starts_in_year check (extract(year from starts_on) = year)
);

create table public.series_participants (
  series_id uuid not null references public.series (id),
  profile_id uuid not null references public.profiles (id),
  joined_at timestamptz not null default now(),
  primary key (series_id, profile_id)
);

create index series_participants_profile_id on public.series_participants (profile_id);

-- ---------------------------------------------------------------------------
-- Helpers used by the policies
-- ---------------------------------------------------------------------------

-- Not exposed by the Data API. Security definer avoids recursive policies.
create schema private;
grant usage on schema private to authenticated;

create function private.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles where id = (select auth.uid()) and is_admin
  );
$$;

create function private.is_participant(target_series_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.series_participants
    where series_id = target_series_id and profile_id = (select auth.uid())
  );
$$;

create function private.is_in_preparation(target_series_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.series
    where id = target_series_id and status = 'preparation'
  );
$$;

-- ---------------------------------------------------------------------------
-- Profiles follow auth.users
-- ---------------------------------------------------------------------------

create function private.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, first_name)
  values (
    new.id,
    new.email,
    nullif(btrim(left(btrim(new.raw_user_meta_data ->> 'first_name'), 50)), '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.handle_user_email_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.handle_user_email_change();

revoke execute on all functions in schema private from public;
grant execute on function
  private.is_admin(),
  private.is_participant(uuid),
  private.is_in_preparation(uuid)
to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges: start from nothing, then grant only what is needed
-- ---------------------------------------------------------------------------

revoke all on public.profiles, public.series, public.series_weekends, public.series_participants
  from anon, authenticated;

grant select on public.profiles, public.series, public.series_weekends, public.series_participants
  to authenticated;

grant update (first_name) on public.profiles to authenticated;
grant insert (name), update (name, status) on public.series to authenticated;
grant insert (series_id, year, starts_on, ends_on), update (starts_on, ends_on), delete
  on public.series_weekends to authenticated;
-- No write access to series_participants yet: joining comes with US 1.2.

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.series enable row level security;
alter table public.series_weekends enable row level security;
alter table public.series_participants enable row level security;

create policy "Read own profile, admin reads all" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));

create policy "Update own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "Admin and participants read series" on public.series
  for select to authenticated
  using ((select private.is_admin()) or private.is_participant(id));

create policy "Admin creates series" on public.series
  for insert to authenticated
  with check ((select private.is_admin()));

create policy "Admin updates series" on public.series
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "Admin and participants read weekends" on public.series_weekends
  for select to authenticated
  using ((select private.is_admin()) or private.is_participant(series_id));

create policy "Admin adds years during preparation" on public.series_weekends
  for insert to authenticated
  with check ((select private.is_admin()) and private.is_in_preparation(series_id));

create policy "Admin edits weekend dates" on public.series_weekends
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "Admin removes years during preparation" on public.series_weekends
  for delete to authenticated
  using ((select private.is_admin()) and private.is_in_preparation(series_id));

create policy "Read own participation, admin reads all" on public.series_participants
  for select to authenticated
  using (profile_id = (select auth.uid()) or (select private.is_admin()));
