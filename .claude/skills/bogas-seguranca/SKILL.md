---
name: bogas-seguranca
description: Arquitetura de segurança, regras de código e testes do site Bogas Team (Supabase + HTML/CSS/JS). Usar SEMPRE antes de mexer em JS/HTML/CSS, no Supabase (tabelas, RLS, funções), no portal do atleta, no login, ou quando o utilizador perguntar o que foi feito na revisão de segurança de novembro de 2026 e porque é que funciona.
---

# Bogas Team: segurança, regras e testes

Revisão feita em 2026-11-07. Corrigiu uma fuga de dados grave e vários bugs.
Lê esta skill toda antes de alterar código. Quando perguntarem "o que fizemos?" ou
"porque é que funciona?", responde com as secções 2 e 3.

## 1. Regras obrigatórias (pedidas pelo dono do projeto)

1. **Nunca misturar HTML com CSS nem HTML com JS.**
   - HTML: sem `style=""`, sem `<style>`, sem `<script>` com código lá dentro (só `<script src>`), sem `onclick=`/`onsubmit=`.
   - JS que gera HTML: sem `style="..."`. Usa classes definidas no CSS da página.
   - Mostrar/esconder: `classList.toggle("hidden", cond)` (a classe `.hidden` está no `theme.css`). Não uses `el.style.display`.
   - Se uma classe nova não "pega", é especificidade: outra regra ganha. Sobe a especificidade (ex.: `.dash-form input.input-leitura`, `#tabelaSocios td.celula-nome`, `.modal-content strong.texto-branco`). Usa `!important` só se a regra rival também o usar.
   - Tudo isto é verificado automaticamente por `tests/regras.test.mjs`.
2. **Mobile-first**: estilos novos escrevem-se para o telemóvel e alargam-se com `@media (min-width: ...)`.
3. **Todo o texto vindo da BD que entra em `innerHTML` passa por `escapeHTML()`** (`JS/helpers.js`).
4. **Todas as chamadas ao Supabase verificam erros**: usa `db(pedido)` de `JS/supabase.js`, que lança o erro. O supabase-js não lança sozinho, por isso sem isto aparece "Sucesso" quando a operação falhou.
5. **Botões de gravar ficam bloqueados (`disabled`) enquanto o pedido decorre**, para evitar duplicados com dois toques no telemóvel.
6. **Os eventos registam-se uma vez**, nunca dentro de funções que correm várias vezes. Para listas, usa delegação: um listener no contentor com `e.target.closest(...)`.
7. **Listas de escolha (`<select>`) do dashboard:** `JS/seletor.js` + `CSS/seletor.css` trocam a lista do sistema por um painel com o tema (no telemóvel sobe de baixo, no computador fica ao centro). O `<select>` original fica escondido por baixo e continua a ser a fonte do valor: usa-o normalmente (`select.value = ...`, `innerHTML`, `disabled`, `change`), porque o botão acompanha sozinho. Um `<select>` novo no `dashboard.html` é melhorado automaticamente no arranque (`melhorarSelects` em `main.js`); se for criado depois pelo JS, chama `melhorarSelects(contentor)`.
8. **URLs, chaves e emails ficam só em `JS/config.js`.** O aviso visual (toast) é `mostrarAviso` de `JS/toast.js`.

## 2. O que estava mal (e foi confirmado na BD real)

- A chave pública (está no código e é pública por natureza) lia **todos os sócios com password em texto, telemóvel e email** (71 sócios), 569 mensalidades, 1170 notificações e as aulas.
- O login do portal comparava a password **no browser**.
- O "login automático" confiava no `bogas_atleta_id` guardado no localStorage: bastava trocar o número para entrar na conta de outro atleta.
- Qualquer pessoa podia apagar ou criar notificações, e mudar a password de qualquer atleta (RPC `alterar_password_atleta(atleta_id, ...)`).
- Bugs: notificação com a coluna `message` em vez de `mensagem`; faturar 2 aulas no mesmo mês marcava a fatura errada ou duplicava-a; os eventos do histórico de despesas acumulavam (um clique apagava N vezes); pagamentos duplicados com toque duplo; erros mostrados como sucesso; a homepage descarregava cerca de 30 MB de vídeo; o ícone tinha 6,8 MB; o Eruda (consola de debug) estava ativo em produção.

