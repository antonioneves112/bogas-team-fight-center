-- =========================================================================
-- 08_PUSH_AUTOMATICO.SQL — Push dos avisos de mensalidade com a app FECHADA
--
-- Todos os dias às 09:05 UTC o pg_cron chama a Edge Function
-- "notificacoes-agendadas" (supabase/functions/notificacoes-agendadas), que:
--   1. gera o aviso do dia, se faltar (mesma lógica da migração 07);
--   2. envia o push para o telemóvel de cada sócio com a mensalidade por pagar.
-- Cada push sai uma só vez (coluna push_em); o dashboard continua de reserva.
--
-- Segurança: a função só aceita pedidos com o segredo "cron_lembretes", que é
-- gerado aqui, fica numa tabela sem acesso público e só o pg_cron e a função
-- (service_role) o lêem. Não há nenhuma chave para copiar à mão.
--
-- Também desliga a agenda ANTIGA da mesma função (dias 1, 4 e 8, textos antigos),
-- para os sócios não receberem avisos a dobrar.
-- Requer 07_lembretes_mensalidade.sql. Idempotente.
-- =========================================================================

create table if not exists public._segredos (
  nome text primary key,
  valor text not null
);
alter table public._segredos enable row level security;
revoke all on public._segredos from public, anon, authenticated;
grant select on public._segredos to service_role;

insert into public._segredos (nome, valor)
values ('cron_lembretes', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (nome) do nothing;

-- Reserva (uma só vez) o push do aviso de hoje e devolve a quem enviar.
create or replace function public._reclamar_push_lembrete(p_hoje date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_mes text := to_char(p_hoje, 'YYYY-MM');
  v_dia int := extract(day from p_hoje)::int;
  v_etapa int := case when v_dia between 1 and 2 then 1 when v_dia between 3 and 7 then 3 when v_dia = 8 then 8 end;
  v_linha public.lembretes_mensalidade;
begin
  if v_etapa is null then return null; end if;
  perform public.gerar_lembrete_mensalidade(p_hoje);

  update public.lembretes_mensalidade
  set push_em = now()
  where mes = v_mes and etapa = v_etapa and push_em is null
  returning * into v_linha;
  if v_linha.id is null then return null; end if;

  return jsonb_build_object('etapa', v_linha.etapa, 'titulo', v_linha.titulo,
    'mensagem', v_linha.mensagem, 'socios', to_jsonb(v_linha.socios));
end;
$$;

-- Dashboard (treinador com login).
create or replace function public.lembrete_mensalidade_push(
  p_hoje date default (now() at time zone 'Europe/Lisbon')::date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not public.is_treinador() then raise exception 'SEM_PERMISSAO'; end if;
  return public._reclamar_push_lembrete(p_hoje);
end;
$$;

-- Edge Function (service_role).
create or replace function public.lembrete_mensalidade_push_servico(
  p_hoje date default (now() at time zone 'Europe/Lisbon')::date)
returns jsonb
language sql
volatile
security definer
set search_path = public
as $$
  select public._reclamar_push_lembrete(p_hoje);
$$;

revoke execute on function public._reclamar_push_lembrete(date) from public, anon, authenticated;
revoke execute on function public.lembrete_mensalidade_push_servico(date) from public, anon, authenticated;
grant execute on function public.lembrete_mensalidade_push_servico(date) to service_role;
revoke execute on function public.lembrete_mensalidade_push(date) from public, anon;
grant execute on function public.lembrete_mensalidade_push(date) to authenticated;

-- Agenda: desliga a antiga e chama a função nova às 09:05 UTC (depois de o
-- aviso ser gerado às 09:00 pela migração 07).
do $$
declare
  v_job record;
begin
  create extension if not exists pg_net;
  create extension if not exists pg_cron;

  for v_job in select jobid from cron.job
               where command ilike '%notificacoes-agendadas%' or jobname = 'bogas-push-lembretes'
  loop
    perform cron.unschedule(v_job.jobid);
  end loop;

  perform cron.schedule('bogas-push-lembretes', '5 9 * * *', $cmd$
    select net.http_post(
      url := 'https://lvtodcvtsetapgimkmtl.supabase.co/functions/v1/notificacoes-agendadas',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (select valor from public._segredos where nome = 'cron_lembretes')),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000)
  $cmd$);
exception when others then
  raise notice 'pg_cron/pg_net indisponível (%): o push sai quando um treinador abrir o dashboard.', sqlerrm;
end;
$$;

-- Para confirmar (correr à parte): deve mostrar as duas agendas, 09:00 e 09:05.
--   select jobname, schedule, active from cron.job where jobname like 'bogas-%';
