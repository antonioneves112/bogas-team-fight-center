-- =========================================================================
-- 10_MOTIVO_MANUTENCAO.SQL — Motivo dos "Custos de Manutenção"
--
-- Guarda porque é que o atleta não treina no mês em que paga a manutenção
-- (Lesão, Férias, Doença, Trabalho/Estudos, Outro). Só se usa nesse tipo de
-- fatura; nas outras fica a null. Só acrescenta uma coluna. Idempotente.
-- =========================================================================

alter table public.mensalidades add column if not exists motivo text;

alter table public.mensalidades drop constraint if exists mensalidades_motivo_tamanho;
alter table public.mensalidades add constraint mensalidades_motivo_tamanho
  check (motivo is null or char_length(motivo) <= 60);