## 3. Como funciona agora, e PORQUE é seguro

### Base de dados (`supabase/migracoes/`)
- **RLS ligado em todas as tabelas do schema `public`** (`02_fechar_acesso.sql`). Sem login (`anon`) não se lê nem escreve nada; a única exceção é `sistema_ping`, usada pelo `JS/ping.js`. **Porque funciona:** com RLS, o Postgres filtra cada linha pela política. Sem política para `anon`, a resposta vem vazia ou dá "permission denied", tenha o atacante a chave que tiver.
- **Treinadores = tabela `treinadores`** (user_id do Supabase Auth + nome). A política `treinador_total` usa `public.is_treinador()`. **Porque funciona:** não basta ter conta no Supabase Auth; o `auth.uid()` vem do JWT assinado pelo Supabase e tem de estar na tabela `treinadores`. O nome do treinador vem de `meu_treinador()` e já não do texto do email.
- **Atletas não usam Supabase Auth.** Usam funções `portal_*` com `SECURITY DEFINER` (correm com permissões do dono e ignoram o RLS), e cada uma:
  1. valida o token com `_socio_da_sessao(token)`, que procura o **hash SHA-256** do token em `sessoes_atleta` e confirma a validade (90 dias);
  2. só lê ou altera linhas desse `socio_id`.
  **Porque funciona:** o browser só tem um token aleatório de 256 bits. Não dá para adivinhar e não é um ID sequencial. Mesmo quem roube a tabela de sessões não fica com tokens utilizáveis, porque só lá estão hashes.
- **Passwords com bcrypt** (`password_hash`, pgcrypto `crypt()`), e a coluna `password` em texto é apagada na fase 2. A regra antiga mantém-se: sem password definida, a password é o telemóvel.
- **Anti-força-bruta**: 8 falhas por email em 15 minutos bloqueiam o login (`login_tentativas`). As respostas não revelam se o email existe.
- **`aprovar_aula` / `faturar_aula`** fazem tudo numa só transação ("tudo ou nada"), e a fatura fica ligada à aula pela coluna `mensalidades.aula_id`. As faturas antigas sem `aula_id` são encontradas pelo dia (`dia_aula`).
- As funções antigas `alterar_password_atleta` e `assinar_regulamento` deixaram de ser executáveis pelo público.

### Front-end
- `JS/portal.js`: **zero leituras diretas a tabelas**. Faz login com `portal_login`, guarda o token em `localStorage["bogas_portal_token"]` e usa `portal_resumo` (1 pedido traz tudo), `portal_historico`, `portal_pedir_aula`, etc. Se o token for inválido, volta ao login.
- `JS/login.js` e `JS/main.js`: os treinadores entram pelo Supabase Auth (como antes) e o nome vem de `meu_treinador`.
- O jsPDF só é descarregado quando se exporta um PDF (`carregarJsPDF` no `pdfManager.js`). Os vídeos da homepage têm `preload="none"` e só toca o vídeo do slide visível (`home.js`). Os ícones estão em `img/icones/icon-192.png` e `icon-512.png`. O `supabase-js` está fixo na versão `2.118.0`.
- Service worker: `CACHE_NAME` tem de subir de versão a cada publicação (`sw.js`).

## 3.1 Vendas e stock (acrescentado em 2026-11-07)

