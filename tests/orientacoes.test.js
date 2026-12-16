/* tests/orientacoes.test.js — roteiro CallMed USA ao entrar em atendimento */
const { ligar, telaFila, filaReal } = require("./helpers/ambiente-alarme");

let falhas = 0;
function ok(nome, cond, obs) {
  console.log((cond ? "  ok   " : "  FALHA ") + nome + (obs !== undefined ? "  (" + obs + ")" : ""));
  if (!cond) falhas++;
}
function cenario(nome, fn) {
  console.log("\n" + nome);
  try { fn(); } catch (e) { ok("o cenario terminou sem excecao", false, e && e.stack); }
}
const PAC = [{ nome: "Fulano de Tal", cidade: "macae", novo: true }];

function comFila() {
  const A = ligar({ intensidade: "completo", tela: telaFila(2, PAC) });
  A.appBuscaFila(filaReal([{ c: "usa1", t: "callmedusa" }, { c: "br1", t: "esaude" }]));
  return A;
}
const caixa = (A) => A.stub("mb-orient");
const clicar = (A, id) => { const t = A.stub(id); t.id = id; (caixa(A)._ouvintes.click || []).forEach((f) => f({ target: t })); };
const marcar = (A) => {
  const c = A.stub("mb-orient-ciente");
  c.id = "mb-orient-ciente";
  c.checked = true;
  (caixa(A)._ouvintes.change || []).forEach((f) => f({ target: c }));
};

cenario("paciente callmedusa abre o roteiro ao atender", () => {
  const A = comFila();
  ok("fechado antes", caixa(A).hidden === true);
  A.claim("usa1", 201);
  ok("abriu", caixa(A).hidden === false);
  ok("titulo CallMed USA", /CallMed USA/.test(caixa(A).innerHTML));
  ok("passo 1 de 3", /Passo 1 de 3/.test(caixa(A).innerHTML));
});

cenario("outra organizacao nao abre", () => {
  const A = comFila();
  A.claim("br1", 201);
  ok("fechado", caixa(A).hidden === true);
});

cenario("claim recusado (409) nao abre", () => {
  const A = comFila();
  A.claim("usa1", 409);
  ok("fechado", caixa(A).hidden === true);
});

cenario("so fecha com ciencia no ultimo passo", () => {
  const A = comFila();
  A.claim("usa1", 201);
  for (let i = 0; i < 2; i++) clicar(A, "mb-orient-avancar");
  ok("ultimo passo", /Passo 3 de 3/.test(caixa(A).innerHTML));
  ok("tem Li e estou ciente", /Li e estou ciente/.test(caixa(A).innerHTML));
  clicar(A, "mb-orient-confirmar");
  ok("sem marcar nao fecha", caixa(A).hidden === false);
  (caixa(A)._ouvintes.keydown || []).forEach((f) => f({ key: "Escape", preventDefault() {}, stopPropagation() {} }));
  ok("Esc nao fecha", caixa(A).hidden === false);
  marcar(A);
  ok("confirmar habilitado", A.stub("mb-orient-confirmar").disabled === false);
  clicar(A, "mb-orient-confirmar");
  ok("fechou", caixa(A).hidden === true);
});

cenario("voltar", () => {
  const A = comFila();
  A.claim("usa1", 201);
  clicar(A, "mb-orient-avancar");
  ok("passo 2", /Passo 2 de 3/.test(caixa(A).innerHTML));
  clicar(A, "mb-orient-voltar");
  ok("de volta ao passo 1", /Passo 1 de 3/.test(caixa(A).innerHTML));
});

cenario("tag com maiuscula ou hifen tambem vale", () => {
  const A = ligar({ intensidade: "completo", tela: telaFila(1, PAC) });
  A.appBuscaFila(filaReal([{ c: "u2", t: "CallMed-USA" }]));
  A.claim("u2", 201);
  ok("abriu", caixa(A).hidden === false);
});

cenario("ciencia vale ate o fim do dia", () => {
  const A = comFila();
  A.claim("usa1", 201);
  clicar(A, "mb-orient-avancar"); clicar(A, "mb-orient-avancar");
  marcar(A);
  clicar(A, "mb-orient-confirmar");
  ok("fechou", caixa(A).hidden === true);
  A.appBuscaFila(filaReal([{ c: "usa2", t: "callmedusa" }]));
  A.claim("usa2", 201);
  ok("segundo paciente no mesmo dia nao abre", caixa(A).hidden === true);
  A.avancar(24 * 3600 * 1000);
  A.appBuscaFila(filaReal([{ c: "usa3", t: "callmedusa" }]));
  A.claim("usa3", 201);
  ok("no dia seguinte abre de novo", caixa(A).hidden === false);
});

cenario("sem confirmar, o proximo paciente ainda abre", () => {
  const A = comFila();
  A.claim("usa1", 201);
  A.appBuscaFila(filaReal([{ c: "usa2", t: "callmedusa" }]));
  A.claim("usa2", 201);
  ok("aberto", caixa(A).hidden === false);
  ok("recomeca no passo 1", /Passo 1 de 3/.test(caixa(A).innerHTML));
});

console.log(falhas ? "\n" + falhas + " FALHA(S)" : "\ntodos passaram");
process.exit(falhas ? 1 : 0);
