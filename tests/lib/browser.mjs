// Abre o Chrome instalado no computador (sem descarregar browsers) e recolhe erros das páginas.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const CAMINHOS_CHROME = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

export async function abrirBrowser() {
  const executablePath = process.env.CHROME_PATH || CAMINHOS_CHROME.find((c) => fs.existsSync(c));
  if (!executablePath) throw new Error("Chrome não encontrado. Define CHROME_PATH.");
  return chromium.launch({ executablePath, headless: true });
}

export const TELEMOVEL = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
export const DESKTOP = { viewport: { width: 1366, height: 800 } };

// Ficheiros externos (supabase-js, fontes, ícones) vêm da internet só na primeira vez e
// ficam em tests/.cache-cdn/. Antes, cada teste descarregava-os e, com a rede lenta, a
// página não acabava de carregar e o teste falhava por timeout (falsos alarmes).
const CDN = /^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;
const PASTA_CACHE = fileURLToPath(new URL("../.cache-cdn/", import.meta.url));

async function servirDaCache(route) {
  const url = route.request().url();
  const base = path.join(PASTA_CACHE, createHash("sha1").update(url).digest("hex"));
  try {
    const meta = JSON.parse(fs.readFileSync(`${base}.json`, "utf8"));
    return await route.fulfill({ status: 200, headers: meta.headers, body: fs.readFileSync(`${base}.bin`) });
  } catch {
    // ainda não está na cache: vai buscar
  }
  try {
    const resposta = await route.fetch({ timeout: 30000 });
    const body = await resposta.body();
    const h = resposta.headers();
    const headers = { "content-type": h["content-type"] || "application/octet-stream", "access-control-allow-origin": "*" };
    if (resposta.ok()) {
      fs.mkdirSync(PASTA_CACHE, { recursive: true });
      fs.writeFileSync(`${base}.bin`, body);
      fs.writeFileSync(`${base}.json`, JSON.stringify({ url, headers }));
    }
    return await route.fulfill({ status: resposta.status(), headers, body });
  } catch {
    return route.abort();
  }
}

// Cria um contexto isolado, com o simulador do Supabase instalado e recolha de erros.
export async function novoContexto(browser, { dispositivo = TELEMOVEL, mock, scriptInicial } = {}) {
  const contexto = await browser.newContext({ ...dispositivo, serviceWorkers: "block", locale: "pt-PT" });
  await contexto.route(CDN, servirDaCache);
  if (mock) await mock.instalar(contexto);
  if (scriptInicial) await contexto.addInitScript(scriptInicial);
  const registo = { erros: [], consola: [], falhas404: [], bytes: 0, pedidos: [] };
  contexto.on("page", (p) => ligarRegisto(p, registo));
  return { contexto, registo };
}

function ligarRegisto(pagina, registo) {
  pagina.on("pageerror", (e) => registo.erros.push(e.message));
  pagina.on("console", (m) => {
    if (m.type() === "error") registo.consola.push(m.text());
  });
  pagina.on("response", async (r) => {
    const url = r.url();
    registo.pedidos.push(url);
    if (r.status() === 404 && url.startsWith("http://127.0.0.1")) registo.falhas404.push(url);
    const tamanho = Number(r.headers()["content-length"] || 0);
    registo.bytes += tamanho;
  });
}

export async function abrirPagina(contexto, url, esperaMs = 1500) {
  const pagina = await contexto.newPage();
  await pagina.goto(url, { waitUntil: "load", timeout: 60000 });
  await pagina.waitForTimeout(esperaMs);
  return pagina;
}

// Espera que o dashboard esteja pronto, em vez de um tempo fixo (que falhava com o PC ocupado):
// eventos registados (o mês do filtro só é preenchido depois disso) e a tabela de sócios carregada.
export async function esperarDashboard(pagina, timeout = 20000) {
  await pagina.waitForFunction(() => {
    const mes = document.getElementById("filtroMesMensalidade")?.value;
    const tabela = document.getElementById("tabelaSocios")?.textContent || "";
    return mes && !tabela.includes("A carregar");
  }, null, { timeout });
  await pagina.waitForTimeout(400); // mensalidades e aulas carregam em paralelo
}
