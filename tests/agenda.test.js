/* ------------------------------------------------------------------
 * tests/agenda.test.js — lembrete de consulta agendada (src/agenda.js)
 * ------------------------------------------------------------------
 * Formato da resposta copiado das gravacoes Jam de 09/12/2026, sem os
 * dados do paciente alem de nome e CPF falsos — que o teste confere que
 * NUNCA chegam ao aviso.
 * ------------------------------------------------------------------ */
process.env.TZ = "America/Sao_Paulo";
const { ligar, filaReal, el } = require("./helpers/ambiente-alarme");

let falhas = 0;
function ok(nome, cond, obs) {
  console.log((cond ? "  ok   " : "  FALHA ") + nome + (obs !== undefined ? "  (" + obs + ")" : ""));
  if (!cond) falhas++;
}

const MIN = 60000;
function slot(inicioMs, extra) {
  return Object.assign({
    id: "slot-1", status: "BOOKED", consultationId: "c-1",
    slotStart: new Date(inicioMs).toISOString(), slotEnd: new Date(inicioMs + 30 * MIN).toISOString(),
    specialty: { description: "CLÍNICO GERAL" },
    consultation: { status: "SCHEDULED", startedAt: null, endedAt: null, canceledAt: null,
      patient: { user: { name: "Fulana Paciente", cpf: "000.000.000-00" } } },
  }, extra);
}

/* ---------- regras puras ---------- */
const { MeedsBAgenda } = (() => {
  const vm = require("vm"), fs = require("fs"), path = require("path");
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../src/agenda.js"), "utf8"), ctx);
  return ctx;
})();

console.log("\nregras");
const quarta = Date.parse("2026-12-09T14:00:00Z"); // 11h00 em Brasilia
ok("semana da quarta 09/12 -> segunda 07/12 (o que a tela manda)",
  MeedsBAgenda.caminhoDaSemana(quarta) === "/api/doctor/schedule/appointments?period=week&date=2026-12-07",
  MeedsBAgenda.caminhoDaSemana(quarta));
ok("domingo 23h58 ja olha a segunda seguinte",
  /date=2026-12-14$/.test(MeedsBAgenda.caminhoDaSemana(Date.parse("2026-12-14T02:58:00Z"))));
ok("resposta que nao e lista nao vota", MeedsBAgenda.consultasAgendadas({ erro: 1 }) === null);

const lista = MeedsBAgenda.consultasAgendadas([
  slot(quarta + 30 * MIN),
  slot(quarta, { id: "s2", consultationId: "c-2", consultation: { status: "CANCELED" } }),
  slot(quarta, { id: "s3", consultationId: "c-3", consultation: { status: "SCHEDULED", startedAt: "2026-12-09T14:00:00Z" } }),
  slot(quarta, { id: "s4", status: "AVAILABLE", consultationId: null }),
]);
ok("so a agendada de verdade fica (cancelada, iniciada e vaga saem)", lista.length === 1, lista.length);
ok("nada do paciente sobrevive", !/Fulana|000\.000/.test(JSON.stringify(lista)), JSON.stringify(lista));

const avisados = new Map(); // chave -> quando avisou
const ini = lista[0].inicio;
ok("6 min antes: ainda nao", MeedsBAgenda.lembretesDevidos(lista, ini - 6 * MIN, avisados).length === 0);
ok("5 min antes: lembra", MeedsBAgenda.lembretesDevidos(lista, ini - 5 * MIN, avisados).length === 1);
ok("aba acordou atrasada, dentro do horario: ainda lembra", MeedsBAgenda.lembretesDevidos(lista, ini + 10 * MIN, avisados).length === 1);
ok("depois do fim: nao lembra", MeedsBAgenda.lembretesDevidos(lista, ini + 30 * MIN, avisados).length === 0);
avisados.set(lista[0].chave, ini - 5 * MIN);
ok("ja avisado antes da hora: nao repete antes do horario", MeedsBAgenda.lembretesDevidos(lista, ini - MIN, avisados).length === 0);
ok("chegou a hora: avisa de novo", MeedsBAgenda.lembretesDevidos(lista, ini, avisados).length === 1);
avisados.set(lista[0].chave, ini);
ok("passou do horario: espera 1 min entre avisos", MeedsBAgenda.lembretesDevidos(lista, ini + 59000, avisados).length === 0);
ok("passou do horario sem iniciar: avisa a cada 1 min", MeedsBAgenda.lembretesDevidos(lista, ini + 60000, avisados).length === 1);
ok("no fim do horario para", MeedsBAgenda.lembretesDevidos(lista, ini + 30 * MIN, avisados).length === 0);

