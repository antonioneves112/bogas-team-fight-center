/* JS/mensalidades.js - GESTÃO DE MENSALIDADES (Versão Final c/ Ordem Descendente) */
import { supabase, db } from "./supabase.js";
import { state } from "./state.js";
import { formatarNomeCurto, extrairPreco, escapeHTML, MESES_PT, TIPO_MANUTENCAO, VALOR_MANUTENCAO } from "./helpers.js";
import { carregarGuerreiros } from "./socios.js";
import { mostrarAviso } from "./toast.js";
import { WEBHOOK_MAKE_URL } from "./config.js";

// 🥊 VARIÁVEIS DE CONTROLO DE PAGINAÇÃO
let paginaAtualMens = 1;
const ITENS_POR_PAGINA_MENS = 40;

export function renderizarTabelaMensalidades(lista, manterPagina = false) {
  const tabelaMensalidades = document.getElementById("tabelaMensalidades");
  const filtroMes = document.getElementById("filtroMesMensalidade");
  tabelaMensalidades.innerHTML = "";

  if (!manterPagina) paginaAtualMens = 1;

  let totalGeral = 0;
  const listaAtivos = lista.filter((m) => m.socios?.estado !== "Inativo");

  if (listaAtivos.length === 0) {
    tabelaMensalidades.innerHTML =
      '<tr><td colspan="7" class="celula-centro">Nenhum registo de atletas ativos.</td></tr>';
    return;
  }

  listaAtivos.forEach((m) => {
    totalGeral += extrairPreco(m.valor);
  });

  const mesReferencia = filtroMes.value;
  const fragment = document.createDocumentFragment();

  const limiteAtual = paginaAtualMens * ITENS_POR_PAGINA_MENS;
  const listaPaginada = listaAtivos.slice(0, limiteAtual);

  listaPaginada.forEach((m) => {
    const isPago = m.estado === "Pago";
    const badgeClass = isPago ? "badge-pago" : "badge-pendente";
    const isNovoNoMes =
      m.socios?.data_inscricao &&
      m.socios.data_inscricao.startsWith(mesReferencia);
    const classeNeon = isNovoNoMes ? "neon-destaque" : "";

    // 🥊 TÁTICA DAS LABELS: "Data:" para aulas e "PERÍODO / DATA" para mensalidades
    const isAula = m.tipo && m.tipo.trim() === "Aula Particular";
    const labelTempo = "Data";

    const e = escapeHTML;
    let displayTempo = e(m.mes_ano);

    // Constrói o visual do Dia e Hora para as Aulas (empilhado)
    if (isAula && m.dia_aula) {
      displayTempo = `<div>${e(m.dia_aula)}</div>`;
      if (m.hora_aula) {
        displayTempo += `<div class="hora-aula-tabela">
                            <i class='bx bx-time'></i> ${e(String(m.hora_aula).substring(0, 5))}
                         </div>`;
      }
    }

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td data-label="${labelTempo}" class="${classeNeon}">${displayTempo}</td>
      <td data-label="Sócio" class="${classeNeon} celula-nome">${e(formatarNomeCurto(m.socios?.nome))}</td>
      <td data-label="Tipo" class="${classeNeon}">${e(m.tipo || "Mensalidade")}${m.tipo === TIPO_MANUTENCAO && m.motivo ? ` · ${e(m.motivo)}` : ""}</td>
      <td data-label="Modalidade" class="${classeNeon}">${e(m.socios?.modalidade || "N/A")}</td>
      <td data-label="Valor" class="${classeNeon}">${e(m.valor)}€</td>
      <td data-label="Estado"><span class="badge ${badgeClass}">${e(m.estado)}</span></td>
      <td data-label="Ações">
        <div class="acoes-linha">
          <button class="btn-acao btn-edit-mensalidade" data-id="${e(m.id)}"><i class='bx bx-edit'></i></button>
          <button class="btn-acao btn-delete-mensalidade" data-id="${e(m.id)}"><i class='bx bx-trash'></i></button>
        </div>
      </td>`;
    fragment.appendChild(tr);
  });

  if (limiteAtual < listaAtivos.length) {
    const trMore = document.createElement("tr");
    trMore.innerHTML = `
      <td colspan="7">
        <button class="btn-tatico btn-small btn-carregar-mais-mens" aria-label="Carregar mais" title="Carregar mais">
          <i class='bx bx-chevron-down bx-fade-down'></i>
        </button>
      </td>`;
    fragment.appendChild(trMore);
  }

  const trTotal = document.createElement("tr");
  trTotal.className = "linha-total";
  trTotal.innerHTML = `
    <td colspan="4" class="total-rotulo">TOTAL FATURADO (ATIVOS):</td>
    <td>${totalGeral.toFixed(2)}€</td>
    <td colspan="2"></td>
  `;
  fragment.appendChild(trTotal);
  tabelaMensalidades.appendChild(fragment);
}

export async function carregarMensalidades() {
  const tabelaMensalidades = document.getElementById("tabelaMensalidades");
  const filtroMes = document.getElementById("filtroMesMensalidade");
  tabelaMensalidades.innerHTML =
    '<tr><td colspan="7">A carregar registos...</td></tr>';

  const { data: mensalidades, error } = await supabase
    .from("mensalidades")
    .select(
      // "*" e não a lista de colunas: assim o "motivo" (migração 10) vem quando existe e não parte quando não existe.
      `*, socios ( nome, modalidade, telemovel, data_inscricao, estado )`,
    )
    .eq("mes_ano", filtroMes.value);

  if (error) {
    console.error(error);
    tabelaMensalidades.innerHTML =
      '<tr><td colspan="7">Erro ao carregar mensalidades.</td></tr>';
    return;
  }

  if (mensalidades) {
    const apenasAtivos = mensalidades.filter(
      (m) => m.socios?.estado !== "Inativo",
    );

    // ====================================================================
    // 🥊 ORDENAÇÃO QUADRUPLA EM CASCATA (COM DATA DESCENDENTE)
    // ====================================================================
    apenasAtivos.sort((a, b) => {
      // 1. Ordem Alfabética (Nome do Sócio de A a Z)
      const nomeA = (a.socios?.nome || "").trim();
      const nomeB = (b.socios?.nome || "").trim();
      const comparacaoNome = nomeA.localeCompare(nomeB, "pt");
      if (comparacaoNome !== 0) return comparacaoNome;

      // Helper para converter "DD/MM/YYYY" em número YYYYMMDD
      const converterData = (dataStr) => {
        if (!dataStr) return 0;
        const p = dataStr.split("/");
        if (p.length === 3) return parseInt(`${p[2]}${p[1]}${p[0]}`);
        return 0;
      };

      const diaA = converterData(a.dia_aula);
      const diaB = converterData(b.dia_aula);

      // 2. Ordem por Dia (DESCENDENTE: Mais recente primeiro)
      if (diaA === 0 && diaB !== 0) return 1; // Mensalidade (0) continua no fundo
      if (diaB === 0 && diaA !== 0) return -1;
      if (diaA !== diaB) return diaB - diaA; // 🥊 Tática invertida aqui (B - A)!

      // 3. Ordem por Hora (DESCENDENTE: Ex: 18:00 antes das 10:00)
      const horaA = a.hora_aula || "";
      const horaB = b.hora_aula || "";
      if (horaA !== horaB) return horaB.localeCompare(horaA); // 🥊 Invertido aqui!

      // 4. Desempate final pela ordem de criação
      return b.id - a.id;
    });

    state.mensalidadesAtuais = apenasAtivos;
    paginaAtualMens = 1;
    renderizarTabelaMensalidades(apenasAtivos);

    const totalArrecadado = apenasAtivos
      .filter((m) => m.estado === "Pago")
      .reduce((soma, m) => soma + (parseFloat(m.valor) || 0), 0);
    const elReceita = document.getElementById("totalMensalidade");
    if (elReceita) elReceita.innerText = totalArrecadado.toFixed(2) + " €";
  }
}

export async function prepararSelectSocios() {
  const { data: todos } = await supabase
    .from("socios")
    .select("id, nome, estado")
    .eq("treinador", state.treinadorAtual)
    .order("nome");
  const dataList = document.getElementById("listaSocios");
  if (!dataList) return;
  dataList.innerHTML = "";
  if (todos) {
    todos.forEach((s) => {
      const option = document.createElement("option");
      option.value = `${s.nome}${s.estado === "Inativo" ? " (Inativo)" : ""}`;
      option.setAttribute("data-id", s.id);
      dataList.appendChild(option);
    });
  }
}

// Mostra o "Motivo" só quando o tipo é Custos de Manutenção.
function atualizarCampoMotivo() {
  const eManutencao = document.getElementById("pagamentoTipo")?.value === TIPO_MANUTENCAO;
  document.getElementById("grupoPagamentoMotivo")?.classList.toggle("hidden", !eManutencao);
}

// Coluna "motivo" ainda não existe (migração 10 por correr): PostgREST responde PGRST204, Postgres 42703.
const faltaColunaMotivo = (err) =>
  (err?.code === "PGRST204" || err?.code === "42703") && /motivo/.test(err?.message || "");

async function gravarMensalidade(dados, idEdicao) {
  const pedido = (d) =>
    idEdicao
      ? supabase.from("mensalidades").update(d).eq("id", idEdicao)
      : supabase.from("mensalidades").insert([d]);
  try {
    await db(pedido(dados));
  } catch (err) {
    if (!faltaColunaMotivo(err)) throw err;
    // Sem a migração 10 grava-se o pagamento na mesma; só o motivo fica de fora.
    const { motivo, ...semMotivo } = dados;
    await db(pedido(semMotivo));
    if (motivo) {
      mostrarAviso("Atenção", "Pagamento gravado sem o motivo: falta correr a migração 10 no Supabase.", "erro");
    }
  }
}

export function initMensalidadesEvents() {
  const modalPagamento = document.getElementById("modalPagamento");
  const formNovoPagamento = document.getElementById("formNovoPagamento");
  const tituloModalPagamento = document.querySelector(
    "#modalPagamento .modal-header h3",
  );
  const modalDeleteMensalidade = document.getElementById(
    "modalConfirmDeleteMensalidade",
  );
  const inputSearch = document.getElementById("pagamentoSocioSearch");
  const inputId = document.getElementById("pagamentoSocioId");
  let mensalidadeIdParaEliminar = null;

  document
    .getElementById("tabelaMensalidades")
    ?.addEventListener("click", async (e) => {
      const btnMore = e.target.closest(".btn-carregar-mais-mens");
      if (btnMore) {
        paginaAtualMens++;
        const termo = document
          .getElementById("filtroNomeMensalidade")
          ?.value.toLowerCase();
        const lista = termo
          ? state.mensalidadesAtuais.filter((m) =>
              (m.socios?.nome || "").toLowerCase().includes(termo),
            )
          : state.mensalidadesAtuais;
        renderizarTabelaMensalidades(lista, true);
        return;
      }

      const btnEdit = e.target.closest(".btn-edit-mensalidade");
      if (btnEdit) {
        const m = state.mensalidadesAtuais.find(
          (item) => item.id == btnEdit.dataset.id,
        );
        if (m) {
          state.idMensalidadeEmEdicao = m.id;
          inputSearch.value = m.socios.nome;
          inputId.value = m.socio_id;
          document.getElementById("pagamentoMes").value = m.mes_ano;
          document.getElementById("pagamentoValor").value = m.valor;
          document.getElementById("pagamentoEstado").value = m.estado;
          document.getElementById("pagamentoTipo").value =
            m.tipo || "Mensalidade";
          // Motivos antigos que já não existem na lista (ex.: dados de saúde) passam a "Pausa".
          const selMotivo = document.getElementById("pagamentoMotivo");
          selMotivo.value = m.motivo || "Pausa";
          if (!selMotivo.value) selMotivo.value = "Pausa";
          atualizarCampoMotivo();
          tituloModalPagamento.innerHTML =
            "<i class='bx bx-edit'></i> Editar Pagamento";
          modalPagamento.classList.remove("hidden");
        }
      }

      const btnDel = e.target.closest(".btn-delete-mensalidade");
      if (btnDel) {
        mensalidadeIdParaEliminar = btnDel.dataset.id;
        modalDeleteMensalidade.classList.remove("hidden");
      }
    });

  document
    .getElementById("btnCancelarDeleteMensalidade")
    ?.addEventListener("click", () =>
      modalDeleteMensalidade.classList.add("hidden"),
    );
  document
    .getElementById("btnConfirmarDeleteMensalidade")
    ?.addEventListener("click", async (e) => {
      if (!mensalidadeIdParaEliminar) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await db(
          supabase.from("mensalidades").delete().eq("id", mensalidadeIdParaEliminar),
        );
        mostrarAviso("Eliminado", "Registo apagado.", "sucesso");
        modalDeleteMensalidade.classList.add("hidden");
        mensalidadeIdParaEliminar = null;
        carregarMensalidades();
      } catch (err) {
        // Antes, uma falha ao apagar não mostrava nada.
        mostrarAviso("Erro", `Não foi possível apagar: ${err.message}`, "erro");
      } finally {
        btn.disabled = false;
      }
    });

  // Custos de manutenção: o atleta não treina este mês mas paga o valor fixo.
  document.getElementById("pagamentoTipo")?.addEventListener("change", (e) => {
    if (e.target.value === TIPO_MANUTENCAO) {
      document.getElementById("pagamentoValor").value = VALOR_MANUTENCAO;
    }
    atualizarCampoMotivo();
  });

  inputSearch?.addEventListener("input", (e) => {
    const opt = Array.from(
      document.getElementById("listaSocios")?.options || [],
    ).find((o) => o.value === e.target.value);
    inputId.value = opt ? opt.getAttribute("data-id") : "";
  });

  document
    .getElementById("btnAddPagamento")
    ?.addEventListener("click", async () => {
      state.idMensalidadeEmEdicao = null;
      formNovoPagamento.reset();
      inputId.value = "";
      document.getElementById("pagamentoMes").value = document.getElementById(
        "filtroMesMensalidade",
      ).value;
      tituloModalPagamento.innerHTML =
        "<i class='bx bx-euro'></i> Registar Pagamento";
      atualizarCampoMotivo();
      await prepararSelectSocios();
      modalPagamento.classList.remove("hidden");
    });

  formNovoPagamento?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!inputId.value) {
      mostrarAviso("Atenção", "Sócio inválido!", "erro");
      return;
    }

    const isEdicao = !!state.idMensalidadeEmEdicao;
    const dados = {
      socio_id: inputId.value,
      mes_ano: document.getElementById("pagamentoMes").value,
      valor: parseFloat(
        document
          .getElementById("pagamentoValor")
          .value.toString()
          .replace("€", "")
          .replace(",", ".")
          .trim(),
      ),
      estado: document.getElementById("pagamentoEstado").value,
      tipo: document.getElementById("pagamentoTipo").value,
    };
    // O motivo só faz sentido na manutenção; nos outros tipos limpa-se (ex.: edição que muda de tipo).
    dados.motivo = dados.tipo === TIPO_MANUTENCAO
      ? document.getElementById("pagamentoMotivo").value
      : null;
    if (isNaN(dados.valor)) {
      mostrarAviso("Atenção", "Indica um valor válido.", "erro");
      return;
    }

    // Bloqueia o botão: dois toques rápidos no telemóvel criavam 2 pagamentos e 2 emails.
    const btnGuardar = formNovoPagamento.querySelector('button[type="submit"]');
    if (btnGuardar?.disabled) return;
    if (btnGuardar) btnGuardar.disabled = true;

    try {
      await gravarMensalidade(dados, isEdicao ? state.idMensalidadeEmEdicao : null);

      if (dados.estado === "Pago") {
        await db(
          supabase
            .from("socios")
            .update({ estado: "Ativo" })
            .eq("id", dados.socio_id),
        );

        if (!isEdicao) {
          let nomeMes = dados.mes_ano;
          if (dados.mes_ano && dados.mes_ano.includes("-")) {
            const [, mesNum] = dados.mes_ano.split("-");
            nomeMes = MESES_PT[parseInt(mesNum, 10) - 1];
          }

          const t = "Mensalidade Validada";
          const m = `O teu pagamento referente a ${nomeMes} foi validado.`;

          await db(
            supabase
              .from("notificacoes")
              .insert([
                { socio_id: dados.socio_id, titulo: t, mensagem: m, lida: false },
              ]),
          );
          try {
            await supabase.functions.invoke("notificar-alvo", {
              body: {
                socio_id: parseInt(dados.socio_id, 10),
                titulo: t,
                mensagem: m,
              },
            });
          } catch (erroPush) {
            console.warn("Aviso Push:", erroPush);
          }
          // Recibo por email (Make). Se falhar, o pagamento já está registado.
          try {
            const atletaReq = await db(
              supabase
                .from("socios")
                .select("nome, email")
                .eq("id", dados.socio_id)
                .single(),
            );

            if (atletaReq && atletaReq.email) {
              await fetch(WEBHOOK_MAKE_URL, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  acao: "pagamento",
                  atleta: atletaReq.nome,
                  emailAtleta: atletaReq.email,
                  tipo: dados.tipo,
                  valor: dados.valor,
                  referencia: nomeMes,
                }),
              });
            }
          } catch (erroEmail) {
            console.error("Erro a disparar recibo de mensalidade:", erroEmail);
          }
          mostrarAviso(
            "Faturado!",
            "Mensalidade registada e atleta notificado.",
            "sucesso",
          );
        } else {
          mostrarAviso(
            "Atualizado",
            "Dados da mensalidade atualizados com sucesso.",
            "sucesso",
          );
        }
      } else {
        mostrarAviso(
          "Sucesso",
          isEdicao ? "Atualizado com sucesso." : "Dívida registada.",
          "sucesso",
        );
      }

      modalPagamento.classList.add("hidden");
      carregarGuerreiros();
      carregarMensalidades();
    } catch (err) {
      mostrarAviso("Erro", err.message, "erro");
    } finally {
      if (btnGuardar) btnGuardar.disabled = false;
    }
  });
}
