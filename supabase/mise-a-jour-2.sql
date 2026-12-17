-- Nous deux : mise à jour 2 (notifications, rappels du matin, agenda iPhone).
-- À coller dans Supabase → SQL Editor → New query, puis « Run ». On peut le relancer sans risque.
-- Rien à modifier : tout est déjà rempli.

create extension if not exists pg_net;
create extension if not exists pg_cron;
create extension if not exists pgcrypto;

-- Réglages internes (non lisibles depuis l'app)
create table if not exists public.app_config(key text primary key, value jsonb not null);
alter table public.app_config enable row level security;
insert into public.app_config(key, value)
  values ('hook', to_jsonb(encode(extensions.gen_random_bytes(24), 'hex')))
  on conflict (key) do nothing;

-- Téléphones abonnés aux notifications
create table if not exists public.push_subs(
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  space_id uuid not null references public.spaces on delete cascade,
  role text not null check (role in ('a','b')),
  sub jsonb not null,
  created_at timestamptz default now()
);
alter table public.push_subs enable row level security;
drop policy if exists "abonnement lu par son propriétaire" on public.push_subs;
create policy "abonnement lu par son propriétaire" on public.push_subs for select using (user_id = auth.uid());
drop policy if exists "abonnement ajouté par un membre" on public.push_subs;
create policy "abonnement ajouté par un membre" on public.push_subs for insert with check (
  user_id = auth.uid() and exists(select 1 from public.members m where m.space_id = push_subs.space_id and m.user_id = auth.uid() and m.role = push_subs.role));
drop policy if exists "abonnement modifié par son propriétaire" on public.push_subs;
create policy "abonnement modifié par son propriétaire" on public.push_subs for update using (user_id = auth.uid()) with check (
  user_id = auth.uid() and exists(select 1 from public.members m where m.space_id = push_subs.space_id and m.user_id = auth.uid() and m.role = push_subs.role));
drop policy if exists "abonnement supprimé par son propriétaire" on public.push_subs;
create policy "abonnement supprimé par son propriétaire" on public.push_subs for delete using (user_id = auth.uid());

-- Lien secret de l'agenda (abonnement Calendrier iPhone)
alter table public.spaces add column if not exists cal_token text;
update public.spaces set cal_token = encode(extensions.gen_random_bytes(16), 'hex') where cal_token is null;
alter table public.spaces alter column cal_token set default encode(extensions.gen_random_bytes(16), 'hex');

-- Chaque ajout ou modification prévient la fonction « notify », qui envoie la notification à l'autre
create or replace function public.notify_hook() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := 'https://lnxxoifdsgoefzpheejr.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-hook', (select value #>> '{}' from public.app_config where key = 'hook')),
    body := jsonb_build_object('type', TG_OP, 'col', NEW.col, 'space_id', NEW.space_id,
      'record', NEW.data, 'old', case when TG_OP = 'UPDATE' then OLD.data else null end));
  return NEW;
end $$;
drop trigger if exists docs_notify on public.docs;
create trigger docs_notify after insert or update on public.docs
  for each row when (NEW.col in ('events','notes','lists','expenses','ideas','dates','chores'))
  execute function public.notify_hook();

-- Rappels tous les matins vers 8 h (heure de Paris)
create or replace function public.notify_daily() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := 'https://lnxxoifdsgoefzpheejr.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-hook', (select value #>> '{}' from public.app_config where key = 'hook')),
    body := '{"type":"daily"}'::jsonb);
end $$;
revoke all on function public.notify_daily() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'nous-deux-rappels';
select cron.schedule('nous-deux-rappels', '0 7 * * *', 'select public.notify_daily()');

-- Notification de test (bouton « Tester » dans les réglages de l'app)
create or replace function public.test_push() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s uuid; r text;
begin
  select space_id, role into s, r from public.members where user_id = auth.uid() limit 1;
  if s is null then raise exception 'Pas d''espace'; end if;
  perform net.http_post(
    url := 'https://lnxxoifdsgoefzpheejr.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-hook', (select value #>> '{}' from public.app_config where key = 'hook')),
    body := jsonb_build_object('type', 'test', 'space_id', s, 'role', r));
end $$;
revoke all on function public.test_push() from public, anon;
grant execute on function public.test_push() to authenticated;
