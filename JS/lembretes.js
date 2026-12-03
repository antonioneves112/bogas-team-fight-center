/* JS/lembretes.js - AVISOS AUTOMÁTICOS DE MENSALIDADE (dias 1, 3 e 8)
 *
 * A base de dados decide quem recebe e garante que cada aviso só sai uma vez
 * por mês (supabase/migracoes/07_lembretes_mensalidade.sql). O pg_cron cria as
 * notificações às 09:00; o dashboard, ao abrir, cria-as se faltarem e envia o
 * push para o telemóvel (a função de push precisa da sessão de um treinador).
 */
import { supabase, db } from "./supabase.js";
import { mostrarAviso } from "./toast.js";

const PUSH_EM_SIMULTANEO = 5;

export async function enviarLembretesMensalidade() {
  let lembrete;
  try {
    lembrete = await db(supabase.rpc("lembrete_mensalidade_push"));
  } catch (err) {
    // Migração 07 ainda por correr ou sem rede: o resto do dashboard segue normal.
    console.warn("Lembretes de mensalidade:", err?.message || err);
    return;
  }
  const socios = lembrete?.socios || [];
  if (!socios.length) return;

  for (let i = 0; i < socios.length; i += PUSH_EM_SIMULTANEO) {
    await Promise.all(
      socios.slice(i, i + PUSH_EM_SIMULTANEO).map((socioId) =>
        supabase.functions
          .invoke("notificar-alvo", { body: { socio_id: socioId, titulo: lembrete.titulo, mensagem: lembrete.mensagem } })
          .catch((erro) => console.warn("Aviso Push:", erro)),
      ),
    );
  }
  mostrarAviso(
    "Lembrete de mensalidade",
    `O aviso do dia ${lembrete.etapa} foi enviado a ${socios.length} sócio${socios.length === 1 ? "" : "s"} com a mensalidade por pagar.`,
    "sucesso",
  );
}