- **Onde está:** botão **€** no cabeçalho do dashboard, logo a seguir ao calendário. Abre `#view-vendas`.
  - Código: `JS/vendas.js` (registado em `main.js` com `initVendasEvents()`), `CSS/vendas.css` (mobile-first) e `supabase/migracoes/03_vendas_stock.sql`.
- **Modelo de dados:**
  - `produtos`: nome, categoria livre, `preco_compra`, `preco_venda`, `stock_minimo`, `ativo`.
  - `produto_variantes`: uma por tamanho, onças das luvas ou "Único", cada uma com o seu `stock`.
  - `vendas`: cliente sócio (`socio_id`) ou não sócio (`cliente_nome`); estado `Paga`, `Pendente` ou `Anulada`; método Dinheiro, MB Way, Transferência ou Multibanco.
  - `venda_itens`: guarda o nome e os preços **do momento da venda**.
  - `stock_movimentos`: auditoria de todas as entradas e saídas.
- **Porque é que o stock nunca fica errado:** só as funções da BD mexem em stock, e cada uma corre numa transação ("tudo ou nada"):
  - `registar_venda` bloqueia as linhas de stock (`FOR UPDATE`), por isso duas vendas ao mesmo tempo não vendem a mesma última unidade. Se faltar stock num artigo, nada é gravado.
  - `anular_venda` devolve o stock e recusa anular duas vezes.
  - `repor_stock` faz entradas e ajustes, e recusa deixar o stock negativo.
  - `guardar_produto` edita nomes e preços, mas nunca o stock das variantes que já existem. Também não deixa apagar uma variante que já foi vendida.
  - A coluna `stock` tem `check (stock >= 0)`: mesmo um bug no código não consegue pôr o stock negativo.
- **Porque é que o lucro das vendas antigas não muda:** o `venda_itens` guarda o `custo_unitario` e o `preco_unitario` da altura da venda. Mudar o preço do produto depois não altera o passado.
- **Relatório PDF:** tem uma secção "VENDAS DE MATERIAL". O balanço passa a ser receitas + **lucro das vendas pagas** − despesas. As vendas anuladas não contam e as pendentes aparecem na tabela, mas não entram no lucro.
- **Se a migração 03 ainda não tiver corrido:** a área de vendas mostra um aviso a dizer isso, e o resto do dashboard e o PDF continuam a funcionar (há teste para isso).
- **Venda em passos (2026-12-03):** no "Adicionar artigo" escolhe-se a categoria antes do produto, para a lista ser curta. (A caixa "Pesquisar produto" foi retirada a pedido do dono em 2026-12-03.)
- **Lotes com o mesmo nome (2026-12-04, decisão do dono):** quando o preço de compra muda, cria-se OUTRO produto com o mesmo nome (não há custo médio nem bloqueio de nomes repetidos). Stock ao mesmo preço repõe-se no botão **"+ Stock"** da linha (`repor_stock`). Um produto ativo esgotado com outro ativo do mesmo nome com stock é um "lote para arquivar" (`loteParaArquivar` em `vendas.js`): aparece o aviso `#avisoLotesEsgotados` e o botão "Lote esgotado · Arquivar" na linha, e não conta como stock baixo.
- **Fotografia do produto (2026-12-03, migração `06_fotos_produtos.sql`):**
  - coluna `produtos.foto_path` (caminho no bucket, não o URL, para se poder apagar a foto antiga);
  - bucket `fotos_produtos` **PRIVADO** (pedido do dono: as fotos são só para os treinadores, **não** aparecem no `merchandising.html` nem no site público), máx. 2 MB e só imagens; ver, enviar, trocar e apagar só para treinadores (`is_treinador()` nas políticas de `storage.objects`);
  - o dashboard mostra-as com **URLs assinados** (`createSignedUrls`, válidos 12 h, renovados a cada carregamento). Não uses `getPublicUrl` neste bucket;
  - o browser reduz a foto para 1000 px em WEBP (JPEG no Safari antigo) antes de enviar, por isso fica com ~100-200 KB;
  - na venda, a miniatura "Mostrar ao cliente" abre a foto em grande com nome e preço; na lista de produtos, tocar na miniatura faz o mesmo;
  - **se a migração 06 não tiver corrido**, os produtos lêem-se sem a coluna (erro 42703 → nova leitura) e o campo da foto fica escondido.

