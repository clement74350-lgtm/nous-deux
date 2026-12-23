-- Chez nous : mise à jour 5 — rappel avant chaque événement (1 h avant par défaut)
-- À coller dans Supabase > SQL Editor, puis « Run ». Sans danger si on la relance.
-- Ensuite : Edge Functions > notify > Code > remplacer tout par supabase/functions/notify/index.ts > Deploy.

-- 1) Mémoire des rappels déjà envoyés (pour n'en envoyer qu'un seul par événement)
create table if not exists public.push_sent (
  key text primary key,
  at timestamptz not null default now()
);
alter table public.push_sent enable row level security;
revoke all on table public.push_sent from anon, authenticated;

-- 2) Toutes les 5 minutes, la fonction regarde les événements qui commencent bientôt
create or replace function public.notify_soon() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := 'https://lnxxoifdsgoefzpheejr.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-hook', (select value #>> '{}' from public.app_config where key = 'hook')),
    body := '{"type":"soon"}'::jsonb);
end $$;
revoke all on function public.notify_soon() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'nous-deux-bientot';
select cron.schedule('nous-deux-bientot', '*/5 * * * *', 'select public.notify_soon()');
