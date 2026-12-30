/* JS/socios.js - GESTÃO DE SÓCIOS (Parcerias como Obrigação Mensal) */
import { supabase } from "./supabase.js";
import { state } from "./state.js";
import { formatarNomeCurto, escapeHTML, MESES_PT, mesLocalISO, dataLocalISO, ehSocioPT, ehFaturaMensal, TIPO_MANUTENCAO, comprimirFoto } from "./helpers.js";
import { abrirModalEliminarSocio } from "./main.js";
import { mostrarAviso } from "./toast.js";
import { WEBHOOK_MAKE_URL, LINK_INSTALAR_APP } from "./config.js";
import { abrirModalCongelar } from "./congelamentos.js";

let paginaAtualAtivos = 1;
const ITENS_POR_PAGINA = 40;
const BUCKET_FOTOS_SOCIOS = "fotos_socios"; // PRIVADO (migração 12)
const LADO_MAX_FOTO_SOCIO = 600; // px: foto de perfil, fica com ~30-80 KB

// Apaga a foto do bucket (foto trocada ou sócio eliminado). Se falhar, não bloqueia:
// o registo já foi gravado e a foto fica privada na mesma.
export function apagarFotoSocio(caminho) {
  if (!caminho) return;
  supabase.storage
    .from(BUCKET_FOTOS_SOCIOS)
    .remove([caminho])
    .then(({ error }) => error && console.warn("Foto antiga não apagada:", error.message))
    .catch((err) => console.warn("Foto antiga não apagada:", err));
}

