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

-- ============ Mehrere Lehrpersonen (siehe auch supabase-update-lehrpersonen.sql) ============
-- =============================================================
--  Update: mehrere Lehrpersonen mit eigenem Login
--  In Supabase: SQL Editor > New query > alles einfügen > Run
--  (Kann gefahrlos mehrmals ausgeführt werden.)
-- =============================================================

-- Wer ist als Lehrperson freigeschaltet + wie nennen die Schüler:innen sie
create table if not exists public.sp_lehrpersonen (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  anzeige_name  text not null default '',
  created_at    timestamptz not null default now()
);

-- Registrierungscode (nur hier in Supabase sichtbar, nie im Browser)
create table if not exists public.sp_einstellungen (
  id                 int primary key default 1 check (id = 1),
  registrierungscode text not null
);
insert into public.sp_einstellungen (id, registrierungscode)
values (1, 'HIBI-VTH3N')
on conflict (id) do nothing;

alter table public.sp_lehrpersonen  enable row level security;
alter table public.sp_einstellungen enable row level security;
revoke all on public.sp_einstellungen from anon, authenticated;
revoke all on public.sp_lehrpersonen from anon;
grant select on public.sp_lehrpersonen to authenticated;
grant update (anzeige_name) on public.sp_lehrpersonen to authenticated;

drop policy if exists "LP sieht eigenes Profil" on public.sp_lehrpersonen;
create policy "LP sieht eigenes Profil" on public.sp_lehrpersonen
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "LP ändert eigenes Profil" on public.sp_lehrpersonen;
create policy "LP ändert eigenes Profil" on public.sp_lehrpersonen
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Bestehende Konten (also deins) sind automatisch freigeschaltet
insert into public.sp_lehrpersonen (user_id, anzeige_name)
select id, 'Frau Wyss' from auth.users
on conflict (user_id) do nothing;

-- Klassen nur für freigeschaltete Lehrpersonen
drop policy if exists "LP verwaltet eigene Klassen" on public.sp_klassen;
create policy "LP verwaltet eigene Klassen" on public.sp_klassen
  for all to authenticated
  using (owner = auth.uid() and exists (select 1 from public.sp_lehrpersonen l where l.user_id = auth.uid()))
  with check (owner = auth.uid() and exists (select 1 from public.sp_lehrpersonen l where l.user_id = auth.uid()));

-- Konto mit Registrierungscode freischalten
create or replace function public.sp_freischalten(p_code text, p_name text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare soll text;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  select registrierungscode into soll from public.sp_einstellungen where id = 1;
  if soll is null or upper(trim(coalesce(p_code, ''))) <> upper(trim(soll)) then
    raise exception 'Registrierungscode stimmt nicht';
  end if;
  insert into public.sp_lehrpersonen (user_id, anzeige_name)
  values (auth.uid(), left(trim(coalesce(p_name, '')), 60))
  on conflict (user_id) do update
    set anzeige_name = case when excluded.anzeige_name <> '' then excluded.anzeige_name else public.sp_lehrpersonen.anzeige_name end;
  return json_build_object('ok', true);
end;
$$;

create or replace function public.sp_status()
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object(
    'freigeschaltet', exists (select 1 from public.sp_lehrpersonen where user_id = auth.uid()),
    'name', (select anzeige_name from public.sp_lehrpersonen where user_id = auth.uid())
  );
$$;

-- Schüler:innen-Formular: Name der Lehrperson mitliefern
create or replace function public.sp_klasse_oeffnen(p_code text)
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object('name', k.name, 'schueler', k.schueler, 'offen', k.offen,
                           'lp_name', coalesce(nullif(l.anzeige_name, ''), null))
  from public.sp_klassen k
  left join public.sp_lehrpersonen l on l.user_id = k.owner
  where upper(k.code) = upper(trim(p_code));
$$;

revoke all on function public.sp_freischalten(text, text) from anon;
grant execute on function public.sp_freischalten(text, text) to authenticated;
grant execute on function public.sp_status() to authenticated;
grant execute on function public.sp_klasse_oeffnen(text) to anon, authenticated;
