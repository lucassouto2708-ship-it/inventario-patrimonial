-- Inventário Patrimonial: banco, permissões e fotos no Supabase.
-- Rodar inteiro no SQL Editor de um projeto novo. Pode ser rodado de novo sem perder dados.
--
-- Regra central: cada conta pertence a uma equipe e só enxerga o que é da equipe dela.
-- Quem não entrou (anon) não lê nem grava nada.

begin;

-- ---------- Funções internas, fora do alcance da API ----------
create schema if not exists privado;
revoke all on schema privado from public;

-- ---------- Equipes e perfis ----------
create table if not exists public.equipes (
  id        uuid primary key default gen_random_uuid(),
  nome      text not null,
  criado_em timestamptz not null default now()
);
create table if not exists public.perfis (
  id        uuid primary key references auth.users (id) on delete cascade,
  equipe_id uuid not null references public.equipes (id) on delete cascade,
  email     text not null default ''
);
-- papel: 'admin' cria e bloqueia contas. ativo = false fecha o acesso aos dados na hora.
alter table public.perfis add column if not exists papel text not null default 'membro' check (papel in ('admin', 'membro'));
alter table public.perfis add column if not exists ativo boolean not null default true;
-- A conta principal (a primeira) não pode ser bloqueada nem ter a senha trocada por outro administrador.
alter table public.perfis add column if not exists principal boolean not null default false;
create index if not exists perfis_equipe on public.perfis (equipe_id);

create or replace function privado.minha_equipe() returns uuid
language sql stable security definer set search_path = '' as $$
  select equipe_id from public.perfis where id = auth.uid() and ativo
$$;

-- ---------- Inventários e bens ----------
-- O id nasce no aparelho (cadastro sem internet), por isso é texto e só é único dentro da equipe.
-- Excluir é marcar excluido = true: assim os outros aparelhos ficam sabendo.
create table if not exists public.inventarios (
  equipe_id      uuid not null default privado.minha_equipe() references public.equipes (id) on delete cascade,
  id             text not null check (char_length(id) between 1 and 64),
  nome           text not null check (char_length(nome) <= 1000),
  criado_em      timestamptz not null default now(),
  excluido       boolean not null default false,
  atualizado_em  timestamptz not null default clock_timestamp(),
  atualizado_por uuid,
  primary key (equipe_id, id)
);
create table if not exists public.bens (
  equipe_id      uuid not null default privado.minha_equipe() references public.equipes (id) on delete cascade,
  id             text not null check (char_length(id) between 1 and 64),
  inventario_id  text not null,
  relatorio      text not null default '' check (char_length(relatorio) <= 1000),
  data           text not null default '' check (char_length(data) <= 30),
  setor          text not null default '' check (char_length(setor) <= 1000),
  plaqueta       text not null default '' check (char_length(plaqueta) <= 1000),
  descricao      text not null default '' check (char_length(descricao) <= 20000),
  -- [{ src, orig, desc, rot, crop }], onde src e orig são nomes de arquivo no bucket "fotos"
  fotos          jsonb not null default '[]' check (jsonb_typeof(fotos) = 'array'),
  criado_em      timestamptz not null default now(),
  excluido       boolean not null default false,
  atualizado_em  timestamptz not null default clock_timestamp(),
  atualizado_por uuid,
  primary key (equipe_id, id),
  foreign key (equipe_id, inventario_id) references public.inventarios (equipe_id, id)
);
create index if not exists inventarios_mudanca on public.inventarios (equipe_id, atualizado_em);
create index if not exists bens_mudanca        on public.bens (equipe_id, atualizado_em);
create index if not exists bens_inventario     on public.bens (equipe_id, inventario_id);

-- ---------- Histórico: guarda como o registro estava antes de cada mudança ----------
create table if not exists public.historico (
  id          bigint generated always as identity primary key,
  equipe_id   uuid not null references public.equipes (id) on delete cascade,
  tabela      text not null,
  registro_id text not null,
  antes       jsonb not null,
  mudado_por  uuid,
  mudado_em   timestamptz not null default now()
);
create index if not exists historico_registro on public.historico (equipe_id, registro_id, mudado_em desc);

-- ---------- Gatilhos ----------
-- Data e autor vêm do servidor: o relógio do celular pode estar errado.
create or replace function privado.carimbar() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.atualizado_em  := clock_timestamp();
  new.atualizado_por := auth.uid();
  return new;
end $$;

create or replace function privado.guardar_historico() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if to_jsonb(old) - 'atualizado_em' - 'atualizado_por' is distinct from to_jsonb(new) - 'atualizado_em' - 'atualizado_por' then
    insert into public.historico (equipe_id, tabela, registro_id, antes, mudado_por)
    values (old.equipe_id, tg_table_name, old.id, to_jsonb(old), auth.uid());
  end if;
  return null;
end $$;

-- Um aparelho exclui o inventário e outro, sem internet, cadastra um bem nele: o inventário volta.
create or replace function privado.reviver_inventario() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not new.excluido then
    update public.inventarios set excluido = false
     where equipe_id = new.equipe_id and id = new.inventario_id and excluido;
  end if;
  return null;
end $$;

create or replace trigger carimbar  before insert or update on public.inventarios for each row execute function privado.carimbar();
create or replace trigger carimbar  before insert or update on public.bens        for each row execute function privado.carimbar();
create or replace trigger historico after update on public.inventarios for each row execute function privado.guardar_historico();
create or replace trigger historico after update on public.bens        for each row execute function privado.guardar_historico();
create or replace trigger reviver   after insert or update on public.bens for each row execute function privado.reviver_inventario();