export async function carregarGuerreiros() {
  const tabelaSocios = document.getElementById("tabelaSocios");
  const filtroMes = document.getElementById("filtroMesMensalidade");

  if (tabelaSocios) {
    tabelaSocios.innerHTML =
      '<tr><td colspan="5">A carregar e a calcular...</td></tr>';
  }

  const mesAtual = filtroMes ? filtroMes.value : mesLocalISO();

  // Aulas particulares EM ATRASO: aceites, não pagas e com data já passada
  // (até ao fim do mês escolhido, sem passar de hoje). Uma aula futura já aprovada não é atraso.
  const [ano, mes] = mesAtual.split("-").map(Number);
  const inicioMesSeguinte = dataLocalISO(new Date(ano, mes, 1));
  const hoje = dataLocalISO();
  const limiteAtraso = hoje < inicioMesSeguinte ? hoje : inicioMesSeguinte;

  // As consultas são independentes: correm em paralelo.
  const [respSocios, respMensalidades, respAtraso, respCongelados] = await Promise.all([
    supabase.from("socios").select("*").eq("treinador", state.treinadorAtual),
    supabase
      .from("mensalidades")
      .select("*") // inclui o "motivo" da manutenção quando a migração 10 já correu
      .eq("mes_ano", mesAtual),
    supabase
      .from("aulas_particulares")
      .select("id, socio_id, data_aula, hora_aula, valor")
      .eq("estado", "Aceite")
      .eq("pago", false)
      .lt("data_aula", limiteAtraso)
      .order("data_aula"),
    // Sócios congelados no mês escolhido (lesão, férias, pausa): não devem mensalidade.
    supabase
      .from("socio_congelamentos")
      .select("socio_id, mes_inicio, mes_fim, motivo")
      .lte("mes_inicio", mesAtual)
      .gte("mes_fim", mesAtual),
  ]);
  // Se a migração 05 ainda não correu, a tabela não existe: segue sem congelamentos.
  const congelamentosMes =
    respCongelados.error && /does not exist|Could not find|PGRST205|42P01/.test(`${respCongelados.error.message} ${respCongelados.error.code}`)
      ? []
      : respCongelados.data || [];

  if (respSocios.error || respMensalidades.error || respAtraso.error) {
    console.error(respSocios.error || respMensalidades.error || respAtraso.error);
    if (tabelaSocios)
      tabelaSocios.innerHTML =
        '<tr><td colspan="5" class="celula-erro">Erro ao carregar sócios. Tenta novamente.</td></tr>';
    return;
  }
  const todosSocios = respSocios.data;
  const mensalidadesMes = respMensalidades.data;

  if (todosSocios) {
    state.todosOsGuerreiros = todosSocios;
    state.faturasMesAtual = mensalidadesMes || [];
    state.aulasEmAtraso = respAtraso.data || [];
    const idsComAulaEmAtraso = new Set(state.aulasEmAtraso.map((a) => a.socio_id));
    state.congelamentosMes = new Map(congelamentosMes.map((c) => [c.socio_id, c]));

    state.inativosAtuais = todosSocios
      .filter((s) => s.estado === "Inativo")
      .sort((a, b) =>
        (a.nome || "")
          .trim()
          .localeCompare((b.nome || "").trim(), "pt", { sensitivity: "base" }),
      );

    const faturasMensais = state.faturasMesAtual.filter(
      (m) => ehFaturaMensal(m.tipo),
    );
    const todosIdsFaturados = state.faturasMesAtual.map((m) => m.socio_id);

    state.idsPagosGlobal = faturasMensais
      .filter((m) => m.estado === "Pago")
      .map((m) => m.socio_id);

    const socios = todosSocios.filter((s) => {
      const mesInscricao = s.data_inscricao
        ? s.data_inscricao.substring(0, 7)
        : "0000-00";
      const mesSaida = s.data_inativo
        ? s.data_inativo.substring(0, 7)
        : "9999-12";
      const mesReentrada = s.data_reentrada
        ? s.data_reentrada.substring(0, 7)
        : "9999-12";

      if (mesAtual < mesInscricao) return false;
      if (
        mesAtual > mesSaida &&
        mesAtual < mesReentrada &&
        !todosIdsFaturados.includes(s.id)
      )
        return false;

      // Sócios PT ativos aparecem sempre (sem aulas no mês ficam "S/ AULAS");
      // inativos só se tiveram aulas faturadas no mês ou têm aulas em atraso.
      if (ehSocioPT(s.modalidade) && idsComAulaEmAtraso.has(s.id)) return true;

      return s.estado === "Ativo" || todosIdsFaturados.includes(s.id);
    });

    const idsComDividaAtiva = state.faturasMesAtual
      .filter((m) => m.estado === "Pendente")
      .map((m) => m.socio_id);

    const estaPendente = (s) => {
      // PT não paga mensalidade: só está pendente com uma aula particular em atraso.
      if (ehSocioPT(s.modalidade)) return idsComAulaEmAtraso.has(s.id);

      const temFaturaPendente = idsComDividaAtiva.includes(s.id);
      // Congelado no mês: não deve mensalidade (só conta uma fatura pendente lançada à mão).
      const congelado = state.congelamentosMes.has(s.id);
      const naoTemFatura = s.estado === "Ativo" && !congelado && !state.idsPagosGlobal.includes(s.id);
      return temFaturaPendente || naoTemFatura;
    };

    // Ordem da lista: 0 = pendentes, 1 = PT (em dia), 2 = pagos/regularizados (e congelados).
    const idsPendentes = new Set(socios.filter(estaPendente).map((s) => s.id));
    const grupo = (s) => (idsPendentes.has(s.id) ? 0 : ehSocioPT(s.modalidade) ? 1 : 2);

    socios.sort((a, b) => {
      const grupoA = grupo(a);
      const grupoB = grupo(b);
      if (grupoA !== grupoB) return grupoA - grupoB;

      const partesA = (a.nome || "").trim().toLowerCase().split(" ");
      const partesB = (b.nome || "").trim().toLowerCase().split(" ");
      const primeiroA = partesA[0];
      const ultimoA = partesA[partesA.length - 1];
      const primeiroB = partesB[0];
      const ultimoB = partesB[partesB.length - 1];

      if (primeiroA < primeiroB) return -1;
      if (primeiroA > primeiroB) return 1;
      if (ultimoA < ultimoB) return -1;
      if (ultimoA > ultimoB) return 1;

      return 0;
    });

    state.guerreirosAtuais = socios;

    const pendentesReais = socios.filter((s) => idsPendentes.has(s.id));

    state.guerreirosPendentes = pendentesReais;

    if (document.getElementById("totalSocios"))
      document.getElementById("totalSocios").innerText = socios.length;

    if (document.getElementById("pagamentosPendentes"))
      document.getElementById("pagamentosPendentes").innerText =
        pendentesReais.length;

    paginaAtualAtivos = 1;
    renderizarTabelaSocios(socios, state.idsPagosGlobal, mesAtual);
    renderizarTabelaInativos(state.inativosAtuais);
  }
}