## 3.2 Estatísticas (acrescentado em 2026-11-08)

- **Onde está:** botão com ícone de gráfico no cabeçalho do dashboard, a seguir ao €. Usa o seletor de mês do dashboard (mostra os 12 meses até ao mês escolhido).
- **Código:**
  - `JS/estatisticas-calculos.js`: só cálculos (funções puras), testados em `tests/estatisticas.test.mjs` com números feitos à mão;
  - `JS/estatisticas.js`: lê a BD e desenha os gráficos em SVG, sem bibliotecas;
  - `CSS/estatisticas.css`: cores, mobile-first.
- **Regras dos números** (iguais às do PDF):
  - receita = mensalidades e aulas **pagas** + **lucro** das vendas **pagas**;
  - **gráficos** "Receita por mês" e "Lucro do material": as vendas entram só pelo **lucro** (venda − custo), nunca pelo valor total vendido (pedido do dono, 2026-11-25). O mesmo vale para o indicador "Recebido" e para a previsão (recebido, por receber e vendas previstas: tudo em lucro). O PDF não mudou;
  - o eixo dos gráficos mostra sempre os 12 meses (no telemóvel com letra mais pequena, `.est-eixo-estreito`);
  - resultado = mensalidades pagas + lucro das vendas pagas − despesas;
  - entradas = inscrições + reentradas; saídas = `data_inativo` no mês.
- **Previsão do mês** = recebido + por receber + estimado + vendas previstas:
  - estimado = sócios ativos (exceto os só de aulas particulares) sem mensalidade lançada × média das mensalidades dos últimos 3 meses mais o atual;
  - vendas previstas = vendas ao ritmo atual até ao fim do mês (só no mês corrente);
  - num mês passado ("fechado") não há estimativas.
- **Cores:** validadas com a skill dataviz contra o fundo `#1a1a19` (daltonismo e contraste). Azul/laranja para as séries; azul/vermelho para positivo/negativo.

## 3.2.1 Sócios PT (só aulas particulares) — quando estão pendentes

- **Quem é PT:** modalidade "Aulas Particulares" ou "Aula Particular". Usa `ehSocioPT()` de `JS/helpers.js`, nunca uma comparação com um só nome.
- **Regra:** um sócio PT **não paga mensalidade**. Só fica pendente com uma aula **em atraso**: estado `Aceite`, `pago = false` e `data_aula` **anterior a hoje**.
  - Uma aula futura já aprovada não é atraso, mesmo tendo fatura "Pendente" (a fatura é criada logo na aprovação). No dashboard aparece como "EM DIA".
- **Onde se aplica:**
  - dashboard: `JS/socios.js` (`state.aulasEmAtraso` e `state.guerreirosPendentes`);
  - card "Pagamentos Pendentes": o número e a lista ao clicar usam a mesma `state.guerreirosPendentes`;
  - portal: `portal_resumo.tem_aula_por_pagar` (migração `04_aulas_em_atraso.sql`).

## 3.2.2 Congelar sócios (lesão, férias, pausa)

- **Onde se faz:** botão ⏸ na linha do sócio (dashboard) abre o modal (`JS/congelamentos.js`). A tabela é a `socio_congelamentos` (migração `05_congelamentos.sql`).
- **Por meses inteiros:** `mes_inicio`..`mes_fim` ('YYYY-MM', inclusive). Nesses meses não há mensalidade devida. O sócio **volta a pagar sozinho** no mês seguinte a `mes_fim`, sem tarefa automática: é só a comparação de datas.
  - Um trigger na BD recusa congelamentos sobrepostos (`CONGELAMENTO_SOBREPOSTO`).
  - Fica histórico de todos os congelamentos (motivo, notas, treinador).
