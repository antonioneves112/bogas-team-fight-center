/* JS/seletor.js - LISTAS DE ESCOLHA COM O TEMA DO SITE
 *
 * A lista que se abre num <select> é desenhada pelo sistema (Android, iOS,
 * Windows) e não aceita CSS. Aqui cada <select> ganha um botão com o aspeto
 * dos outros campos e, ao tocar, abre um painel do site com as opções:
 * no telemóvel sobe de baixo (fácil de usar com o polegar), no computador
 * aparece ao centro.
 *
 * O <select> original CONTINUA no formulário (invisível, por baixo do botão):
 * o valor, o "required", os eventos "change" e todo o código existente
 * continuam a funcionar sem alterações. O botão segue o select sozinho quando
 * o código muda o valor, as opções ou o "disabled".
 */

const VALOR = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
const INDICE = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex");

let painel = null; // um só painel para todas as listas
let aberto = null; // { select, botao } da lista aberta

function criarElemento(tag, classe, atributos = {}) {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  Object.entries(atributos).forEach(([k, v]) => el.setAttribute(k, v));
  return el;
}

const titulos = new WeakMap(); // select -> título do painel

function labelDe(select) {
  return (
    (select.id && document.querySelector(`label[for="${CSS.escape(select.id)}"]`)) ||
    select.closest(".form-group")?.querySelector("label") ||
    null
  );
}

