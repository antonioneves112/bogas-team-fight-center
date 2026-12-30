-- =========================================================================
-- 12_FOTOS_SOCIOS_PRIVADAS.SQL — RGPD: fotografias dos sócios deixam de ser públicas
--
-- Antes: bucket "fotos_socios" PÚBLICO e o URL público guardado em socios.foto_url
-- (quem tivesse o link via a foto, sem login).
-- Agora:
--   * bucket PRIVADO; ver/enviar/apagar só treinadores (is_treinador());
--   * socios.foto_path guarda só o caminho no bucket; foto_url fica a null;
--   * o atleta vê a SUA foto pela Edge Function "foto-atleta", que valida o token
--     do portal (portal_foto_path) e devolve um URL assinado de curta duração.
-- Ordem: correr ESTA migração -> publicar a Edge Function foto-atleta -> publicar o site.
-- Requer 01_preparar.sql (is_treinador, _socio_da_sessao). Idempotente.
-- =========================================================================

alter table public.socios add column if not exists foto_path text;

-- Converte os URLs públicos antigos no caminho dentro do bucket.
update public.socios
set foto_path = split_part(foto_url, '/object/public/fotos_socios/', 2)
where foto_path is null
  and foto_url like '%/object/public/fotos_socios/%';

-- O URL público deixa de existir (já não abriria com o bucket privado).
update public.socios set foto_url = null where foto_url is not null and foto_path is not null;

-- Bucket privado (cria-o se ainda não existir), máx. 5 MB, só imagens.
-- (No PGlite dos testes não há schema storage: o bloco salta essa parte.)
do $$
declare
  v_politica text;
begin
  if to_regclass('storage.buckets') is null then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('fotos_socios', 'fotos_socios', false, 5242880,
          array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'])
  on conflict (id) do update
    set public = false,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

  -- Remove as políticas antigas deste bucket (qualquer nome) e cria as novas.
  for v_politica in
    select policyname
    from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (qual like '%fotos_socios%' or with_check like '%fotos_socios%')
  loop
    execute format('drop policy if exists %I on storage.objects', v_politica);
  end loop;

  create policy fotos_socios_ler on storage.objects for select to authenticated
    using (bucket_id = 'fotos_socios' and public.is_treinador());
  create policy fotos_socios_enviar on storage.objects for insert to authenticated
    with check (bucket_id = 'fotos_socios' and public.is_treinador());
  create policy fotos_socios_alterar on storage.objects for update to authenticated
    using (bucket_id = 'fotos_socios' and public.is_treinador())
    with check (bucket_id = 'fotos_socios' and public.is_treinador());
  create policy fotos_socios_apagar on storage.objects for delete to authenticated
    using (bucket_id = 'fotos_socios' and public.is_treinador());
end $$;

-- Caminho da foto do atleta da sessão. Só a Edge Function (service_role) a chama:
-- o browser nunca recebe acesso direto ao bucket.
create or replace function public.portal_foto_path(p_token text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return (select s.foto_path from public.socios s where s.id = public._socio_da_sessao(p_token));
end;
$$;

revoke execute on function public.portal_foto_path(text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.portal_foto_path(text) to service_role;
  end if;
end $$;