- **Ações no modal:**
  - **Cancelar:** apaga um congelamento que ainda não começou ou que começa este mês.
  - **Terminar:** para um congelamento já em curso, `mes_fim` passa a ser o mês anterior, por isso este mês já é pago.
- **Efeitos:**
  - dashboard: mostra "CONGELADO ATÉ <mês>", não conta como pendente e esconde os botões € e WhatsApp. Uma mensalidade pendente lançada à mão continua a contar;
  - portal: `portal_resumo.congelamento` mostra "CONGELADO" e não abre o aviso de cobrança da mensalidade;
  - estatísticas: congelados não entram na "mensalidade estimada" da previsão.
- **Se a migração 05 não tiver corrido:** o dashboard e as estatísticas funcionam sem congelamentos.

## 3.2.3 Avisos automáticos de mensalidade (2026-12-03, migração `07_lembretes_mensalidade.sql`)

- **Quando:** dia 1 (ou 2) "Novo mês de treinos", dia 3 (até 7) "Mensalidade por pagar", dia 8 (só nesse dia) "Último dia... multa de 20€".
- **A quem:** `_socios_mensalidade_por_pagar(mes)`: Ativos já inscritos, não PT, não congelados e sem mensalidade paga no mês; mais quem tem mensalidade "Pendente" lançada.
- **Uma só vez por mês:** a tabela `lembretes_mensalidade` tem `unique (mes, etapa)`; `gerar_lembrete_mensalidade()` reserva o aviso e cria as notificações na mesma transação.
- **Quem dispara:** o pg_cron às 09:00 UTC (`bogas-lembretes-mensalidade`) e, de reserva, o dashboard ao abrir (`JS/lembretes.js` → `lembrete_mensalidade_push`). O **push para o telemóvel** sai do dashboard (a Edge Function precisa da sessão de um treinador); a coluna `push_em` garante que só sai uma vez.
- Para mudar os textos, altera-os na função `gerar_lembrete_mensalidade` e corre a migração outra vez.

## 3.2.4 Custos de Manutenção (2026-12-08, migração `09_custos_manutencao.sql`)

- Tipo de fatura **"Custos de Manutenção"** (atleta que não treina nesse mês mas paga 15€). Ao escolher no modal de pagamento, o valor passa a 15€ (editável).
- **Cobre o mês como a mensalidade:** usa `ehFaturaMensal(tipo)` e `TIPO_MANUTENCAO` de `JS/helpers.js`, nunca uma lista de tipos à mão. Dashboard mostra "MANUTENÇÃO"; portal mostra "Manut." no histórico.
- Estatísticas: conta como receita e cobre o mês, mas fica fora da média das mensalidades (os 15€ baixariam a estimativa).
- BD: `_socios_mensalidade_por_pagar` aceita o tipo, por isso não recebe avisos automáticos. **Correr a 09 antes de publicar.**
- **Motivo (2026-12-08, migração `10_motivo_manutencao.sql`):** coluna `mensalidades.motivo` (máx. 60 caracteres). No modal só aparece com o tipo manutenção (`#grupoPagamentoMotivo`: Lesão, Férias, Doença, Trabalho/Estudos, Outro); nos outros tipos grava-se `null`. Aparece na tabela de mensalidades ("Custos de Manutenção · Lesão") e no título do selo "MANUTENÇÃO" do dashboard. As leituras usam `select("*")` para não partirem sem a 10; se a 10 não correu, `gravarMensalidade` grava o pagamento sem o motivo e avisa.

## 3.2.5 RGPD (2026-12-30, migrações `11_motivos_sem_saude.sql` e `12_fotos_socios_privadas.sql`)

