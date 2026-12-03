// supabase/functions/notificacoes-agendadas — PUSH DOS AVISOS DE MENSALIDADE
//
// Chamada todos os dias às 09:05 UTC pelo pg_cron (migração 08_push_automatico.sql).
// Quem recebe, os textos e o "só uma vez por mês" são decididos na base de dados
// (migração 07: gerar_lembrete_mensalidade). Aqui só se envia o push para o
// telemóvel, que chega mesmo com a app fechada (service worker: sw.js "push").
//
// Segredos (Supabase → Edge Functions → Secrets):
//   VAPID_PRIVATE_KEY  chave privada do push (par da pública abaixo e do config.js)
// O pedido tem de trazer o cabeçalho x-cron-secret igual a _segredos.cron_lembretes.
// Publicar: supabase functions deploy notificacoes-agendadas --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const VAPID_PUBLICA = "BDlSFCtWMO00daEMrL5sLutOo9iw7KfQ_KlxFvL24zhmvPcA2Cn-M8qez3pJgQQzgzeCi8Pwho7s8Ii1-_cDvXo";
const ICONE = "https://www.bogasteamkickboxing.pt/img/icones/icon-192.png";

const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

// Comparação em tempo constante (não revela o segredo pelo tempo de resposta).
function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

Deno.serve(async (req: Request) => {
  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false },
    });

    const { data: segredo, error: erroSegredo } = await supabase
      .from("_segredos")
      .select("valor")
      .eq("nome", "cron_lembretes")
      .maybeSingle();
    if (erroSegredo || !segredo?.valor || !iguais(req.headers.get("x-cron-secret") ?? "", segredo.valor)) {
      return resposta({ erro: "Não autorizado" }, 401);
    }

    const privada = Deno.env.get("VAPID_PRIVATE_KEY");
    if (!privada) return resposta({ erro: "Falta o segredo VAPID_PRIVATE_KEY" }, 500);
    webpush.setVapidDetails("mailto:admin@bogasteam.pt", VAPID_PUBLICA, privada);

    // Gera o aviso de hoje (se faltar) e reserva o push: só um pedido o recebe.
    const { data: lembrete, error } = await supabase.rpc("lembrete_mensalidade_push_servico");
    if (error) throw error;
    const socios: number[] = lembrete?.socios ?? [];
    if (!socios.length) return resposta({ ok: true, enviados: 0, motivo: "Sem aviso por enviar hoje" });

    const { data: subs, error: erroSubs } = await supabase
      .from("push_subscriptions")
      .select("socio_id, subscricao")
      .in("socio_id", socios);
    if (erroSubs) throw erroSubs;

    const payload = JSON.stringify({ title: lembrete.titulo, body: lembrete.mensagem, icon: ICONE });
    let enviados = 0;
    let expirados = 0;
    await Promise.all(
      (subs ?? []).map(async (linha) => {
        try {
          const sub = typeof linha.subscricao === "string" ? JSON.parse(linha.subscricao) : linha.subscricao;
          await webpush.sendNotification(sub, payload);
          enviados++;
        } catch (err) {
          // Telemóvel que desinstalou a app ou recusou: apaga essa inscrição.
          if (err?.statusCode === 404 || err?.statusCode === 410) {
            expirados++;
            await supabase.from("push_subscriptions").delete().eq("socio_id", linha.socio_id).eq("subscricao", linha.subscricao);
          } else {
            console.error("Push falhou:", err?.statusCode, err?.body || err?.message);
          }
        }
      }),
    );

    return resposta({ ok: true, etapa: lembrete.etapa, socios: socios.length, enviados, expirados });
  } catch (e) {
    console.error(e);
    return resposta({ erro: e?.message ?? String(e) }, 500);
  }
});