export function renderizarTabelaSocios(
  lista,
  idsPagos = null,
  mesAtual = "",
  manterPagina = false,
) {
  const tabelaSocios = document.getElementById("tabelaSocios");
  if (!tabelaSocios) return;

  if (!manterPagina) paginaAtualAtivos = 1;

  if (!mesAtual)
    mesAtual = document.getElementById("filtroMesMensalidade")?.value || "";

  tabelaSocios.innerHTML = "";

  if (lista.length === 0) {
    tabelaSocios.innerHTML =
      '<tr><td colspan="5" class="table-empty-state">Nenhum guerreiro encontrado.</td></tr>';
    return;
  }

  const limiteAtual = paginaAtualAtivos * ITENS_POR_PAGINA;
  const listaPaginada = lista.slice(0, limiteAtual);

  const fragment = document.createDocumentFragment();

  listaPaginada.forEach((s) => {
    const tr = document.createElement("tr");
    const isInativo = s.estado === "Inativo";

    const faturasDoSocio = (state.faturasMesAtual || []).filter(
      (m) => m.socio_id === s.id,
    );
    const faturaMensalidade = faturasDoSocio.find(
      (m) => ehFaturaMensal(m.tipo),
    );
    const aulasPendentes = faturasDoSocio.filter(
      (m) => m.tipo === "Aula Particular" && m.estado === "Pendente",
    );

    let badgeMensalidade = "";
    let textoMensalidade = "";
    let tituloMensalidade = "";
    let mostrarEuro = false;

    let modalidadeExibida = s.modalidade;
    if (
      modalidadeExibida === "Aulas Particulares" ||
      modalidadeExibida === "Aula Particular"
    ) {
      modalidadeExibida = "PT";
    }

    let isPendentePT = false;

    if (isInativo) {
      badgeMensalidade = "badge-inativo";
      textoMensalidade = "N/A";
    } else {
      const isPTOnly = ehSocioPT(s.modalidade);
      const isParceria =
        s.modalidade === "Rendimento" ||
        (s.nome || "").toUpperCase().includes("GYM");

      if (isPTOnly) {
        // Só fica PENDENTE com uma aula aceite, já dada e por pagar.
        // Uma aula futura aprovada (com fatura pendente) ainda não é atraso.
        const emAtraso = (state.aulasEmAtraso || []).some((a) => a.socio_id === s.id);
        const temPago = faturasDoSocio.some((f) => f.estado === "Pago");

        if (emAtraso) {
          badgeMensalidade = "badge-pendente";
          textoMensalidade = "PENDENTE";
          isPendentePT = true;
        } else if (temPago) {
          badgeMensalidade = "badge-pago";
          textoMensalidade = "REGULARIZADO";
        } else if (faturasDoSocio.length > 0) {
          badgeMensalidade = "badge-ativo";
          textoMensalidade = "EM DIA";
        } else {
          badgeMensalidade = "badge-inativo";
          textoMensalidade = "S/ AULAS";
        }
      } else {
        const mensalidadePaga =
          faturaMensalidade && faturaMensalidade.estado === "Pago";
        const congelamento = state.congelamentosMes?.get(s.id);
        const faturaPendenteLancada = faturaMensalidade && faturaMensalidade.estado === "Pendente";

        if (congelamento && !mensalidadePaga && !faturaPendenteLancada) {
          // Congelado: não deve mensalidade este mês. Volta a pagar no mês a seguir a mes_fim.
          // Só "CONGELADO" (cabe no telemóvel); o mês de regresso fica na dica e no modal ⏸.
          const [anoFim, mesFim] = congelamento.mes_fim.split("-");
          badgeMensalidade = "badge-congelado";
          textoMensalidade = "CONGELADO";
          tituloMensalidade = `Congelado até ${MESES_PT[Number(mesFim) - 1]} ${anoFim} (${congelamento.motivo})`;
        } else if (!mensalidadePaga) {
          badgeMensalidade = "badge-pendente";
          textoMensalidade = "PENDENTE";
          mostrarEuro = true;
        } else if (aulasPendentes.length > 0) {
          badgeMensalidade = "badge-pendente";
          textoMensalidade = "PENDENTE";
          modalidadeExibida = "PT";
          mostrarEuro = false;
          isPendentePT = true;
        } else {
          badgeMensalidade = "badge-pago";
          textoMensalidade = isParceria ? "REGULARIZADO" : "PAGO";
          if (faturaMensalidade.tipo === TIPO_MANUTENCAO) {
            textoMensalidade = "MANUTENÇÃO";
            tituloMensalidade = faturaMensalidade.motivo
              ? `Não treina este mês (${faturaMensalidade.motivo}): pagou os custos de manutenção`
              : "Não treina este mês: pagou os custos de manutenção";
          }
        }
      }
    }

    const btnFaturar = mostrarEuro
      ? `<button class="btn-acao btn-faturar" data-id="${escapeHTML(s.id)}" title="Faturar"><i class='bx bx-euro'></i></button>`
      : "";

    let msgWhatsApp = "";
    const nomeCortado = formatarNomeCurto(s.nome);

    if (isPendentePT) {
      // A aula em atraso mais antiga (a lista vem ordenada por data).
      const ptPendente = (state.aulasEmAtraso || []).find((a) => a.socio_id === s.id);

      if (ptPendente) {
        const dataF = ptPendente.data_aula.split("-").reverse().join("/");
        const horaF = ptPendente.hora_aula.substring(0, 5);
        msgWhatsApp = `Caro(a) ${nomeCortado}. Verificamos nos nossos registos que a Aula Particular do dia ${dataF} às ${horaF} se encontra pendente. Solicitamos, por favor, a regularização da mesma com a maior brevidade possível.`;
      } else {
        msgWhatsApp = `Caro(a) ${nomeCortado}. Verificamos nos nossos registos que uma Aula Particular se encontra pendente. Solicitamos, por favor, a regularização da mesma com a maior brevidade possível.`;
      }
    } else {
      const mesesPT = [
        "Janeiro",
        "Fevereiro",
        "Março",
        "Abril",
        "Maio",
        "Junho",
        "Julho",
        "Agosto",
        "Setembro",
        "Outubro",
        "Novembro",
        "Dezembro",
      ];
      const [ano, mes] = mesAtual.split("-");
      const nomeMes = mesesPT[parseInt(mes) - 1];
      msgWhatsApp = `Caro(a) ${nomeCortado}. Verificamos nos nossos registos que a mensalidade de ${nomeMes} de ${ano} se encontra atualmente pendente. Solicitamos, por favor, a regularização da mesma com a maior brevidade possível.`;
    }

    const btnWhatsApp =
      textoMensalidade === "PENDENTE" &&
      s.telemovel &&
      s.modalidade !== "Rendimento"
        ? `<a href="https://wa.me/351${encodeURIComponent(String(s.telemovel).replace(/\D/g, ""))}?text=${encodeURIComponent(msgWhatsApp)}" target="_blank" class="btn-acao btn-whatsapp" title="Avisar"><i class='bx bxl-whatsapp'></i></a>`
        : "";

    tr.innerHTML = `
      <td data-label="Nome" class="celula-nome">${escapeHTML(nomeCortado)}</td>
      <td data-label="Modalidade">${escapeHTML(modalidadeExibida)}</td>
      <td data-label="Estado"><span class="badge ${isInativo ? "badge-inativo" : "badge-ativo"}">${escapeHTML(s.estado)}</span></td>
      <td data-label="Mensalidade"><span class="badge ${badgeMensalidade}"${tituloMensalidade ? ` title="${escapeHTML(tituloMensalidade)}"` : ""}>${textoMensalidade}</span></td>
      <td data-label="Ações">
        <div class="acoes-linha">
          <button class="btn-acao btn-edit" data-id="${escapeHTML(s.id)}" title="Editar"><i class='bx bx-edit'></i></button>
          <button class="btn-acao btn-delete" data-id="${escapeHTML(s.id)}" title="Eliminar"><i class='bx bx-trash'></i></button>
          ${isInativo ? "" : `<button class="btn-acao btn-congelar" data-id="${escapeHTML(s.id)}" title="Congelar (férias, pausa)"><i class='bx bx-pause-circle'></i></button>`}
          ${btnFaturar}
          ${btnWhatsApp}
        </div>
      </td>`;

    fragment.appendChild(tr);
  });

  if (limiteAtual < lista.length) {
    const trMore = document.createElement("tr");
    trMore.innerHTML = `
      <td colspan="5">
        <button class="btn-tatico btn-small btn-carregar-mais" aria-label="Carregar mais" title="Carregar mais">
          <i class='bx bx-chevron-down bx-fade-down'></i>
        </button>
      </td>`;
    fragment.appendChild(trMore);
  }

  tabelaSocios.appendChild(fragment);
}