- **Sem dados de saúde:** os motivos de congelamento e de Custos de Manutenção são só `Pausa`, `Férias`, `Trabalho/Estudos`, `Outro`. "Lesão"/"Doença" são dados de saúde (art. 9.º RGPD): a 11 converte-os para "Pausa" e a BD recusa "Lesão" nos congelamentos. Não voltar a acrescentar opções de saúde.
- **Fotos dos sócios privadas:** bucket `fotos_socios` PRIVADO (só treinadores). `socios.foto_path` guarda o caminho; `foto_url` fica a null. **Nunca uses `getPublicUrl` neste bucket.**
  - O dashboard reduz a foto (600 px, WEBP, `comprimirFoto` de `helpers.js`) e apaga a antiga ao trocar e ao eliminar o sócio (`apagarFotoSocio`).
  - O portal mostra a foto pela Edge Function `foto-atleta` (`supabase/functions/foto-atleta`): valida o token com `portal_foto_path` (só `service_role`) e devolve um URL assinado de 1 h.
  - **Ordem:** correr a 12 → `supabase functions deploy foto-atleta --no-verify-jwt` → publicar o site.
- **Mapa do Google** (`contactos.html`): só carrega quando o visitante clica em "Ver mapa" (`JS/contactos.js`).
- **Tipos de letra** servidos pelo site (`fontes/*.woff2`, `@font-face` no `theme.css`); não voltar a usar `fonts.googleapis.com`.
- **Por fazer (precisa do dono):** página de Privacidade + texto da ficha de inscrição (nome legal, NIF, morada, email de privacidade).

## 3.3 Imagens e cache

- **Fotos da equipa:** em `img/equipa/*.webp` (900 px de largura, qualidade 0,82). Passaram de 19,4 MB para cerca de 540 KB. Para otimizar outras imagens:
  `cd tests && node ferramentas/otimizar-imagens.mjs 900 0.82 ../img/<pasta> ../img/<foto.png>`
  - Não ponhas `width`/`height` num `<img>` cuja altura vem do CSS (`aspect-ratio`): a altura fixa anula o quadrado.
- **Cache:** o `_headers` pede `no-cache` para JS/CSS, e o `sw.js` pede JS/CSS com `cache: "no-cache"`. Assim o telemóvel nunca fica com HTML novo e JavaScript antigo, que foi o que deixou o botão € sem reagir.
  - Na conta Cloudflare, o "Browser Cache TTL" deve estar em **"Respect Existing Headers"**; com outro valor, sobrepõe-se ao `_headers`.
  - Sobe o `CACHE_NAME` do `sw.js` a cada publicação.

## 3.4 Site público: menu, SEO e média (acrescentado em 2026-11-12)

- **Menu = fonte única:** a lista `MENU` em `JS/menu.js`. Cada página pública só tem `<header class="site-header"></header>`, o overlay e `<script src="./JS/menu.js"></script>` **sem defer** logo a seguir (o menu é desenhado antes da primeira pintura, sem saltos). `data-instalar` no header (só na home) mostra o botão "Instalar App". O link ativo é detetado pelo nome do ficheiro.
- **Google:** `JS/dados-estruturados.js` injeta o JSON-LD (ExerciseGym: morada, horário, Instagram) na home, contactos e horários. Não está num `<script>` no HTML por causa da regra 1. **O horário vem de `JS/horario-dados.js` (fonte única, também usado pela página de horários).** `robots.txt` esconde as páginas privadas; `sitemap.xml` lista as páginas públicas.
- **Imagens:** as do site usam `.webp` (originais mantidos ao lado). **Vídeos:** `cd tests && node ferramentas/comprimir-videos.mjs [--sem-som] <videos>` (ffmpeg-static; H.264 CRF 28, máx. 720p, substitui no sítio só se ficar mais pequeno).

## 4. Ordem de publicação (não trocar!)

