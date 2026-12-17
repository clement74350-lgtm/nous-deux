-- Nous deux : permettre à d'autres couples de créer leur propre espace.
-- À coller dans Supabase → SQL Editor → New query, puis « Run ». On peut le relancer sans risque.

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