const m = MeedsBAgenda.mensagem(lista[0], ini - 5 * MIN);
ok("titulo amigavel com o tempo", m.titulo === "📅 Sua consulta começa em 5 minutos", m.titulo);
ok("corpo com especialidade e hora local", m.corpo === "Falta pouquinho! A consulta de Clínico Geral das 11h30 já vai começar. Bom atendimento!", m.corpo);
ok("ja comecou muda o texto", /já começou/.test(MeedsBAgenda.mensagem(lista[0], ini + MIN).titulo));

/* ---------- ligado no alarme ---------- */
console.log("\nno alarme");
const A = ligar({ intensidade: "completo" });
A.avancar(5 * MIN);
ok("sem token capturado, nao consulta a agenda as cegas", A.chamadasDeAgenda.length === 0, A.chamadasDeAgenda.length);

A.appBuscaFila(filaReal([]), { headers: { Authorization: "Bearer T" } });
const inicio = A.agora() + 7 * MIN;
A.respostasDeAgenda.push({ status: 200, corpo: [slot(inicio)] });
A.avancar(15000);
const c = A.chamadasDeAgenda[0] || { opcoes: {} };
ok("consulta a agenda sozinha, sem clicar na tela", A.chamadasDeAgenda.length === 1, A.chamadasDeAgenda.length);
ok("com o token da tela", c.opcoes.headers && c.opcoes.headers.Authorization === "Bearer T");
ok("na semana certa", /schedule\/appointments\?period=week&date=\d{4}-\d{2}-\d{2}$/.test(c.url), c.url);

const antes = A.notificacoes.length, sonsAntes = A.sons.length;
A.foraDaAba(true);
A.respostasDeAgenda.push({ status: 200, corpo: [slot(inicio)] });
A.avancar(2 * MIN);
const aviso = A.notificacoes.slice(antes).find((n) => /consulta/.test(n.titulo));
ok("5 min antes: notificacao do sistema", !!aviso, aviso && aviso.titulo);
ok("5 min antes: toca o som", A.sons.length > sonsAntes);
ok("o aviso nunca tem o nome nem o CPF", aviso && !/Fulana|000\.000/.test(aviso.titulo + aviso.corpo));
ok("cartao da agenda aparece", A.ui("mb-lembrete").hidden === false);
ok("cartao diz quanto falta", /^Consulta em [1-5] minutos?$/.test(A.ui("mb-lembrete-titulo").textContent), A.ui("mb-lembrete-titulo").textContent);
ok("cartao mostra so hora e especialidade", A.ui("mb-lembrete-esp").textContent === "Clínico Geral" && /^\d\dh\d\d$/.test(A.ui("mb-lembrete-hora").textContent));
ok("lateral marca a agenda", A.ui("mb-badge-agenda").hidden === false);
const total = A.notificacoes.length;
A.respostasDeAgenda.push({ status: 200, corpo: [slot(inicio)] }, { status: 200, corpo: [slot(inicio)] });
A.avancar(2 * MIN);
ok("avisa uma vez so por consulta", A.notificacoes.length === total, A.notificacoes.length - total);

