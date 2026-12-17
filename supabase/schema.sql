-- Nous deux : structure de la base Supabase (sans aucune donnée personnelle).
-- À coller en entier dans Supabase → SQL Editor → New query, puis « Run ».
-- On peut le relancer sans risque.

create extension if not exists pgcrypto;

-- 1. Tables
create table if not exists public.spaces(
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  created_at timestamptz default now()
);
create table if not exists public.members(
  space_id uuid references public.spaces on delete cascade,
  user_id uuid references auth.users on delete cascade,
  role text not null check (role in ('a','b')),
  created_at timestamptz default now(),
  primary key(space_id,user_id),
  unique(space_id,role)
);
create table if not exists public.docs(
  space_id uuid references public.spaces on delete cascade,
  col text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz default now(),
  primary key(space_id,col,id)
);

-- 2. Sécurité : seuls les deux membres d'un espace voient et modifient ses données
alter table public.spaces enable row level security;
alter table public.members enable row level security;
alter table public.docs enable row level security;

create or replace function public.is_member(s uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists(select 1 from members where space_id = s and user_id = auth.uid())
$$;

drop policy if exists "espace lu par ses membres" on public.spaces;
create policy "espace lu par ses membres" on public.spaces for select using (public.is_member(id));
drop policy if exists "membres visibles entre eux" on public.members;
create policy "membres visibles entre eux" on public.members for select using (public.is_member(space_id));
drop policy if exists "docs lecture" on public.docs;
create policy "docs lecture" on public.docs for select using (public.is_member(space_id));
drop policy if exists "docs ajout" on public.docs;
create policy "docs ajout" on public.docs for insert with check (public.is_member(space_id));
drop policy if exists "docs modif" on public.docs;
create policy "docs modif" on public.docs for update using (public.is_member(space_id)) with check (public.is_member(space_id));
drop policy if exists "docs suppression" on public.docs;
create policy "docs suppression" on public.docs for delete using (public.is_member(space_id));

-- 3. Rejoindre l'espace avec le code (une place « a » et une place « b », une par personne)
create or replace function public.join_space(p_code text, p_role text) returns uuid
language plpgsql security definer set search_path = public as $$
declare s uuid;
begin
  if auth.uid() is null then raise exception 'Connecte-toi d''abord'; end if;
  if p_role not in ('a','b') then raise exception 'Choix invalide'; end if;
  select id into s from spaces where code = upper(trim(p_code));
  if s is null then raise exception 'Code inconnu'; end if;
  if exists(select 1 from members where space_id = s and user_id = auth.uid()) then return s; end if;
  if exists(select 1 from members where space_id = s and role = p_role) then raise exception 'Cette place est déjà prise'; end if;
  insert into members(space_id, user_id, role) values (s, auth.uid(), p_role);
  return s;
end $$;
revoke all on function public.join_space(text,text) from public, anon;
grant execute on function public.join_space(text,text) to authenticated;

-- 4. Temps réel (l'autre voit vos ajouts tout de suite)
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- 5. Photos (profils, couvertures d'événements)
insert into storage.buckets(id, name, public) values ('photos', 'photos', true)
  on conflict (id) do nothing;
drop policy if exists "photos ajout" on storage.objects;
create policy "photos ajout" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists "photos suppression" on storage.objects;
create policy "photos suppression" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_member(((storage.foldername(name))[1])::uuid));

-- 6. Plusieurs couples : chacun crée son espace depuis l'app
-- Créer un nouvel espace (la personne qui le crée en devient le 1er membre)
create or replace function public.create_space() returns json
language plpgsql security definer set search_path = public as $$
declare s uuid; c text; i int;
begin
  if auth.uid() is null then raise exception 'Connecte-toi d''abord'; end if;
  if exists(select 1 from members where user_id = auth.uid()) then raise exception 'Tu as déjà un espace'; end if;
  loop
    c := '';
    for i in 1..8 loop
      c := c || substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1);
    end loop;
    exit when not exists(select 1 from spaces where code = c);
  end loop;
  insert into spaces(code) values (c) returning id into s;
  insert into members(space_id, user_id, role) values (s, auth.uid(), 'a');
  return json_build_object('id', s, 'code', c);
end $$;
revoke all on function public.create_space() from public, anon;
grant execute on function public.create_space() to authenticated;

-- Aperçu d'un espace à partir de son code (prénoms et places déjà prises), pour l'écran « Je suis… »
create or replace function public.space_preview(p_code text) returns json
language sql security definer stable set search_path = public as $$
  select json_build_object(
    'a', d.data -> 'a' ->> 'name',
    'b', d.data -> 'b' ->> 'name',
    'taken', coalesce((select json_agg(m.role) from members m where m.space_id = s.id), '[]'::json))
  from spaces s
  left join docs d on d.space_id = s.id and d.col = 'space' and d.id = 'main'
  where s.code = upper(trim(p_code)) and auth.uid() is not null
$$;
revoke all on function public.space_preview(text) from public, anon;
grant execute on function public.space_preview(text) to authenticated;
