// Conteúdo que muda sozinho numa data (ex.: o cartaz "Começa em janeiro" perde o selo
// quando a aula começa), sem ser preciso publicar nada nesse dia.
// No HTML: data-a-partir="AAAA-MM-DD" e, a partir dessa data, aplica-se:
//   data-src-depois   -> novo src (imagens)
//   data-alt-depois   -> novo alt (imagens)
//   data-texto-depois -> novo texto
// Carregado SEM defer logo a seguir aos elementos, para trocar antes da primeira pintura.
(() => {
  "use strict";
  const hoje = new Date();
  document.querySelectorAll("[data-a-partir]").forEach((el) => {
    if (hoje < new Date(`${el.dataset.aPartir}T00:00:00`)) return;
    const { srcDepois, altDepois, textoDepois } = el.dataset;
    if (srcDepois) el.src = srcDepois;
    if (altDepois) el.alt = altDepois;
    if (textoDepois) el.textContent = textoDepois;
  });
})();