// Texto do rótulo sem as notas entre parênteses (<span class="rotulo-opcional">).
function tituloDe(select, label) {
  const soTexto = label
    ? [...label.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join(" ").trim()
    : "";
  return soTexto || label?.textContent.trim() || select.title || "Escolhe uma opção";
}

// ---------------------------------------------------------------------------
// PAINEL (criado uma vez)
// ---------------------------------------------------------------------------
function obterPainel() {
  if (painel) return painel;
  const fundo = criarElemento("div", "seletor-fundo hidden");
  const caixa = criarElemento("div", "seletor-painel", { role: "dialog", "aria-modal": "true", "aria-labelledby": "seletorTitulo" });
  const cabecalho = criarElemento("div", "seletor-cabecalho");
  const titulo = criarElemento("strong", "seletor-titulo", { id: "seletorTitulo" });
  const fechar = criarElemento("button", "seletor-fechar", { type: "button", "aria-label": "Fechar" });
  fechar.innerHTML = "<i class='bx bx-x'></i>";
  const lista = criarElemento("div", "seletor-opcoes", { role: "listbox", "aria-labelledby": "seletorTitulo" });
  cabecalho.append(titulo, fechar);
  caixa.append(cabecalho, lista);
  fundo.append(caixa);
  document.body.append(fundo);

  // Toque fora do painel ou no X fecha.
  fundo.addEventListener("click", (ev) => {
    if (ev.target === fundo || ev.target.closest(".seletor-fechar")) fecharLista();
  });
  lista.addEventListener("click", (ev) => {
    const opcao = ev.target.closest(".seletor-opcao");
    if (opcao && !opcao.disabled) escolher(Number(opcao.dataset.indice));
  });
  fundo.addEventListener("keydown", teclasDoPainel);

  painel = { fundo, titulo, lista };
  return painel;
}

function teclasDoPainel(ev) {
  if (ev.key === "Escape") {
    ev.preventDefault();
    ev.stopPropagation();
    fecharLista();
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(ev.key)) return;
  ev.preventDefault();
  const opcoes = [...painel.lista.querySelectorAll(".seletor-opcao:not(:disabled)")];
  if (!opcoes.length) return;
  const atual = opcoes.indexOf(document.activeElement);
  let proxima = 0;
  if (ev.key === "ArrowDown") proxima = Math.min(opcoes.length - 1, atual + 1);
  if (ev.key === "ArrowUp") proxima = Math.max(0, atual - 1);
  if (ev.key === "End") proxima = opcoes.length - 1;
  opcoes[proxima].focus();
}

function abrirLista(select, botao) {
  if (select.disabled) return;
  const { fundo, titulo, lista } = obterPainel();
  titulo.textContent = titulos.get(select);
  lista.replaceChildren(
    ...[...select.options]
      .map((opcao, indice) => ({ opcao, indice }))
      .filter(({ opcao }) => !opcao.hidden)
      .map(({ opcao, indice }) => {
        const selecionada = indice === INDICE.get.call(select);
        const item = criarElemento("button", `seletor-opcao${opcao.value === "" ? " seletor-opcao-vazia" : ""}`, {
          type: "button",
          role: "option",
          "aria-selected": String(selecionada),
          "data-indice": String(indice),
        });
        item.disabled = opcao.disabled;
        const texto = criarElemento("span", "seletor-opcao-texto");
        texto.textContent = opcao.textContent;
        const visto = criarElemento("i", "bx bx-check seletor-visto", { "aria-hidden": "true" });
        item.append(texto, visto);
        return item;
      }),
  );
  aberto = { select, botao };
  botao.setAttribute("aria-expanded", "true");
  botao.closest(".seletor")?.classList.add("seletor-ativo");
  fundo.classList.remove("hidden");
  document.body.classList.add("seletor-sem-scroll");
  const alvo = lista.querySelector('.seletor-opcao[aria-selected="true"]:not(:disabled)') || lista.querySelector(".seletor-opcao:not(:disabled)");
  alvo?.focus();
  alvo?.scrollIntoView({ block: "nearest" });
}

function fecharLista() {
  if (!aberto) return;
  const { botao } = aberto;
  painel.fundo.classList.add("hidden");
  document.body.classList.remove("seletor-sem-scroll");
  botao.setAttribute("aria-expanded", "false");
  botao.closest(".seletor")?.classList.remove("seletor-ativo");
  aberto = null;
  botao.focus();
}

function escolher(indice) {
  const { select } = aberto;
  const mudou = INDICE.get.call(select) !== indice;
  select.selectedIndex = indice;
  fecharLista();
  if (mudou) {
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

// ---------------------------------------------------------------------------
// BOTÃO DE CADA SELECT
// ---------------------------------------------------------------------------
function melhorar(select) {
  select.dataset.seletor = "1";
  const envolvente = criarElemento("div", "seletor");
  const botao = criarElemento("button", "seletor-botao", { type: "button", "aria-haspopup": "listbox", "aria-expanded": "false" });
  const texto = criarElemento("span", "seletor-texto");
  const seta = criarElemento("i", "bx bx-chevron-down seletor-seta", { "aria-hidden": "true" });
  botao.append(texto, seta);
  if (select.id) botao.id = `${select.id}Botao`;
  if (select.title) botao.title = select.title;

  select.before(envolvente);
  envolvente.append(select, botao);
  select.classList.add("seletor-nativo");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");

  const label = labelDe(select);
  titulos.set(select, tituloDe(select, label));
  if (label?.htmlFor === select.id && botao.id) label.htmlFor = botao.id; // tocar no rótulo foca o botão

  const atualizar = () => {
    const opcao = select.options[INDICE.get.call(select)];
    texto.textContent = opcao?.textContent || "";
    texto.classList.toggle("seletor-texto-vazio", !opcao || opcao.value === "");
    botao.disabled = select.disabled;
    envolvente.classList.toggle("hidden", select.classList.contains("hidden"));
    if (opcao && opcao.value !== "") envolvente.classList.remove("seletor-invalido");
  };

  // O código do site faz `select.value = ...` sem lançar "change": apanha isso.
  Object.defineProperty(select, "value", {
    configurable: true,
    get() {
      return VALOR.get.call(this);
    },
    set(v) {
      VALOR.set.call(this, v);
      atualizar();
    },
  });
  Object.defineProperty(select, "selectedIndex", {
    configurable: true,
    get() {
      return INDICE.get.call(this);
    },
    set(v) {
      INDICE.set.call(this, v);
      atualizar();
    },
  });

  // Opções trocadas por innerHTML, "disabled" ou "hidden" mudados.
  new MutationObserver(atualizar).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "class", "selected"] });
  select.addEventListener("change", atualizar);
  select.form?.addEventListener("reset", () => setTimeout(atualizar));
  // Formulário enviado sem escolher: marca o campo a vermelho.
  select.addEventListener("invalid", () => envolvente.classList.add("seletor-invalido"));
  select.addEventListener("focus", () => botao.focus());
  botao.addEventListener("click", () => abrirLista(select, botao));

  atualizar();
}

export function melhorarSelects(raiz = document) {
  raiz.querySelectorAll("select:not([data-seletor])").forEach(melhorar);
}
