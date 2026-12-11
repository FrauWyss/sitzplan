-- =============================================================
--  Sitzplan-Wünsche: Datenbank einrichten
--  In Supabase: SQL Editor > New query > alles einfügen > Run
--  (Die Tabellen heissen sp_..., stören also keine anderen
--   Projekte, falls du ein bestehendes Supabase-Projekt nutzt.)
-- =============================================================

create table if not exists public.sp_klassen (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code        text not null unique,
  name        text not null,
  schueler    jsonb not null default '[]'::jsonb,
  offen       boolean not null default true,
  raum        jsonb not null default '{}'::jsonb,
  plan        jsonb,
  created_at  timestamptz not null default now()
);

create table if not exists public.sp_wuensche (
  id          uuid primary key default gen_random_uuid(),
  klasse_id   uuid not null references public.sp_klassen(id) on delete cascade,
  name        text not null,
  daten       jsonb not null,
  anzahl      int not null default 1,
  updated_at  timestamptz not null default now(),
  unique (klasse_id, name)
);

-- ---------- Zugriffsregeln (Row Level Security) ----------
alter table public.sp_klassen  enable row level security;
alter table public.sp_wuensche enable row level security;

drop policy if exists "LP verwaltet eigene Klassen" on public.sp_klassen;
create policy "LP verwaltet eigene Klassen" on public.sp_klassen
  for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists "LP verwaltet Wünsche eigener Klassen" on public.sp_wuensche;
create policy "LP verwaltet Wünsche eigener Klassen" on public.sp_wuensche
  for all to authenticated
  using (exists (select 1 from public.sp_klassen k where k.id = klasse_id and k.owner = auth.uid()))
  with check (exists (select 1 from public.sp_klassen k where k.id = klasse_id and k.owner = auth.uid()));

-- Schüler:innen haben KEINEN direkten Zugriff auf die Tabellen.
-- Sie können nur über diese zwei Funktionen:
--   1) mit dem Klassencode die Namensliste holen
--   2) ihre eigenen Wünsche abschicken
-- Lesen können sie die Wünsche anderer nie.

create or replace function public.sp_klasse_oeffnen(p_code text)
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object('name', name, 'schueler', schueler, 'offen', offen)
  from public.sp_klassen
  where upper(code) = upper(trim(p_code));
$$;

create or replace function public.sp_wunsch_senden(p_code text, p_name text, p_daten jsonb)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  k public.sp_klassen;
begin
  select * into k from public.sp_klassen where upper(code) = upper(trim(p_code));
  if not found then raise exception 'Klassencode unbekannt'; end if;
  if not k.offen then raise exception 'Die Umfrage ist geschlossen'; end if;
  if not (k.schueler ? p_name) then raise exception 'Name nicht in der Klassenliste'; end if;
  if length(p_daten::text) > 4000 then raise exception 'Zu viele Daten'; end if;

  insert into public.sp_wuensche (klasse_id, name, daten)
  values (k.id, p_name, p_daten)
  on conflict (klasse_id, name)
  do update set daten = excluded.daten,
                anzahl = public.sp_wuensche.anzahl + 1,
                updated_at = now();
  return json_build_object('ok', true);
end;
$$;

grant select, insert, update, delete on public.sp_klassen, public.sp_wuensche to authenticated;
revoke all on public.sp_klassen, public.sp_wuensche from anon;
grant execute on function public.sp_klasse_oeffnen(text) to anon, authenticated;
grant execute on function public.sp_wunsch_senden(text, text, jsonb) to anon, authenticated;
