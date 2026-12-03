/* JS/instalar.js - PÁGINA "INSTALAR A APP" (instalar.html)
 *
 * É o link do email de boas-vindas e do portal. Mostra só o que serve ao
 * telemóvel de quem a abre:
 *   - já instalada / aberta como app  -> "já tens" + abrir o portal
 *   - Android com Chrome             -> botão que instala com um toque
 *   - Android sem esse botão          -> abrir no Chrome + passos pelo menu ⋮
 *   - iPhone no Safari                -> passos "Partilhar > Ecrã principal"
 *   - iPhone noutra app (Gmail, etc.) -> copiar o link e abrir no Safari
 *   - computador                      -> abrir no telemóvel
 */
(() => {
  const $ = (id) => document.getElementById(id);
  const ua = navigator.userAgent;
  const ESPERA_BOTAO_MS = 4000; // tempo para o Chrome autorizar a instalação

  const naApp = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  const iOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  // Browsers "dentro de apps" e outros browsers do iPhone não instalam apps web.
  const iOSForaDoSafari = iOS && /CriOS|FxiOS|EdgiOS|GSA\/|FBAN|FBAV|Instagram|Line\/|GoogleApp/i.test(ua);

  let pedidoInstalacao = null;

  function mostrar(id) {
    document.querySelectorAll(".instalar-estado").forEach((el) => el.classList.toggle("hidden", el.id !== id));
    const comCopiar = ["estadoIOSOutro", "estadoAndroidManual"].includes(id);
    $("btnCopiarLink").classList.toggle("hidden", !comCopiar);
  }

  function prepararAndroidManual() {
    // Abre esta mesma página diretamente no Chrome (sai do Gmail, Instagram...).
    const destino = `${location.host}${location.pathname}`;
    $("linkAbrirChrome").href = `intent://${destino}#Intent;scheme=https;package=com.android.chrome;end`;
    mostrar("estadoAndroidManual");
  }

  function botaoPronto() {
    const btn = $("btnInstalar");
    btn.disabled = false;
    btn.querySelector("i").className = "bx bx-download";
    $("textoInstalar").textContent = "Instalar App";
  }

  if (naApp) {
    mostrar("estadoInstalada");
  } else if (iOS) {
    mostrar(iOSForaDoSafari ? "estadoIOSOutro" : "estadoIOS");
  } else if (android) {
    mostrar("estadoAndroid");
    // Se o Chrome não der autorização (browser dentro de outra app ou outro
    // browser), passa para as instruções manuais.
    setTimeout(() => {
      if (!pedidoInstalacao) prepararAndroidManual();
    }, ESPERA_BOTAO_MS);
  } else {
    mostrar("estadoComputador");
  }

  window.addEventListener("beforeinstallprompt", (ev) => {
    ev.preventDefault();
    pedidoInstalacao = ev;
    if (android || !iOS) {
      mostrar("estadoAndroid");
      botaoPronto();
    }
  });

  window.addEventListener("appinstalled", () => {
    pedidoInstalacao = null;
    mostrar("estadoInstalada");
  });

  $("btnInstalar").addEventListener("click", async () => {
    if (!pedidoInstalacao) return;
    const btn = $("btnInstalar");
    btn.disabled = true;
    try {
      await pedidoInstalacao.prompt();
      const { outcome } = await pedidoInstalacao.userChoice;
      if (outcome === "accepted") mostrar("estadoInstalada");
    } catch (erro) {
      console.error("Erro na instalação:", erro);
    } finally {
      pedidoInstalacao = null;
      // O Chrome só autoriza um pedido por visita: se recusou, mostra o caminho manual.
      if (!$("estadoInstalada").classList.contains("hidden")) return;
      prepararAndroidManual();
    }
  });

  $("btnCopiarLink").addEventListener("click", async () => {
    const link = `${location.origin}${location.pathname}`;
    try {
      await navigator.clipboard.writeText(link);
      $("textoCopiar").textContent = "Link copiado!";
    } catch {
      // Sem acesso à área de transferência: mostra o link para copiar à mão.
      $("textoCopiar").textContent = link;
    }
  });
})();