const B = ligar({ intensidade: "completo" });
B.appBuscaFila(filaReal([]), { headers: { Authorization: "Bearer T" } });
const ini2 = B.agora() + 7 * MIN;
B.respostasDeAgenda.push({ status: 200, corpo: [slot(ini2)] });
B.avancar(15000);
B.respostasDeAgenda.push({ status: 200, corpo: [] }, { status: 200, corpo: [] }, { status: 200, corpo: [] });
B.foraDaAba(true);
B.avancar(3 * MIN);
ok("cancelada antes da hora: nao avisa", !B.notificacoes.some((n) => /consulta/.test(n.titulo)));

A.avancar(5 * MIN);
ok("depois do inicio vira 'ja comecou' em ambar", A.ui("mb-lembrete-titulo").textContent === "Sua consulta já começou" && /atencao/.test(A.ui("mb-lembrete").className));
A.clicar("mb-lembrete-abrir");
ok("Abrir agenda fecha o cartao", A.ui("mb-lembrete").hidden === true && A.ui("mb-badge-agenda").hidden === true);

/* lembrete desligado nos ajustes: nem consulta a agenda */
const D = ligar({ guardado: { intensidade: "completo", lembreteAgenda: false } });
D.appBuscaFila(filaReal([]), { headers: { Authorization: "Bearer T" } });
D.avancar(3 * MIN);
ok("desligado: nao consulta a agenda", D.chamadasDeAgenda.length === 0, D.chamadasDeAgenda.length);

/* sem token nenhum: so o que a tela buscou ao abrir a Agenda */
const C = ligar({ intensidade: "completo" });
const ini3 = C.agora() + 3 * MIN;
const segunda = MeedsBAgenda.caminhoDaSemana(C.agora()).split("date=")[1];
C.appBuscaAgenda("2000-01-03", [slot(ini3)]);
C.foraDaAba(true);
C.avancar(MIN);
ok("tela olhando outra semana: nao substitui a lista", !C.notificacoes.some((n) => /consulta/.test(n.titulo)));
C.appBuscaAgenda(segunda, [slot(ini3)]);
C.avancar(15000);
ok("copia o que a tela buscou e avisa, mesmo sem consulta propria", C.notificacoes.some((n) => /consulta/.test(n.titulo)));

/* o caso do Jam de 09/12: a tela leu a agenda vazia e a consulta foi criada
 * logo depois, ja dentro da janela; ninguem clicou em Agenda de novo */
const E = ligar({ intensidade: "completo" });
E.appBuscaFila(filaReal([]), { headers: { Authorization: "Bearer T" } });
E.appBuscaAgenda(MeedsBAgenda.caminhoDaSemana(E.agora()).split("date=")[1], []);
E.foraDaAba(true);
const iniE = E.agora() + 2 * MIN;
for (let i = 0; i < 6; i++) E.respostasDeAgenda.push({ status: 200, corpo: [slot(iniE)] });
E.avancar(45000);
ok("criada em cima da hora: avisa em ate 45 s sem a tela ler", E.notificacoes.some((n) => /consulta/.test(n.titulo)), E.chamadasDeAgenda.length + " consulta(s) propria(s)");
ok("deixa rastro no console da leitura propria", E.textosVisiveis().some((t) => /agenda lida sozinha: 1 consulta/.test(t)));

