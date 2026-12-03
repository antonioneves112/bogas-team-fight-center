-- =========================================================================
-- 06_FOTOS_PRODUTOS.SQL — Fotografia (opcional) de cada produto da loja
-- Para mostrar o artigo ao cliente durante uma venda.
--
-- * produtos.foto_path: caminho do ficheiro no bucket (ex.: '500/1733222222.webp').
--   Guarda-se o caminho e não o URL, para se poder apagar a foto antiga.
-- * Bucket 'fotos_produtos' PÚBLICO para leitura (são fotos de material à
--   venda, nada pessoal). Só os TREINADORES enviam, trocam ou apagam fotos.
-- * Limites no próprio bucket: 2 MB e só imagens (o browser já comprime
--   para ~100-200 KB antes de enviar).
-- Requer 01_preparar.sql (is_treinador) e 03_vendas_stock.sql. Idempotente.
-- =========================================================================

alter table public.produtos add column if not exists foto_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos_produtos', 'fotos_produtos', true, 2097152,
        array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Políticas do Storage (tabela storage.objects, com RLS ligado pelo Supabase).
-- A leitura pública vem do bucket ser "public" (URL /object/public/...);
-- listar ficheiros pela API fica só para treinadores.
drop policy if exists fotos_produtos_ler on storage.objects;
create policy fotos_produtos_ler on storage.objects for select to authenticated
  using (bucket_id = 'fotos_produtos' and public.is_treinador());

drop policy if exists fotos_produtos_enviar on storage.objects;
create policy fotos_produtos_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos_produtos' and public.is_treinador());

drop policy if exists fotos_produtos_alterar on storage.objects;
create policy fotos_produtos_alterar on storage.objects for update to authenticated
  using (bucket_id = 'fotos_produtos' and public.is_treinador())
  with check (bucket_id = 'fotos_produtos' and public.is_treinador());

drop policy if exists fotos_produtos_apagar on storage.objects;
create policy fotos_produtos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'fotos_produtos' and public.is_treinador());