export function renderizarTabelaInativos(lista) {
  const tabela = document.getElementById("tabelaInativos");
  if (!tabela) return;
  tabela.innerHTML = "";

  if (!lista || lista.length === 0) {
    tabela.innerHTML =
      '<tr><td colspan="5" class="table-empty-state">Não existem sócios inativos registados.</td></tr>';
    return;
  }

  const fragment = document.createDocumentFragment();

  lista.forEach((s) => {
    const tr = document.createElement("tr");
    const dataSaida = s.data_inativo
      ? s.data_inativo.split("-").reverse().join("/")
      : "N/D";

    let modalidadeExibida = s.modalidade;
    if (
      modalidadeExibida === "Aulas Particulares" ||
      modalidadeExibida === "Aula Particular"
    ) {
      modalidadeExibida = "PT";
    }

    tr.innerHTML = `
      <td data-label="Nome" class="celula-nome">${escapeHTML(formatarNomeCurto(s.nome))}</td>
      <td data-label="Modalidade">${escapeHTML(modalidadeExibida)}</td>
      <td data-label="Estado"><span class="badge badge-inativo">${escapeHTML(s.estado)}</span></td>
      <td data-label="Data de Saída" class="celula-saida">${escapeHTML(dataSaida)}</td>
      <td data-label="Ações">
        <div class="acoes-linha">
          <button class="btn-acao btn-edit" data-id="${escapeHTML(s.id)}" title="Editar"><i class='bx bx-edit'></i></button>
          <button class="btn-acao btn-delete" data-id="${escapeHTML(s.id)}" title="Eliminar"><i class='bx bx-trash'></i></button>
        </div>
      </td>`;

    fragment.appendChild(tr);
  });

  tabela.appendChild(fragment);
}