/* passou do horario e nao iniciou: insiste a cada 1 min ate iniciar */
const F = ligar({ intensidade: "completo" });
F.appBuscaFila(filaReal([]), { headers: { Authorization: "Bearer T" } });
const iniF = F.agora() + 6 * MIN;
const agendada = () => ({ status: 200, corpo: [slot(iniF)] });
for (let i = 0; i < 40; i++) F.respostasDeAgenda.push(agendada());
F.foraDaAba(true);
F.avancar(6 * MIN + 20000); // 5 min antes + na hora
const naHora = F.notificacoes.filter((n) => /consulta/.test(n.titulo)).length;
ok("avisa 5 min antes e de novo na hora", naHora === 2, naHora);
F.avancar(3 * MIN);
const depois = F.notificacoes.filter((n) => /consulta/.test(n.titulo)).length;
ok("sem iniciar: mais um aviso por minuto", depois - naHora === 3, depois - naHora);
F.clicar("mb-lembrete-ok");
F.avancar(61000);
ok("Ok so cala ate o proximo minuto", F.ui("mb-lembrete").hidden === false);
F.respostasDeAgenda.length = 0;
for (let i = 0; i < 10; i++) F.respostasDeAgenda.push({ status: 200, corpo: [slot(iniF, { consultation: { status: "IN_PROGRESS", startedAt: new Date(F.agora()).toISOString() } })] });
F.avancar(31000);
const iniciou = F.notificacoes.filter((n) => /consulta/.test(n.titulo)).length;
F.avancar(3 * MIN);
ok("iniciou: para de avisar", F.notificacoes.filter((n) => /consulta/.test(n.titulo)).length === iniciou);
ok("iniciou: o cartao some", F.ui("mb-lembrete").hidden === true);

/* em atendimento: clicar na notificacao so traz a aba, nunca troca de tela */
const H = ligar({ intensidade: "completo" });
const menuAgenda = el("a", "Agenda");
menuAgenda.cliques = 0;
menuAgenda.click = () => { menuAgenda.cliques++; };
H.mostrarTela(el("div", "", [menuAgenda, el("div", "Consulta em andamento")]));
H.appBuscaFila(filaReal([]), { headers: { Authorization: "Bearer T" } });
for (let i = 0; i < 3; i++) H.respostasDeAgenda.push({ status: 200, corpo: [slot(H.agora() + 4 * MIN)] });
H.foraDaAba(true);
H.avancar(20000);
const avisoH = H.notificacoes.find((n) => /consulta/.test(n.titulo));
if (avisoH && avisoH.onclick) avisoH.onclick();
ok("clicar na notificacao nao clica em Agenda", !!avisoH && menuAgenda.cliques === 0, String(menuAgenda.cliques));
H.clicar("mb-lembrete-abrir");
ok("o botao Abrir agenda do cartao continua levando a Agenda", menuAgenda.cliques === 1, String(menuAgenda.cliques));

/* leitura parada (sem rede): nao insiste com dado velho */
const G = ligar({ intensidade: "completo" });
G.appBuscaFila(filaReal([]), { headers: { Authorization: "Bearer T" } });
const iniG = G.agora() + 6 * MIN;
for (let i = 0; i < 4; i++) G.respostasDeAgenda.push({ status: 200, corpo: [slot(iniG)] });
for (let i = 0; i < 40; i++) G.respostasDeAgenda.push({ status: 500, corpo: {} });
G.foraDaAba(true);
G.avancar(10 * MIN);
const g1 = G.notificacoes.filter((n) => /consulta/.test(n.titulo)).length;
G.avancar(3 * MIN);
ok("sem leitura nova ha mais de 2 min: nao repete", G.notificacoes.filter((n) => /consulta/.test(n.titulo)).length === g1, g1);

/* som da agenda separado da intensidade da fila */
function somAoLembrar(guardado) {
  const S = ligar({ guardado });
  S.appBuscaFila(filaReal([]), { headers: { Authorization: "Bearer T" } });
  for (let i = 0; i < 3; i++) S.respostasDeAgenda.push({ status: 200, corpo: [slot(S.agora() + 7 * MIN)] });
  const antes = S.sons.length;
  S.avancar(2 * MIN + 20000);
  return S.sons.length - antes;
}
ok("fila em silencioso: a agenda ainda toca o som dela", somAoLembrar({ intensidade: "silencioso" }) >= 2);
ok("agenda 'sem som': nao toca", somAoLembrar({ intensidade: "completo", somAgenda: "nenhum" }) === 0);

console.log(falhas ? "\n" + falhas + " FALHA(S)" : "\ntudo certo");
process.exit(falhas ? 1 : 0);