-- Conta nova nasce com a própria equipe, isolada das outras. A primeira de todas é a do administrador.
create or replace function privado.nova_conta() returns trigger
language plpgsql security definer set search_path = '' as $$
declare nova uuid;
begin
  insert into public.equipes (nome) values (coalesce(new.email, 'Equipe')) returning id into nova;
  insert into public.perfis (id, equipe_id, email, papel, principal)
  select new.id, nova, coalesce(new.email, ''), case when n = 0 then 'admin' else 'membro' end, n = 0
    from (select count(*) n from public.perfis) x;
  return new;
end $$;
create or replace trigger nova_conta after insert on auth.users for each row execute function privado.nova_conta();

-- Contas criadas antes deste script.
do $$
declare u record; nova uuid;
begin
  for u in select id, email from auth.users where id not in (select id from public.perfis) loop
    insert into public.equipes (nome) values (coalesce(u.email, 'Equipe')) returning id into nova;
    insert into public.perfis (id, equipe_id, email) values (u.id, nova, coalesce(u.email, ''));
  end loop;
  -- Sempre há um administrador: se não houver nenhum, é a conta mais antiga.
  if not exists (select 1 from public.perfis where papel = 'admin') then
    update public.perfis set papel = 'admin'
     where id = (select p.id from public.perfis p join auth.users a on a.id = p.id order by a.created_at limit 1);
  end if;
  if not exists (select 1 from public.perfis where principal) then
    update public.perfis set principal = true
     where id = (select p.id from public.perfis p join auth.users a on a.id = p.id where p.papel = 'admin' order by a.created_at limit 1);
  end if;
end $$;

-- Contas são criadas pelo app (função supabase/functions/contas). Isto é só para mudar alguém de equipe depois,
-- no SQL Editor, antes do primeiro acesso da pessoa:
--   select privado.juntar_na_equipe('novo@exemplo.com', 'dono@exemplo.com');
create or replace function privado.juntar_na_equipe(quem text, dono text) returns text
language plpgsql security definer set search_path = '' as $$
declare destino uuid;
begin
  select equipe_id into destino from public.perfis where lower(email) = lower(dono);
  if destino is null then raise exception 'Conta % não encontrada', dono; end if;
  update public.perfis set equipe_id = destino where lower(email) = lower(quem);
  if not found then raise exception 'Conta % não encontrada', quem; end if;
  return quem || ' agora está na equipe de ' || dono;
end $$;

-- ---------- Permissões ----------
revoke all on all functions in schema privado from public, anon, authenticated;
grant usage on schema privado to authenticated;
grant execute on function privado.minha_equipe() to authenticated;

alter table public.equipes     enable row level security;
alter table public.perfis      enable row level security;
alter table public.inventarios enable row level security;
alter table public.bens        enable row level security;
alter table public.historico   enable row level security;

revoke all on public.equipes, public.perfis, public.inventarios, public.bens, public.historico from anon, authenticated;
grant usage on schema public to authenticated;
grant select on public.equipes, public.perfis, public.historico to authenticated;
grant select, insert, update on public.inventarios, public.bens to authenticated;
-- A função "contas" usa a chave de serviço e só precisa destas duas tabelas.
grant usage on schema public to service_role;
grant select, update on public.perfis to service_role;
grant select, delete on public.equipes to service_role;

drop policy if exists "minha equipe" on public.equipes;
create policy "minha equipe" on public.equipes for select to authenticated
  using (id = (select privado.minha_equipe()));
drop policy if exists "meu perfil" on public.perfis;
create policy "meu perfil" on public.perfis for select to authenticated
  using (id = (select auth.uid()));
drop policy if exists "da minha equipe" on public.inventarios;
create policy "da minha equipe" on public.inventarios for all to authenticated
  using (equipe_id = (select privado.minha_equipe()))
  with check (equipe_id = (select privado.minha_equipe()));
drop policy if exists "da minha equipe" on public.bens;
create policy "da minha equipe" on public.bens for all to authenticated
  using (equipe_id = (select privado.minha_equipe()))
  with check (equipe_id = (select privado.minha_equipe()));
drop policy if exists "da minha equipe" on public.historico;
create policy "da minha equipe" on public.historico for select to authenticated
  using (equipe_id = (select privado.minha_equipe()));

-- ---------- Visita automática ----------
-- Chamada duas vezes por dia por scripts/manter-ativo.sh, para o plano grátis não pausar o projeto.
-- É a única coisa que responde sem login, e não lê tabela nenhuma.
create or replace function public.no_ar() returns boolean language sql stable set search_path = '' as $$ select true $$;
revoke all on function public.no_ar() from public;
grant execute on function public.no_ar() to anon, authenticated;

-- ---------- Fotos ----------
-- Bucket privado. Caminho: <equipe>/<impressão digital da foto>.jpg. Foto nunca muda nem é apagada pelo app.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "fotos: ver da minha equipe" on storage.objects;
create policy "fotos: ver da minha equipe" on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = (select privado.minha_equipe())::text);
drop policy if exists "fotos: enviar para a minha equipe" on storage.objects;
create policy "fotos: enviar para a minha equipe" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = (select privado.minha_equipe())::text);

commit;