export function initSociosEvents() {
  const modalSocio = document.getElementById("modalSocio");
  const formSocio = document.getElementById("formNovoSocio");
  const tituloModal = document.querySelector("#modalSocio .modal-header h3");
  const btnGuardar = document.getElementById("btnGuardarSocio");

  document.getElementById("btnAddSocio")?.addEventListener("click", () => {
    state.idSocioEmEdicao = null;
    formSocio.reset();
    tituloModal.innerHTML =
      "<i class='bx bx-user-plus'></i> Registar Novo Sócio";
    btnGuardar.innerHTML = "Guardar Atleta <i class='bx bx-save'></i>";
    document.getElementById("dataInscricao").valueAsDate = new Date();

    if (document.getElementById("dataSaidaSocio"))
      document.getElementById("dataSaidaSocio").value = "";
    if (document.getElementById("dataReentradaSocio"))
      document.getElementById("dataReentradaSocio").value = "";
    if (document.getElementById("dataUltimaGraduacao"))
      document.getElementById("dataUltimaGraduacao").value = "";
    if (document.getElementById("fotoSocio"))
      document.getElementById("fotoSocio").value = "";

    modalSocio.classList.remove("hidden");
  });

  formSocio?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const textoOriginal = btnGuardar.innerHTML;
    btnGuardar.disabled = true;
    btnGuardar.innerHTML =
      "A processar... <i class='bx bx-loader-alt bx-spin'></i>";

    let fotoAntigaParaApagar = null;
    try {
      const estadoAtual = document.getElementById("estadoSocio").value;
      const dataSaidaInput = document.getElementById("dataSaidaSocio")?.value;
      const dataReentradaInput =
        document.getElementById("dataReentradaSocio")?.value;
      const dataUltimaGradInput = document.getElementById(
        "dataUltimaGraduacao",
      )?.value;

      const dados = {
        nome: document.getElementById("nomeSocio").value,
        email: document.getElementById("emailSocio")?.value || null,
        telemovel: document.getElementById("telSocio").value,
        modalidade: document.getElementById("modSocio").value,
        treinador: document.getElementById("treinadorSocio").value,
        data_inscricao: document.getElementById("dataInscricao").value,
        estado: estadoAtual,
        graduacao: document.getElementById("graduacaoSocio").value,
        federacao: document.getElementById("federacaoSocio").value,
        data_ultima_graduacao: dataUltimaGradInput || null,
        data_inativo: dataSaidaInput || null,
        data_reentrada: dataReentradaInput || null,
      };

      const fotoInput = document.getElementById("fotoSocio");
      if (fotoInput && fotoInput.files && fotoInput.files.length > 0) {
        btnGuardar.innerHTML =
          "A enviar foto... <i class='bx bx-loader-alt bx-spin'></i>";
        let blob;
        try {
          blob = await comprimirFoto(fotoInput.files[0], LADO_MAX_FOTO_SOCIO);
        } catch {
          throw new Error("A foto tem de ser uma imagem (JPG, PNG ou WEBP).");
        }
        // Bucket PRIVADO (migração 12): guarda-se só o caminho, nunca um URL público.
        // O atleta vê a foto pelo portal (Edge Function foto-atleta, URL assinado).
        const extensao = blob.type === "image/webp" ? "webp" : "jpg";
        const caminho = `${crypto.randomUUID()}.${extensao}`;
        const { error: uploadError } = await supabase.storage
          .from(BUCKET_FOTOS_SOCIOS)
          .upload(caminho, blob, { contentType: blob.type });
        if (uploadError)
          throw new Error(
            "Erro a carregar a foto! Verifique permissões do bucket.",
          );
        dados.foto_path = caminho;
        dados.foto_url = null;
        const anterior = state.todosOsGuerreiros?.find((s) => s.id == state.idSocioEmEdicao);
        if (anterior?.foto_path) fotoAntigaParaApagar = anterior.foto_path;
      }

      if (state.idSocioEmEdicao) {
        const { error } = await supabase
          .from("socios")
          .update(dados)
          .eq("id", state.idSocioEmEdicao);
        if (error) throw error;
      } else {
        // 🥊 INSERE O NOVO SÓCIO E SELECIONA OS DADOS PARA O WEBHOOK
        const { data: novoSocio, error } = await supabase
          .from("socios")
          .insert([dados])
          .select()
          .single();

        if (error) throw error;

        // 🥊 DISPARA O WEBHOOK DE BOAS-VINDAS PARA O MAKE
        if (novoSocio && novoSocio.email) {
          fetch(WEBHOOK_MAKE_URL, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              acao: "novo_socio",
              atleta: novoSocio.nome,
              emailAtleta: novoSocio.email,
              modalidade: novoSocio.modalidade,
              link_instalar_app: LINK_INSTALAR_APP,
            }),
          }).catch((err) =>
            console.error("Erro ao disparar webhook de boas-vindas:", err),
          );
        }
      }

      // Foto trocada: a antiga deixa de servir e não deve ficar guardada (RGPD).
      if (fotoAntigaParaApagar) apagarFotoSocio(fotoAntigaParaApagar);

      modalSocio.classList.add("hidden");
      await carregarGuerreiros();
      mostrarAviso(
        "Sócio Atualizado",
        "Os dados foram guardados com sucesso.",
        "sucesso",
      );
    } catch (err) {
      const semMigracao12 = err?.code === "42703" || err?.code === "PGRST204";
      mostrarAviso(
        "Erro na Base de Dados",
        semMigracao12
          ? "Falta correr a migração 12 (fotos privadas) no Supabase para guardar fotos."
          : err.message,
        "erro",
      );
    } finally {
      btnGuardar.disabled = false;
      btnGuardar.innerHTML = textoOriginal;
    }
  });

  const handleAcoesTabela = async (e) => {
    const btnCarregarMais = e.target.closest(".btn-carregar-mais");
    if (btnCarregarMais) {
      paginaAtualAtivos++;
      const filtroAtivo = document
        .getElementById("filtroNomeSocio")
        ?.value.toLowerCase();
      let listaAUsar = state.guerreirosAtuais;

      if (filtroAtivo) {
        listaAUsar = state.guerreirosAtuais.filter((s) =>
          s.nome.toLowerCase().includes(filtroAtivo),
        );
      }

      renderizarTabelaSocios(listaAUsar, state.idsPagosGlobal, null, true);
      return;
    }

    const btnCongelar = e.target.closest(".btn-congelar");
    if (btnCongelar) {
      const socio = state.todosOsGuerreiros?.find((s) => s.id == btnCongelar.dataset.id);
      if (socio) abrirModalCongelar(socio);
      return;
    }

    const btnFaturar = e.target.closest(".btn-faturar");
    if (btnFaturar) {
      const socio = state.todosOsGuerreiros?.find(
        (s) => s.id == btnFaturar.dataset.id,
      );
      if (socio) {
        state.idMensalidadeEmEdicao = null;
        document.getElementById("formNovoPagamento")?.reset();

        document.getElementById("pagamentoSocioSearch").value = socio.nome;
        document.getElementById("pagamentoSocioId").value = socio.id;
        document.getElementById("pagamentoMes").value = document.getElementById(
          "filtroMesMensalidade",
        ).value;

        const comboTipo = document.getElementById("pagamentoTipo");
        if (comboTipo) {
          if (
            socio.modalidade === "Rendimento" ||
            (socio.nome || "").toUpperCase().includes("GYM")
          ) {
            comboTipo.value = "Rendimento";
          } else {
            comboTipo.value = "Mensalidade";
          }
        }

        document.querySelector("#modalPagamento .modal-header h3").innerHTML =
          "<i class='bx bx-euro'></i> Registar Pagamento";
        document.getElementById("modalPagamento").classList.remove("hidden");
      }
      return;
    }

    const btnEdit = e.target.closest(".btn-edit");
    if (btnEdit) {
      const socio = state.todosOsGuerreiros?.find(
        (s) => s.id == btnEdit.dataset.id,
      );
      if (socio) {
        state.idSocioEmEdicao = socio.id;
        document.getElementById("nomeSocio").value = socio.nome || "";
        if (document.getElementById("emailSocio"))
          document.getElementById("emailSocio").value = socio.email || "";
        document.getElementById("telSocio").value = socio.telemovel || "";
        document.getElementById("modSocio").value = socio.modalidade || "";
        document.getElementById("treinadorSocio").value = socio.treinador || "";
        document.getElementById("dataInscricao").value =
          socio.data_inscricao || "";
        document.getElementById("estadoSocio").value = socio.estado || "Ativo";
        document.getElementById("graduacaoSocio").value =
          socio.graduacao || "N/A";
        document.getElementById("federacaoSocio").value =
          socio.federacao || "Não Regularizada";

        if (document.getElementById("dataSaidaSocio"))
          document.getElementById("dataSaidaSocio").value =
            socio.data_inativo || "";
        if (document.getElementById("dataReentradaSocio"))
          document.getElementById("dataReentradaSocio").value =
            socio.data_reentrada || "";
        if (document.getElementById("dataUltimaGraduacao"))
          document.getElementById("dataUltimaGraduacao").value =
            socio.data_ultima_graduacao || "";
        if (document.getElementById("fotoSocio"))
          document.getElementById("fotoSocio").value = "";

        tituloModal.innerHTML = "<i class='bx bx-edit'></i> Editar Sócio";
        btnGuardar.innerHTML = "Atualizar Atleta <i class='bx bx-refresh'></i>";
        modalSocio.classList.remove("hidden");
      }
      return;
    }

    // 🥊 AQUI ESTÁ A CORREÇÃO MESTRE! AGORA CHAMA O MAIN.JS DE FORMA SEGURA.
    const btnDelete = e.target.closest(".btn-delete");
    if (btnDelete) {
      const id = btnDelete.getAttribute("data-id");
      const socio = state.todosOsGuerreiros?.find((s) => s.id == id);

      if (socio) {
        abrirModalEliminarSocio(id, socio.nome); // 👈 Dispara o escudo do main.js!
      }
    }
  };

  document
    .getElementById("tabelaSocios")
    ?.addEventListener("click", handleAcoesTabela);
  document
    .getElementById("tabelaInativos")
    ?.addEventListener("click", handleAcoesTabela);
}
