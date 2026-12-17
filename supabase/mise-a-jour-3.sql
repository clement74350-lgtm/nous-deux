-- Chez nous : mise à jour 3 (espaces jusqu'à 6 personnes, quitter un espace, supprimer son compte).
-- À coller dans Supabase → SQL Editor → New query, puis « Run ». On peut le relancer sans risque.
-- Rien à modifier : tout est déjà rempli.

-- 1. Jusqu'à 6 personnes par espace (places a, b, c, d, e, f)
alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check check (role in ('a','b','c','d','e','f'));
alter table public.push_subs drop constraint if exists push_subs_role_check;
alter table public.push_subs add constraint push_subs_role_check check (role in ('a','b','c','d','e','f'));

-- Rejoindre un espace : les places c à f n'existent que si l'espace les a créées
create or replace function public.join_space(p_code text, p_role text) returns uuid
language plpgsql security definer set search_path = public as $$
declare s uuid; d jsonb;
begin
  if auth.uid() is null then raise exception 'Connecte-toi d''abord'; end if;
  if p_role not in ('a','b','c','d','e','f') then raise exception 'Choix invalide'; end if;
  select id into s from spaces where code = upper(trim(p_code));
  if s is null then raise exception 'Code inconnu'; end if;
  if exists(select 1 from members where space_id = s and user_id = auth.uid()) then return s; end if;
  if exists(select 1 from members where user_id = auth.uid()) then
    raise exception 'Tu fais déjà partie d''un autre espace : quitte-le d''abord (Réglages).';
  end if;
  select data into d from docs where space_id = s and col = 'space' and id = 'main';
  if p_role not in ('a','b') and coalesce(d -> p_role ->> 'name', '') = '' then raise exception 'Choix invalide'; end if;
  if exists(select 1 from members where space_id = s and role = p_role) then raise exception 'Cette place est déjà prise'; end if;
  insert into members(space_id, user_id, role) values (s, auth.uid(), p_role);
  return s;
end $$;
revoke all on function public.join_space(text,text) from public, anon;
grant execute on function public.join_space(text,text) to authenticated;

-- Aperçu d'un espace à partir de son code (prénoms et places déjà prises)
create or replace function public.space_preview(p_code text) returns json
language sql security definer stable set search_path = public as $$
  select json_build_object(
    'a', d.data -> 'a' ->> 'name', 'b', d.data -> 'b' ->> 'name', 'c', d.data -> 'c' ->> 'name',
    'd', d.data -> 'd' ->> 'name', 'e', d.data -> 'e' ->> 'name', 'f', d.data -> 'f' ->> 'name',
    'taken', coalesce((select json_agg(m.role) from members m where m.space_id = s.id), '[]'::json))
  from spaces s
  left join docs d on d.space_id = s.id and d.col = 'space' and d.id = 'main'
  where s.code = upper(trim(p_code)) and auth.uid() is not null
$$;
revoke all on function public.space_preview(text) from public, anon;
grant execute on function public.space_preview(text) to authenticated;

-- 2. Les membres peuvent lister les photos de leur espace (pour tout effacer quand l'espace est supprimé)
drop policy if exists "photos lecture" on storage.objects;
create policy "photos lecture" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.is_member(((storage.foldername(name))[1])::uuid));

-- 3. Quitter l'espace (séparation). Les autres gardent tout ; s'il ne reste personne, l'espace est effacé.
-- Le code d'invitation et le lien d'agenda changent, pour que l'ancien membre ne puisse ni revenir ni voir l'agenda.
create or replace function public.leave_space() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s uuid; r text; c text; i int;
begin
  if auth.uid() is null then raise exception 'Connecte-toi d''abord'; end if;
  select space_id, role into s, r from members where user_id = auth.uid() limit 1;
  if s is null then return; end if;
  delete from push_subs where user_id = auth.uid();
  delete from docs where space_id = s and col in ('notes','prefs') and id = r;
  delete from members where space_id = s and user_id = auth.uid();
  if not exists(select 1 from members where space_id = s) then
    delete from spaces where id = s;
  else
    loop
      c := '';
      for i in 1..8 loop
        c := c || substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1);
      end loop;
      exit when not exists(select 1 from spaces where code = c);
    end loop;
    update spaces set code = c, cal_token = encode(gen_random_bytes(16), 'hex') where id = s;
  end if;
end $$;
revoke all on function public.leave_space() from public, anon;
grant execute on function public.leave_space() to authenticated;

-- 4. Supprimer son compte (quitte l'espace puis efface le compte de connexion)
create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'Connecte-toi d''abord'; end if;
  perform public.leave_space();
  begin
    update storage.objects set owner = null where owner = u;
  exception when others then null;
  end;
  delete from auth.users where id = u;
end $$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
