// supabase/functions/foto-atleta — FOTO DO ATLETA NO PORTAL (bucket privado)
//
// O bucket "fotos_socios" é PRIVADO (migração 12_fotos_socios_privadas.sql).
// O portal não usa Supabase Auth: envia o token da sessão do atleta e esta função
//   1. valida-o na BD (portal_foto_path -> _socio_da_sessao: hash SHA-256 + validade);
//   2. devolve um URL assinado, válido 1 hora, SÓ para a foto desse atleta.
// Sem token válido não devolve nada. O browser nunca tem acesso direto ao bucket.
//
// Publicar: supabase functions deploy foto-atleta --no-verify-jwt
// (a chave do site é "publishable", não é um JWT; a segurança é o token do portal.)
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const VALIDADE_SEGUNDOS = 60 * 60;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resposta({ erro: "METODO" }, 405);

  try {
    const { token } = await req.json().catch(() => ({ token: null }));
    if (typeof token !== "string" || token.length < 30 || token.length > 200) {
      return resposta({ erro: "SESSAO_INVALIDA" }, 401);
    }

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false },
    });

    const { data: caminho, error } = await supabase.rpc("portal_foto_path", { p_token: token });
    if (error) {
      return error.message?.includes("SESSAO_INVALIDA")
        ? resposta({ erro: "SESSAO_INVALIDA" }, 401)
        : resposta({ erro: "ERRO" }, 500);
    }
    if (!caminho) return resposta({ url: null });

    const { data: assinado, error: erroAssinar } = await supabase.storage
      .from("fotos_socios")
      .createSignedUrl(caminho, VALIDADE_SEGUNDOS);
    if (erroAssinar) return resposta({ url: null });

    return resposta({ url: assinado.signedUrl });
  } catch {
    return resposta({ erro: "ERRO" }, 500);
  }
});
