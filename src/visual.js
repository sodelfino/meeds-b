/* ------------------------------------------------------------------
 * src/visual.js — cabecalho branco, sino e icones em SVG, como o Assistente Meeds
 * ------------------------------------------------------------------
 * Copiado de ../meeds-suite/core/cabecalho.js e core/icones.js, em ES5 e
 * com global proprio (MeedsBVisual): o medico pode ter os dois scripts
 * instalados e um nome MeedsSuite* aqui colidiria com o do outro.
 * So desenha; quem liga o clique e o alarme.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  var CSS = [
    ".msc-head {",
    "  background:#fff; color:#1f2a37; padding:16px 18px; display:flex; align-items:center;",
    "  gap:12px; border-bottom:1px solid #eef1f4;",
    "  position:sticky; top:0; z-index:3; border-radius:20px 20px 0 0;",
    "}",
    ".msc-ico { width:40px; height:40px; border-radius:12px; display:flex; align-items:center; justify-content:center; flex:none; }",
    ".msc-ico svg { width:24px; height:24px; display:block; }",
    ".msc-head-txt { min-width:0; flex:1; }",
    ".msc-head h2 { margin:0; font-size:16px; font-weight:700; line-height:1.25; color:#1f2a37; text-wrap:balance; }",
    ".msc-sub { margin:2px 0 0; font-size:13px; line-height:1.35; color:#5b6573; }",
    ".msc-acoes { display:flex; align-items:center; gap:8px; flex-shrink:0; flex-wrap:wrap; justify-content:flex-end; }",
    ".msc-acao {",
    "  background:#f1f3f5; border:none; color:#1f2a37; border-radius:10px;",
    "  padding:8px 12px; font-size:13px; font-weight:600; font-family:inherit;",
    "  cursor:pointer; white-space:nowrap; line-height:1.3;",
    "}",
    ".msc-acao:hover { background:#e9ecef; }",
    ".msc-acao:focus-visible, .msc-fechar:focus-visible { outline:2px solid #0b7285; outline-offset:2px; }",
    ".msc-fechar {",
    "  background:#f1f3f5; border:none; color:#5b6573;",
    "  width:40px; height:40px; border-radius:12px; flex-shrink:0;",
    "  font-size:16px; line-height:1; cursor:pointer;",
    "}",
    ".msc-fechar:hover { background:#e9ecef; }",
    "@media (max-width:560px) { .msc-head { flex-wrap:wrap; } .msc-acoes { width:100%; justify-content:flex-start; } }",
  ].join("\n");

  function svg(corpo) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">' + corpo + "</svg>";
  }
  var SINO = '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9z" fill="#FFD8A8" stroke="#D9480F" stroke-width="1.6" stroke-linejoin="round"/>' +
    '<path d="M10 20.2a2.1 2.1 0 0 0 4 0" stroke="#D9480F" stroke-width="1.6" stroke-linecap="round"/>';
  var SINOS = {
    completo: svg(SINO),
    discreto: svg(SINO + '<path d="M20.5 4.5a6 6 0 0 1 0 6" stroke="#D9480F" stroke-width="1.4" stroke-linecap="round"/>'),
    silencioso: svg('<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9z" fill="#E9ECEF" stroke="#868E96" stroke-width="1.6" stroke-linejoin="round"/>' +
      '<path d="M10 20.2a2.1 2.1 0 0 0 4 0" stroke="#868E96" stroke-width="1.6" stroke-linecap="round"/>' +
      '<path d="M3.5 3.5l17 17" stroke="#E03131" stroke-width="2" stroke-linecap="round"/>'),
  };

  /* Da lateral e dos cartoes (mesma grade de 24 do core/icones.js do Suite). */
  var ICONES = {
    agenda: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5" fill="#fff" stroke="#0B7285" stroke-width="1.6"/><path d="M3.5 7.5a2.5 2.5 0 0 1 2.5-2.5h12a2.5 2.5 0 0 1 2.5 2.5v2h-17z" fill="#99E9F2"/><path d="M3.5 9.5h17" stroke="#0B7285" stroke-width="1.6"/><path d="M8 3v4M16 3v4" stroke="#0B7285" stroke-width="1.6" stroke-linecap="round"/><rect x="13" y="13" width="4" height="4" rx="1" fill="#0B7285"/>'),
    "agenda-atencao": svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5" fill="#fff" stroke="#B45309" stroke-width="1.6"/><path d="M3.5 7.5a2.5 2.5 0 0 1 2.5-2.5h12a2.5 2.5 0 0 1 2.5 2.5v2h-17z" fill="#FDE68A"/><path d="M3.5 9.5h17" stroke="#B45309" stroke-width="1.6"/><path d="M8 3v4M16 3v4" stroke="#B45309" stroke-width="1.6" stroke-linecap="round"/><path d="M12 12.5v3.2M12 18v.2" stroke="#B45309" stroke-width="2" stroke-linecap="round"/>'),
    fila: svg('<circle cx="9" cy="8" r="3.2" fill="#FFD8A8" stroke="#D9480F" stroke-width="1.6"/><path d="M3.5 19.5c.6-3.3 2.8-5.2 5.5-5.2s4.9 1.9 5.5 5.2" fill="#FFD8A8" stroke="#D9480F" stroke-width="1.6" stroke-linecap="round"/><circle cx="16.5" cy="9" r="2.6" fill="#fff" stroke="#D9480F" stroke-width="1.5"/><path d="M15.5 14.4c2.6-.3 4.6 1.4 5 4.6" stroke="#D9480F" stroke-width="1.5" stroke-linecap="round"/>'),
    engrenagem: svg('<path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8" stroke="#495057" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="12" r="6.2" fill="#DEE2E6" stroke="#495057" stroke-width="1.6"/><circle cx="12" cy="12" r="2.4" fill="#fff" stroke="#495057" stroke-width="1.6"/>'),
    relogio: svg('<circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="2.2"/><path d="M12 7.5V12l3 2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
    x: svg('<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
    sirene: svg('<path d="M7 17v-5a5 5 0 0 1 10 0v5" fill="rgba(255,255,255,.3)" stroke="#fff" stroke-width="1.8"/><path d="M5 17h14v3H5z" fill="#fff"/><path d="M12 3v2M4.2 6.2l1.4 1.4M19.8 6.2l-1.4 1.4" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>'),
  };

  function icone(nome) {
    return Object.prototype.hasOwnProperty.call(ICONES, nome) ? ICONES[nome] : "";
  }

  function sino(intensidade) {
    return Object.prototype.hasOwnProperty.call(SINOS, intensidade) ? SINOS[intensidade] : SINOS.completo;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* cabecalho({ titulo, subtitulo, idFechar }) — icone do sino (tom "alarme"
   * do Assistente: fundo #fff4e6) e o X de fechar com o id dado. */
  function cabecalho(spec) {
    var s = spec || {};
    return (
      '<div class="msc-head">' +
      '<div class="msc-ico" style="background:#fff4e6" aria-hidden="true">' + sino("completo") + "</div>" +
      '<div class="msc-head-txt">' +
      "<h2>" + esc(s.titulo) + "</h2>" +
      (s.subtitulo ? '<p class="msc-sub">' + esc(s.subtitulo) + "</p>" : "") +
      "</div>" +
      '<div class="msc-acoes">' +
      '<button type="button" class="msc-fechar"' +
      (s.idFechar ? ' id="' + esc(s.idFechar) + '"' : "") +
      ' aria-label="Fechar">&#10005;</button>' +
      "</div>" +
      "</div>"
    );
  }

  raiz.MeedsBVisual = { CSS: CSS, cabecalho: cabecalho, sino: sino, icone: icone };
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
