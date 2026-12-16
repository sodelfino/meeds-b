/* ------------------------------------------------------------------
 * src/orientacoes.js — orientacoes por organizacao ao entrar em atendimento
 * ------------------------------------------------------------------
 * Quando o medico clica "Atender" e o paciente e de uma organizacao com
 * roteiro proprio (tenantId do item de /queues/mine, ex. "callmedusa"),
 * abre um MODAL em passos no mesmo visual do aviso por cidade do
 * Assistente Meeds (meeds-suite/modules/avisos-municipio): cabecalho na
 * cor do passo, "Passo X de N", e no ultimo "Li e estou ciente" +
 * "Confirmar ciência". Nao fecha por Esc nem clicando fora.
 *
 * Depois de "Confirmar ciência" nao volta naquele dia (ver CHAVE_CIENCIA).
 *
 * So desenha; quem decide quando abrir e o alarme (no claim 2xx).
 * Nunca navega nem clica no app (regra do Meeds B).
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  /* Resumo objetivo do "Manual Médicos - CallMed USA" (versao 23.10.2026):
   * 3 passos, um por momento da consulta. */
  var ROTEIROS = {
    callmedusa: {
      titulo: "Paciente CallMed USA",
      passos: [
        { tipo: "orientacoes", titulo: "Ao iniciar", itens: [
          { texto: "Confirme: nome, nascimento, onde está agora e telefone com código do país." },
          { texto: "Confirme o endereço nos EUA com ZIP Code (entrega da medicação)." },
          { texto: "Explique: se necessário, um médico dos EUA fará avaliação própria e decide a receita americana." },
          { texto: "Registre o aceite para compartilhar os dados. Sem aceite: acione a operação.", alerta: true },
        ] },
        { tipo: "orientacoes", titulo: "Durante a consulta", itens: [
          { texto: "Revise a pré-consulta: queixa, doenças, medicamentos e doses, alergias, tratamentos." },
          { texto: "Registre anamnese, hipótese, conduta e motivo do encaminhamento." },
          { texto: "Urgência: presencial ou emergência local. Não espere o fluxo americano.", alerta: true },
        ] },
        { tipo: "orientacoes", titulo: "Antes de encerrar", itens: [
          { texto: "Dados do paciente → Local de compra da medicação: farmácia nos EUA com endereço e ZIP Code.",
            nota: "Obrigatório para finalizar. Paciente não sabe? Acione a operação, não invente." },
          { texto: "Encaminhe prontuário completo pelo canal autorizado, não só a receita." },
          { texto: "Não prometa receita, medicamento ou prazo.", alerta: true },
        ] },
      ],
    },
  };

  /* A ciencia vale ate o fim do DIA (pedido de 16/12/2026): confirmada
   * uma vez, o roteiro nao volta nos proximos pacientes da organizacao
   * ate o dia seguinte. Fica no localStorage do site (sobrevive ao F5);
   * sem ele (modo privado), vale so nesta pagina. */
  var CHAVE_CIENCIA = "meeds-b:orientacoes:ciencia";
  var cienciaEmMemoria = {};
  function hoje() {
    var d = new Date(Date.now());
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }
  function lerCiencia() {
    try { return JSON.parse(raiz.localStorage.getItem(CHAVE_CIENCIA)) || {}; } catch (e) { return cienciaEmMemoria; }
  }
  function cienteHoje(k) { return lerCiencia()[k] === hoje(); }
  function gravarCiencia(k) {
    var c = lerCiencia();
    c[k] = hoje();
    cienciaEmMemoria = c;
    try { raiz.localStorage.setItem(CHAVE_CIENCIA, JSON.stringify(c)); } catch (e) { /* vale so nesta pagina */ }
  }

  /* Mesmo CSS do modal do Assistente (avisos-municipio), com o prefixo
   * mb-or- e as cores do nucleo do Suite escritas por extenso (aqui nao
   * ha as variaveis --ms-*). */
  var CSS = [
    "#mb-orient { position: fixed; inset: 0; z-index: 2147483005; background: rgba(15,23,42,.55); display: flex;",
    "  align-items: center; justify-content: center; padding: 20px; font: 400 16px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; }",
    "#mb-orient[hidden] { display: none; }",
    ".mb-or-modal { --mb-or-cor: #0b7285; --mb-or-cor-apagada: #A5CDD3;",
    "  background: #fff; color: #3B4552; width: 100%; max-width: 720px; max-height: calc(100vh - 40px); max-height: calc(100dvh - 40px);",
    "  display: flex; flex-direction: column; border-radius: 14px; overflow: hidden; border: 3px solid var(--mb-or-cor);",
    "  box-shadow: 0 24px 60px rgba(0,0,0,.35); }",
    ".mb-or-modal:focus { outline: none; }",
    ".mb-or-cabeca { background: var(--mb-or-cor); color: #fff; padding: 18px 22px; display: flex; gap: 14px; align-items: center; flex: none; }",
    ".mb-or-icone { flex: none; width: 46px; height: 46px; border-radius: 50%; background: rgba(255,255,255,.18); display: flex;",
    "  align-items: center; justify-content: center; font-size: 24px; }",
    ".mb-or-cabeca small { display: block; font-size: 11px; letter-spacing: 1.6px; font-weight: 700; opacity: .9; }",
    ".mb-or-cabeca h2 { margin: 0; font-size: 20px; line-height: 1.25; }",
    ".mb-or-corpo { padding: 18px 22px; overflow-y: auto; flex: 1 1 auto; min-height: 0; }",
    ".mb-or-corpo h3 { margin: 0 0 12px; font-size: 16px; color: #1f2a37; }",
    ".mb-or-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }",
    ".mb-or-lista li { display: flex; gap: 12px; align-items: flex-start; padding: 11px 14px; border-radius: 10px; background: #FAFBFC; border: 1px solid #ECEFF1; }",
    ".mb-or-lista li.mb-or-alerta { background: #FCE9E9; border-color: #F3C6C6; color: #A82E2E; font-weight: 600; }",
    ".mb-or-n { flex: none; width: 26px; height: 26px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 14px; }",
    ".mb-or-alerta .mb-or-n { background: #D43F3F; color: #fff; font-weight: 700; font-size: 13px; }",
    ".mb-or-lista em { display: block; font-style: normal; font-weight: 400; font-size: 13px; color: #6B7683; margin-top: 4px; }",
    ".mb-or-rodape { border-top: 1px solid #ECEFF1; padding: 14px 22px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; flex: none; }",
    ".mb-or-contador { font-size: 13px; color: #6B7683; margin-right: auto; }",
    ".mb-or-ack { display: flex; gap: 10px; align-items: center; font-weight: 600; cursor: pointer; }",
    ".mb-or-ack input { width: 22px; height: 22px; margin: 0; accent-color: var(--mb-or-cor); }",
    ".mb-or-btn { border: 1px solid #ECEFF1; background: #fff; color: #3B4552; border-radius: 8px; padding: 11px 18px; font: inherit; font-weight: 600; cursor: pointer; }",
    ".mb-or-principal { background: var(--mb-or-cor); border-color: var(--mb-or-cor); color: #fff; }",
    ".mb-or-principal:disabled { background: var(--mb-or-cor-apagada); border-color: var(--mb-or-cor-apagada); cursor: not-allowed; }",
    ".mb-or-btn:focus-visible, .mb-or-ack input:focus-visible { outline: 3px solid #2E7D7B; outline-offset: 2px; }",
  ].join("\n");

  var ICONE = { orientacoes: "🇺🇸" };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function chave(tenant) {
    return String(tenant == null ? "" : tenant).toLowerCase().replace(/[^a-z0-9]/g, "");
  }
  function roteiroDe(tenant) {
    var k = chave(tenant);
    return Object.prototype.hasOwnProperty.call(ROTEIROS, k) ? ROTEIROS[k] : null;
  }

  function htmlDoPasso(p) {
    return '<ol class="mb-or-lista">' + p.itens.map(function (it) {
      return '<li' + (it.alerta ? ' class="mb-or-alerta"' : "") + '><span class="mb-or-n" aria-hidden="true">' +
        (it.alerta ? "!" : "✓") + "</span><div>" + esc(it.texto) + (it.nota ? "<em>" + esc(it.nota) + "</em>" : "") + "</div></li>";
    }).join("") + "</ol>";
  }

  /* criar({ shadow }) -> { abrir(tenant) -> bool, aberto() }
   * O shadow precisa ter <div id="mb-orient" hidden>. Os cliques sao
   * delegados no proprio #mb-orient (um ouvinte so, que sobrevive aos
   * innerHTML de cada passo). */
  function criar(deps) {
    var shadow = deps.shadow;
    var caixa = shadow.getElementById("mb-orient");
    var roteiro = null;
    var tenantAtual = null;
    var atual = 0;
    var ciente = false;

    function render(inicio) {
      var p = roteiro.passos[atual];
      var total = roteiro.passos.length;
      var ultimo = atual === total - 1;
      caixa.innerHTML =
        '<div class="mb-or-modal" id="mb-orient-modal" tabindex="-1" role="alertdialog" aria-modal="true" aria-labelledby="mb-orient-titulo">' +
          '<div class="mb-or-cabeca">' +
            '<div class="mb-or-icone" aria-hidden="true">' + (ICONE[p.tipo] || "📌") + "</div>" +
            "<div><small>ATENÇÃO — LEITURA OBRIGATÓRIA</small>" +
            '<h2 id="mb-orient-titulo">' + esc(roteiro.titulo) + "</h2></div>" +
          "</div>" +
          '<div class="mb-or-corpo"><h3>' + esc(p.titulo) + "</h3>" + htmlDoPasso(p) + "</div>" +
          '<div class="mb-or-rodape">' +
            '<span class="mb-or-contador">Passo ' + (atual + 1) + " de " + total + "</span>" +
            (atual > 0 ? '<button type="button" class="mb-or-btn" id="mb-orient-voltar">Voltar</button>' : "") +
            (ultimo
              ? '<label class="mb-or-ack"><input type="checkbox" id="mb-orient-ciente"> Li e estou ciente</label>' +
                '<button type="button" class="mb-or-btn mb-or-principal" id="mb-orient-confirmar" disabled>Confirmar ciência</button>'
              : '<button type="button" class="mb-or-btn mb-or-principal" id="mb-orient-avancar">Avançar</button>') +
          "</div>" +
        "</div>";
      ciente = false;
      /* abriu sozinho, talvez com o medico digitando: foco no modal, nao no
       * Avancar (o espaco seguinte pularia um passo sem ler) */
      var foco = shadow.getElementById(inicio ? "mb-orient-modal" : ultimo ? "mb-orient-ciente" : "mb-orient-avancar");
      if (foco && typeof foco.focus === "function") foco.focus();
    }

    function abrir(tenant) {
      var r = roteiroDe(tenant);
      if (!r || !caixa || cienteHoje(chave(tenant))) return false;
      roteiro = r;
      tenantAtual = chave(tenant);
      atual = 0;
      caixa.hidden = false;
      render(true);
      return true;
    }

    function fechar() {
      caixa.hidden = true;
      caixa.innerHTML = "";
      roteiro = null;
    }

    if (caixa) {
      caixa.addEventListener("click", function (ev) {
        if (!roteiro) return;
        var id = ev && ev.target && ev.target.id;
        if (id === "mb-orient-avancar" && atual < roteiro.passos.length - 1) { atual++; render(); }
        else if (id === "mb-orient-voltar" && atual > 0) { atual--; render(); }
        else if (id === "mb-orient-confirmar" && ciente) { gravarCiencia(tenantAtual); fechar(); }
      });
      caixa.addEventListener("change", function (ev) {
        var alvo = ev && ev.target;
        if (!roteiro || !alvo || alvo.id !== "mb-orient-ciente") return;
        ciente = !!alvo.checked;
        var confirmar = shadow.getElementById("mb-orient-confirmar");
        if (confirmar) confirmar.disabled = !ciente;
      });
      /* clique no fundo nao tira o foco do modal (o Tab cairia no app atras) */
      caixa.addEventListener("mousedown", function (ev) {
        if (ev && ev.target === caixa && ev.preventDefault) ev.preventDefault();
      });
      /* Esc ignorado; Tab circula so entre os controles do modal */
      caixa.addEventListener("keydown", function (ev) {
        if (!roteiro) return;
        if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); return; }
        if (ev.key !== "Tab" || typeof caixa.querySelectorAll !== "function") return;
        var focaveis = Array.prototype.slice.call(caixa.querySelectorAll("button:not([disabled]), input:not([disabled])"));
        if (!focaveis.length) return;
        var i = focaveis.indexOf(shadow.activeElement);
        var prox = ev.shiftKey ? (i <= 0 ? focaveis.length - 1 : i - 1) : (i + 1) % focaveis.length;
        ev.preventDefault();
        focaveis[prox].focus();
      });
    }

    return {
      abrir: abrir,
      aberto: function () { return !!roteiro; },
      passo: function () { return roteiro ? atual : null; },
    };
  }

  raiz.MeedsBOrientacoes = { CSS: CSS, criar: criar, roteiroDe: roteiroDe };
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
