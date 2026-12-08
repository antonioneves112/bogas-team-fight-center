-- =========================================================================
-- 09_CUSTOS_MANUTENCAO.SQL — Novo tipo de fatura "Custos de Manutenção"
--
-- Atleta que não pode treinar num mês mas paga 15€ para manter o lugar.
-- A fatura cobre o mês tal como a mensalidade: quem a tem paga não recebe
-- os avisos automáticos de mensalidade por pagar (e uma pendente lançada conta).
-- Só redefine _socios_mensalidade_por_pagar (07). Requer 07. Idempotente.
-- =========================================================================

create or replace function public._socios_mensalidade_por_pagar(p_mes text)
returns setof bigint
language sql
stable
security definer
set search_path = public
as $$
  select s.id
  from public.socios s
  where coalesce(s.modalidade, '') not in ('Aulas Particulares', 'Aula Particular')
    and (
      exists (
        select 1 from public.mensalidades m
        where m.socio_id = s.id and m.mes_ano = p_mes and m.estado = 'Pendente'
          and coalesce(m.tipo, 'Mensalidade') in ('Mensalidade', 'Rendimento', 'Custos de Manutenção')
      )
      or (
        s.estado = 'Ativo'
        and coalesce(to_char(s.data_inscricao, 'YYYY-MM'), '0000-00') <= p_mes
        and not exists (
          select 1 from public.socio_congelamentos c
          where c.socio_id = s.id and c.mes_inicio <= p_mes and c.mes_fim >= p_mes
        )
        and not exists (
          select 1 from public.mensalidades m
          where m.socio_id = s.id and m.mes_ano = p_mes and m.estado = 'Pago'
            and coalesce(m.tipo, 'Mensalidade') in ('Mensalidade', 'Rendimento', 'Custos de Manutenção')
        )
      )
    );
$$;

revoke execute on function public._socios_mensalidade_por_pagar(text) from public, anon, authenticated;
