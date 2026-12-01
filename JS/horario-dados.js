// HORÁRIO DAS AULAS: FONTE ÚNICA.
// Usado pela página de horários (JS/horarios.js) e pelos dados para o Google
// (JS/dados-estruturados.js). Se o horário mudar, muda SÓ aqui.
// Formato da hora: "HH:MM - HH:MM".
// Aula nova que ainda não começou: põe `inicio: "AAAA-MM-DD"`. Até essa data a página
// mostra a etiqueta "A partir de <mês>" e o Google não a conta no horário de abertura.
// Depois da data a etiqueta desaparece sozinha (o campo pode ficar ou ser apagado).
window.HORARIO_AULAS = [
  {
    day: "Segunda-feira",
    classes: [
      {
        modality: "Kickboxing",
        time: "07:00 - 08:00",
        coach: "António Neves",
        inicio: "2027-01-01",
      },
      { modality: "Boxe", time: "18:00 - 19:00", coach: "Francisco António" },
      {
        modality: "Kickboxing",
        turma: "Turma A",
        time: "19:15 - 20:30",
        coach: "José 'Bogas' Oliveira",
      },
      {
        modality: "Kickboxing",
        turma: "Turma B",
        time: "20:40 - 21:50",
        coach: "António Neves",
      },
    ],
  },
  {
    day: "Quarta-feira",
    classes: [
      { modality: "Boxe", time: "18:00 - 19:00", coach: "Francisco António" },
      {
        modality: "Kickboxing",
        turma: "Turma A",
        time: "19:15 - 20:30",
        coach: "José 'Bogas' Oliveira",
      },
      {
        modality: "Kickboxing",
        turma: "Turma B",
        time: "20:40 - 21:50",
        coach: "António Neves",
      },
    ],
  },
  {
    day: "Quinta-feira",
    classes: [
      {
        modality: "Kickboxing",
        time: "07:00 - 08:00",
        coach: "António Neves",
        inicio: "2027-01-01",
      },
    ],
  },
  {
    day: "Sexta-feira",
    classes: [
      { modality: "Boxe", time: "18:00 - 19:00", coach: "Francisco António" },
      {
        modality: "Kickboxing",
        turma: "Turma A",
        time: "19:15 - 20:30",
        coach: "José 'Bogas' Oliveira",
      },
      {
        modality: "Kickboxing",
        turma: "Turma B",
        time: "20:40 - 21:50",
        coach: "António Neves",
      },
    ],
  },
];

// true se a aula já começou (ou não tem data de início).
window.aulaJaComecou = (aula, hoje = new Date()) =>
  !aula.inicio || new Date(`${aula.inicio}T00:00:00`) <= hoje;
