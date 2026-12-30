-- =========================================================================
-- 11_MOTIVOS_SEM_SAUDE.SQL — RGPD: deixar de guardar dados de saúde
--
-- "Lesão" e "Doença" são dados de saúde (categoria especial, art. 9.º RGPD).
-- Os motivos dos congelamentos e dos Custos de Manutenção passam a ser
-- neutros (Pausa, Férias, Trabalho/Estudos, Outro) e os registos antigos são
-- convertidos para "Pausa". Idempotente.
-- =========================================================================

-- Congelamentos: converter e trocar a regra dos motivos permitidos.
update public.socio_congelamentos set motivo = 'Pausa' where motivo = 'Lesão';

do $$
declare
  v_nome text;
begin
  -- A regra original (05) não tem nome fixo: procura-a pela coluna "motivo".
  for v_nome in
    select con.conname
    from pg_constraint con
    join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
    where con.conrelid = 'public.socio_congelamentos'::regclass
      and con.contype = 'c'
      and att.attname = 'motivo'
  loop
    execute format('alter table public.socio_congelamentos drop constraint %I', v_nome);
  end loop;
end $$;

alter table public.socio_congelamentos add constraint socio_congelamentos_motivo_check
  check (motivo in ('Pausa', 'Férias', 'Trabalho/Estudos', 'Outro'));

-- Custos de Manutenção: converter os motivos antigos.
update public.mensalidades set motivo = 'Pausa' where motivo in ('Lesão', 'Doença');
