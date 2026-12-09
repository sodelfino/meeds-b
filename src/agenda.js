/* ------------------------------------------------------------------
 * src/agenda.js — lembrete de consulta agendada (5 min antes)
 * ------------------------------------------------------------------
 * Consulta agendada NAO passa pela fila: vem com queueId null e nunca
 * aparece em /queues/mine (gravacoes Jam de 09/12/2026). Quem sabe dela e
 * GET /api/doctor/schedule/appointments?period=week&date=<segunda>, que a
 * tela so chama quando o medico abre "Agenda". Por isso o alarme le essa
 * resposta quando passa pela tela E consulta sozinho, com o token da fila.
 *
 * SEM AUTO-CLIQUE em "Agenda": trocaria a tela do medico (SPA) no meio de
 * um atendimento por video ou de uma receita. A consulta propria entrega o
 * mesmo dado sem mexer na tela.
 *
 * PRIVACIDADE: a resposta traz nome e CPF do paciente. Aqui so sobrevivem
 * horario, especialidade e uma chave; o resto morre nesta funcao.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  var CAMINHO = "/api/doctor/schedule/appointments";
  var ANTECEDENCIA_MS = 5 * 60000;
  /* passou do horario e a consulta nao foi iniciada: insiste nesse ritmo */
  var REPIQUE_MS = 60000;
  /* olha a semana de daqui a 5 min: no domingo 23h58 ja busca a segunda */
  var FOLGA_SEMANA_MS = 5 * 60000;
  /* estados que dizem "nao ha mais o que lembrar"; estado desconhecido lembra (falha aberta) */
  var ENCERRADA = /CANCEL|COMPLET|FINISH|DONE|ENDED|NO_?SHOW|IN_PROGRESS|STARTED|ABSENT/i;

  function dois(n) { return (n < 10 ? "0" : "") + n; }

  /* segunda-feira local (AAAA-MM-DD) da semana vigiada — o mesmo parametro que a tela manda */
  function segundaVigiada(agoraMs) {
    var d = new Date(agoraMs + FOLGA_SEMANA_MS);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.getFullYear() + "-" + dois(d.getMonth() + 1) + "-" + dois(d.getDate());
  }

  function caminhoDaSemana(agoraMs) {
    return CAMINHO + "?period=week&date=" + segundaVigiada(agoraMs);
  }

  /* chamada da agenda na semana vigiada; a tela olhando OUTRA semana nao substitui a lista */
  function ehDaSemanaVigiada(url, agoraMs) {
    var u = String(url || "");
    return u.indexOf(CAMINHO) !== -1 && u.indexOf("date=" + segundaVigiada(agoraMs)) !== -1;
  }

  function texto(v) { return typeof v === "string" && v !== ""; }

  function nomeBonito(s) {
    return texto(s) ? s.toLowerCase().replace(/(^|\s)\S/g, function (l) { return l.toUpperCase(); }) : "";
  }

  /* null = formato que nao e o observado (nao sei); [] = semana sem consulta */
  function consultasAgendadas(json) {
    if (!Array.isArray(json)) return null;
    var saida = [];
    for (var i = 0; i < json.length; i++) {
      var s = json[i];
      if (!s || typeof s !== "object" || s.status !== "BOOKED") continue;
      var c = s.consultation && typeof s.consultation === "object" ? s.consultation : {};
      if (ENCERRADA.test(c.status || "") || texto(c.startedAt) || texto(c.endedAt) || texto(c.canceledAt)) continue;
      var inicio = Date.parse(s.slotStart);
      if (isNaN(inicio)) continue;
      var fim = Date.parse(s.slotEnd);
      saida.push({
        chave: String(s.consultationId || s.id) + "@" + s.slotStart, // remarcou = lembrete novo
        inicio: inicio,
        fim: isNaN(fim) ? inicio + 30 * 60000 : fim,
        especialidade: nomeBonito(s.specialty && s.specialty.description),
      });
    }
    return saida;
  }

  /* avisadoEm: Map chave -> quando avisou. Avisa 5 min antes (ou ao acordar
   * atrasado), de novo na hora, e depois a cada 1 min ate o fim do horario.
   * Consulta iniciada some da lista (ENCERRADA/startedAt), e com ela o aviso. */
  function lembretesDevidos(consultas, agoraMs, avisadoEm) {
    return (consultas || []).filter(function (c) {
      if (agoraMs < c.inicio - ANTECEDENCIA_MS || agoraMs >= c.fim) return false;
      if (!avisadoEm.has(c.chave)) return true;
      if (agoraMs < c.inicio) return false;
      var ultimo = avisadoEm.get(c.chave);
      return ultimo < c.inicio || agoraMs - ultimo >= REPIQUE_MS;
    });
  }

  function mensagem(c, agoraMs) {
    var d = new Date(c.inicio);
    var hora = dois(d.getHours()) + "h" + dois(d.getMinutes());
    var min = Math.ceil((c.inicio - agoraMs) / 60000);
    var qual = c.especialidade ? "de " + c.especialidade + " " : "";
    if (min > 0) {
      return {
        titulo: "📅 Sua consulta começa em " + (min === 1 ? "1 minuto" : min + " minutos"),
        corpo: "Falta pouquinho! A consulta " + qual + "das " + hora + " já vai começar. Bom atendimento!",
      };
    }
    return {
      titulo: "📅 Sua consulta agendada já começou",
      corpo: "A consulta " + qual + "das " + hora + " está no horário. O paciente pode estar esperando por você.",
    };
  }

  raiz.MeedsBAgenda = {
    ehDaSemanaVigiada: ehDaSemanaVigiada,
    caminhoDaSemana: caminhoDaSemana,
    consultasAgendadas: consultasAgendadas,
    lembretesDevidos: lembretesDevidos,
    mensagem: mensagem,
  };
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