1. SQL Editor: `00_diagnostico.sql` (só leitura). Confirmar que `auth.users` só tem treinadores.
2. SQL Editor: `01_preparar.sql`. Só acrescenta coisas; o site antigo continua a funcionar.
3. Publicar o site novo (o código precisa das funções da fase 1).
4. SQL Editor: `02_fechar_acesso.sql`. Fecha a BD. A última query deve devolver 0 linhas.
5. Supabase → Authentication → desligar "Allow new users to sign up".
6. Se algo partir: `99_emergencia_reverter_fase2.sql` reabre as tabelas (é inseguro, serve só para ganhar tempo).
7. Os atletas têm de entrar de novo **uma vez** (as sessões antigas por ID deixam de valer).
8. Migrações posteriores (03, 04, 05, 06…) correm-se no SQL Editor **antes** de publicar o site que as usa; todas são idempotentes. O código aguenta-se se ainda não tiverem corrido (vendas sem 03, fotos sem 06).

## 5. Testes (correr SEMPRE depois de qualquer alteração)

```
cd tests
npm install        # só na primeira vez (playwright-core + PGlite; usa o Chrome instalado)
npm test           # regras + SQL + browser
```
- `regras.test.mjs`: regra HTML/CSS/JS separados.
- `sql.test.mjs`: corre as migrações num Postgres 17 real em memória (PGlite) que imita o Supabase (papéis `anon`/`authenticated`, `auth.uid()`), e testa os ataques (ler sem login, entrar pelo ID, token inventado, apagar dados de outro atleta, força bruta) e os bugs de faturação.
- `e2e-vendas.test.mjs`: vendas e stock no browser (criar produto, carrinho, limite de stock, pendente → paga, anular, não sócio, desconto, PDF, BD sem a migração 03, desktop).
- `e2e.test.mjs`: Chrome em ecrã de telemóvel com o Supabase simulado (`lib/mock-supabase.mjs` + `lib/mock-rpc.mjs`). Cobre os fluxos do portal, do login e do dashboard. **Nunca toca na BD real.**
- `visual.test.mjs <pasta-antiga>`: compara screenshots pixel a pixel com uma versão antiga (`git worktree add --detach <pasta> <commit>`). Prova que mexer no CSS não mudou o aspeto. Se falhar, as imagens `-antes`, `-depois` e `-diferencas` ficam em `tests/resultados/visual/`.
- `fotografia.mjs <nome>`: regista erros, 404 e KB por página, para comparar antes e depois.
- Se mudares uma função SQL, atualiza também a versão simulada em `tests/lib/mock-rpc.mjs`.
- Estabilidade dos testes do browser: os ficheiros do CDN (supabase-js, fontes, ícones) ficam em `tests/.cache-cdn/` depois da primeira vez (não vai para o git). Depois de abrir o dashboard, usa `esperarDashboard(p)` de `lib/browser.mjs` e não um `espera(1500)` fixo.

## 6. O que ficou por fazer (próximos passos)

- O webhook do Make continua visível no browser (`config.js`): qualquer pessoa o pode usar para enviar emails. Solução: passá-lo para uma Edge Function ou para um trigger com `pg_net`.
- Confirmar que as Edge Functions `notificar-alvo` e `notificar-todos` usam a `service_role` (se usarem a chave do pedido, deixam de ler `push_subscriptions` depois da fase 2).
- Os ficheiros de `img/` que nenhuma página usava (147 MB, incl. as fotos originais `_DDV*` da graduação de março 2026) foram movidos em 2026-11-12 para `C:/VS PROJS/BOGAS-arquivo-media/` (fora do site, mesma estrutura de pastas). `img/PRETO.jpg` fica: é usado pelos emails do Make.
- O CSS antigo continua desktop-first (`max-width`). O CSS novo deve ser mobile-first.
- Ainda há `el.style.*` em JS para animações (opacidade, overflow). É JS a mexer em CSS, não HTML misturado; trocar por classes quando se mexer nesses ficheiros.
