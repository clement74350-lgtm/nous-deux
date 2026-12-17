-- Chez nous : mise à jour 4 — notification « C'est un match ! »
-- À coller dans Supabase > SQL Editor, puis « Run ». Sans danger si on la relance.

-- 1) Le déclencheur prévient aussi la fonction quand un match est créé
drop trigger if exists docs_notify on public.docs;
create trigger docs_notify after insert or update on public.docs
  for each row when (NEW.col in ('events','notes','lists','expenses','ideas','dates','chores','matches'))
  execute function public.notify_hook();

-- 2) Quand quelqu'un quitte l'espace, ses votes du Match partent avec lui
create or replace function public.leave_space_swipes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from docs where space_id = OLD.space_id and col = 'swipes' and id = OLD.role;
  return OLD;
end $$;
drop trigger if exists members_leave_swipes on public.members;
create trigger members_leave_swipes after delete on public.members
  for each row execute function public.leave_space_swipes();
