/* JS/config.js - CONFIGURAÇÃO ÚNICA (um só sítio para URLs e chaves públicas) */

// Chave PUBLICÁVEL: pode estar no browser. A proteção dos dados é feita pelo RLS
// e pelas funções portal_* na base de dados (ver supabase/migracoes).
export const SUPABASE_URL = "https://lvtodcvtsetapgimkmtl.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_Tv4Hlj5CgW-ZglgDh9JqHQ_I_IQDPTm";

export const PUBLIC_VAPID_KEY =
  "BDlSFCtWMO00daEMrL5sLutOo9iw7KfQ_KlxFvL24zhmvPcA2Cn-M8qez3pJgQQzgzeCi8Pwho7s8Ii1-_cDvXo";

export const WEBHOOK_MAKE_URL =
  "https://hook.eu1.make.com/vswq8ii3485yoqzndxuwiriuy2vxg6yy";

export const EMAIL_ADMIN = "antonio.carlos.cosme.boturao@gmail.com";

export const CHAVE_TOKEN_PORTAL = "bogas_portal_token";

// Página para instalar a app (vai no email de boas-vindas, campo link_instalar_app).
export const LINK_INSTALAR_APP = "https://www.bogasteamkickboxing.pt/instalar.html";
