/* ------------------------------------------------------------------
 * src/alarme.js — o alarme de fila do Meeds Doctor
 * ------------------------------------------------------------------
 * COMO ELE DECIDE
 * Dois sinais podem DISPARAR (chegou alguem):
 *   - o toast do proprio app ("Novo paciente na fila");
 *   - um id novo na resposta de /api/doctor/queues/mine.
 * Um sinal responde QUANTOS e QUANDO PARAR:
 *   - o contador "Aguardando" do Pronto Atendimento.
 *
 * A primeira leitura de cada fonte NUNCA dispara: ela so estabelece a
 * base. Sem isso, ligar o alarme com gente ja esperando faria a sirene
 * tocar de imediato para pacientes que o medico ja conhecia.
 *
 * COMO ELE AVISA (escada de atencao — ver src/atencao.js)
 *   medico na aba, olhando  -> som + banner
 *   aba de fundo            -> contador no titulo e no favicone
 *   fora do navegador       -> notificacao do sistema, clicavel
 *   ninguem reagiu          -> reengate em 1 min, e renotifica
 * A escada existe porque alarme mais alto nao resolve: o que resolve e
 * chegar no canal onde o medico esta. Ver o README.
 *
 * PRIVACIDADE: o aviso fala em quantidade e tempo. A unica excecao e o
 * modo Discreto, que mostra a ORGANIZACAO (tenantId da fila, nunca o
 * nome) de quem acabou de chegar. Em disco vao so as preferencias do
 * medico (ligado, som, volume); a organizacao vive so na variavel
 * `ultimaOrigem`, em memoria, e morre com a aba.
 * ------------------------------------------------------------------ */
(function (raiz) {
  "use strict";

  var Fila = raiz.MeedsBFila;
  var Visual = raiz.MeedsBVisual;
  var Convite = raiz.MeedsBConvite;
  var Orientacoes = raiz.MeedsBOrientacoes;
  var Atualizacao = raiz.MeedsBAtualizacao;
  var Atencao = raiz.MeedsBAtencao;
  var SONS = raiz.MeedsBSom;
  var Agenda = raiz.MeedsBAgenda;

  var CHAVE_CONFIG = "meeds-b:config";
  /* NAO HA MAIS liga/desliga separado. Ate a v1.1.1 existia uma chave
   * "Alarme ligado" no painel, redundante com a intensidade: desligar o
   * alarme e exatamente o que "🔕 Silencioso" ja faz (nada de som nem de
   * aviso na tela — so o contador). Duas chaves para dizer a mesma coisa
   * confundem mais do que ajudam, e foi exatamente o que o medico
   * reportou: o sino em si parecia "quebrado" ate ele achar a chave
   * escondida no painel. Ver README ("As tres intensidades"). */
  var PADRAO_V = 2; // versao do padrao de som, ver carregarConfig()
  var PADRAO = {
    som: "alerta-3-notas",       // usado no modo completo (repete)
    somCurto: "alerta-3-notas-curto", // usado no modo discreto (toca uma vez)
    volume: 70,
    intensidade: "completo",      // "silencioso" | "discreto" | "completo"
    janela: false,                // pop-up: opcional, nasce desligado
    convite: "pendente",          // "pendente" | "visto": o convite aos avisos fora da aba aparece uma vez
    lembreteAgenda: true,         // lembrete 5 min antes das consultas agendadas
    somAgenda: "alerta-3-notas",  // som proprio do lembrete de agenda ("nenhum" = so cartao e notificacao)
  };

  /* ------------------------------------------------------------------
   * AS TRES INTENSIDADES (o botao de som do Waze)
   * ------------------------------------------------------------------
   * Um alarme com duas posicoes — berrando ou mudo — obriga o medico a
   * escolher entre ser interrompido no meio de uma consulta e nao ficar
   * sabendo que chegou gente. Com tres, ele escolhe quanto de
   * interrupcao cabe no momento, e nao precisa desligar tudo.
   *
   * A escada de atencao (titulo, favicone, notificacao do sistema) vale
   * nos tres: ela e sobre ONDE avisar, nao sobre o quanto incomodar.
   *
   * PARIDADE COM O ASSISTENTE MEEDS (sodelfino/meeds-suite)
   * La o Discreto mostra um cartao no canto com a origem de quem chegou, o
   * som curto toca DUAS vezes (uma vez so passa despercebida num plantao
   * barulhento) e volta a cada 1 min enquanto o paciente continuar
   * esperando. Isto aqui e a mesma experiencia, com a mesma cautela: o
   * cartao mostra so a ORGANIZACAO (tenantId da fila), nunca o nome — ver
   * a nota de Privacidade la em cima.
   * ------------------------------------------------------------------ */
  var INTENSIDADES = {
    silencioso: {
      rotulo: "Silencioso",
      icone: "🔕",
      resumo: "Só o contador na aba e no favicone. Nada de som nem de aviso na tela.",
      som: false, banner: false, cartao: false,
    },
    discreto: {
      rotulo: "Discreto",
      icone: "🔉",
      resumo: "Um cartão no canto com a organização de quem chegou, e um som curto que toca duas vezes — e volta a cada 1 min se o paciente continuar esperando.",
      som: "curto", banner: false, cartao: true,
    },
    completo: {
      rotulo: "Completo",
      icone: "🔔",
      resumo: "Sirene repetindo, faixa no topo e moldura na tela até você silenciar.",
      som: "repetido", banner: true, cartao: false,
    },
  };

  var ORDEM_INTENSIDADE = ["completo", "discreto", "silencioso"];

  function intensidadeAtual() {
    return INTENSIDADES[config.intensidade] || INTENSIDADES.completo;
  }

  /* O som que vale AGORA depende da intensidade: as sirenes foram feitas
   * para repetir e soam truncadas tocadas uma vez so. Ver src/som.js. */
  function somDaVez() {
    var curto = intensidadeAtual().som === "curto";
    var id = curto ? config.somCurto : config.som;
    var escolhido = SONS[id];
    if (escolhido && !!escolhido.curto === curto) return escolhido;
    /* Preferencia invalida (som removido da biblioteca, ou gravado no
     * campo errado): cai no primeiro da lista certa em vez de ficar mudo. */
    var ids = Object.keys(SONS).filter(function (k) { return !!SONS[k].curto === curto; });
    return SONS[ids[0]];
  }

  var DEBOUNCE_MS = 2500;         // dois sinais da mesma chegada = um alarme
  var DURACAO_MAX_SOM_MS = 120000; // trava: a sirene nunca toca para sempre
  var REENGATE_MS = 60000;         // silenciar sem atender: volta em 1 min
  var INTERVALO_DOM_MS = 4000;
  var DURACAO_CARTAO_MS = 12000;   // quanto o cartao do Discreto fica na tela
  /* Discreto: se o paciente que disparou o alarme continuar na fila, o
   * cartao e as duas batidas voltam a cada 1 min — o mesmo ritmo do
   * reengate do Completo, mas o Discreto lembra sem interromper. Ver agendarRepiqueDeEsperaDiscreto(). */
  var INTERVALO_REPIQUE_DISCRETO_MS = 60000;
  /* espera do mais antigo a partir da qual o Discreto sobe um degrau (faixa + moldura) */
  var DEGRAU_ESPERA_MS = 300000;
  /* id da consulta -> ms de quando entrou na fila; so memoria, nunca disco */
  var vistoDesde = {};
  /* id da consulta -> tenantId (organizacao), da ultima fila lida; so memoria */
  var tenantPorId = {};
  var orientacoes = null;

  function esperaDoMaisAntigoMs() {
    var menor = null;
    Object.keys(vistoDesde).forEach(function (id) {
      if (menor === null || vistoDesde[id] < menor) menor = vistoDesde[id];
    });
    return menor === null ? null : Date.now() - menor;
  }
  /* A MESMA chegada chega por caminhos que nao chegam juntos: o toast, o
   * contador (lido de 4 em 4 s) e, na navegacao, a rede. Dentro desta
   * janela, um sinal que nao traz NENHUM paciente alem dos que ja foram
   * avisados e a mesma chegada vista por outro caminho. Tem que ser maior
   * que o poll do DOM mais o atraso do toast — o DEBOUNCE_MS de 2,5 s nao
   * era, e o resultado dependia da fase do poll (tests/alarme.test.js, I3). */
  var JANELA_MESMA_CHEGADA_MS = 10000;

  var config = null;
  var shadow = null;
  var convite = null;
  var elBotao = null;
  var elBanner = null;
  var elBarraFila = null;
  var elMoldura = null;
  var elPainel = null;
  var elCartao = null;
  var elLembrete = null;
  var elDock = null;
  var lembreteAtual = null;       // a consulta do cartao de agenda aberto (horario e especialidade, nunca paciente)
  var elAtualizacao = null;

  var audioCtx = null;
  var tocando = false;
  var intervaloSirene = null;
  var timeoutLimite = null;
  var timeoutReengate = null;
  var timeoutSomCurtoRepique = null;
  var timeoutRepiqueDiscreto = null;
  var timeoutCartao = null;
  var timers = [];
  var pararToast = null;
  var pararSuspensao = null;

  var idsVistos = null;           // null = ainda nao ha base
  var ultimoContador = null;
  var ultimoContadorEm = 0;       // quando ultimoContador foi lido pela ULTIMA vez
  var ultimoLidoDom = null;       // o ultimo numero lido do cartao "Aguardando"
  var ultimaMudancaDomEm = 0;     // quando esse numero mudou pela ultima vez
  var ultimaLeituraRedeEm = 0;    // quando a rede (tela ou consulta) trouxe uma contagem
  var ultimoDisparo = 0;
  var chegadaEm = null;           // quando o alarme comecou a tocar
  var ultimaOrigem = null;        // organizacao (tenantId) de quem chegou, so para o cartao Discreto

  /* O que o alarme SABE sobre a fila, e quando soube. O numero sozinho
   * nao basta: o contador "Aguardando" so existe na tela do Pronto
   * Atendimento, e fora dela o ultimo numero lido e so um palpite que
   * envelhece. Era isto que deixava a sirene voltando para um paciente que
   * o medico ja estava atendendo. */
  var alertados = 0;              // quantos pacientes ja foram avisados e ainda se acredita que esperam
  var picoAvisado = 0;            // o maior numero que o ULTIMO alarme anunciou (so vale dentro da janela)
  var chegadaConfirmadaPeloDom = false; // o contador da tela ja mostrava a chegada quando o alarme saiu?
  var baseAssentada = false;      // a primeira contagem (DOM ou rede) so assenta a base
  var chegadasSemRede = 0;        // chegadas avisadas por toast/contador desde a ultima resposta da rede
  var motivoAtual = "chegada";    // "chegada" ou "ainda-aguardando": o que o aviso diz de si mesmo

  /* A consulta de 15 s e a fonte fresca fora do Pronto Atendimento: 40 s
   * toleram uma consulta perdida. Ver evidenciaFrescaDoContador(). */
  var LIMITE_FRESCOR_CONTADOR_MS = 40000;

  /* ---------------- preferencias ---------------- */

  function ler() {
    try {
      if (typeof GM_getValue === "function") return GM_getValue(CHAVE_CONFIG, null);
      var t = localStorage.getItem(CHAVE_CONFIG);
      return t ? JSON.parse(t) : null;
    } catch (e) {
      return null;
    }
  }

  function gravar() {
    try {
      if (typeof GM_setValue === "function") GM_setValue(CHAVE_CONFIG, config);
      else localStorage.setItem(CHAVE_CONFIG, JSON.stringify(config));
    } catch (e) {
      /* silencioso: preferencia perdida nao pode derrubar o alarme */
    }
  }

  function carregarConfig() {
    var guardado = ler() || {};
    /* Cada campo e validado contra a biblioteca ATUAL: um som removido
     * numa atualizacao nao pode deixar o alarme mudo. */
    var somOk = SONS[guardado.som] && !SONS[guardado.som].curto;
    var curtoOk = SONS[guardado.somCurto] && SONS[guardado.somCurto].curto;
    var intensidadeGuardada = INTENSIDADES[guardado.intensidade] ? guardado.intensidade : PADRAO.intensidade;
    /* Migracao da chave "ativo" (existiu ate a v1.1.1): quem tinha o
     * alarme desligado por ali continua desligado, so que agora atraves
     * da intensidade — sem perder a preferencia na troca de versao. */
    if (guardado.ativo === false) intensidadeGuardada = "silencioso";
    /* Migracao do padrao de som (v1.6): quem ainda estava nos padroes
     * antigos passa para o alerta de 3 notas, uma unica vez (padraoV);
     * quem escolheu outro som, ou escolheu o antigo depois, fica como esta. */
    var migrar = guardado.padraoV !== PADRAO_V;
    if (migrar && guardado.som === "sirene-classica") somOk = false;
    if (migrar && guardado.somCurto === "toque-duplo") curtoOk = false;
    config = {
      padraoV: PADRAO_V,
      som: somOk ? guardado.som : PADRAO.som,
      somCurto: curtoOk ? guardado.somCurto : PADRAO.somCurto,
      volume: Math.min(100, Math.max(0, parseInt(guardado.volume, 10) || PADRAO.volume)),
      intensidade: intensidadeGuardada,
      janela: guardado.janela === true,
      convite: guardado.convite === "visto" ? "visto" : PADRAO.convite,
      lembreteAgenda: guardado.lembreteAgenda !== false,
      somAgenda: guardado.somAgenda === "nenhum" || SONS[guardado.somAgenda] ? guardado.somAgenda : PADRAO.somAgenda,
    };
  }

  /* ---------------- som ---------------- */

  function contexto() {
    if (!audioCtx) {
      var Ctor = raiz.AudioContext || raiz.webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === "suspended") audioCtx.resume().catch(function () {});
    return audioCtx;
  }

  function tocarUmaVez(somEspecifico) {
    try {
      var ctx = contexto();
      if (!ctx) return;
      var som = somEspecifico || somDaVez();
      if (som) som.tocar(ctx, config.volume / 100);
    } catch (e) {
      /* silencioso */
    }
  }

  /* ---------------- alarme ---------------- */

  function quantosAguardando() {
    return ultimoContador === null ? 0 : ultimoContador;
  }

  /* ------------------------------------------------------------------
   * VALOR CONGELADO NAO E O MESMO QUE VALOR ATUAL — SO IMPORTA PARA QUEM
   * RE-TOCA SOZINHO
   * ------------------------------------------------------------------
   * `ultimoContador` nunca expira: ele so e sobrescrito quando ha uma
   * leitura fresca do DOM (lerContadorEReagir, a cada 4s, SE o contador
   * "Aguardando" estiver na tela). Fora da tela do Pronto Atendimento —
   * o medico atendendo o paciente que acabou de chegar, por exemplo —
   * ele simplesmente para de ser atualizado e fica parado no ultimo
   * numero visto, por quanto tempo for.
   *
   * Isso nao e problema nenhum para o uso comum de quantosAguardando()
   * (contador da aba, decidir se silencia um alarme TOCANDO agora): um
   * numero congelado ainda e a melhor informacao disponivel no momento.
   *
   * O problema e silenciarComReengate() usar esse MESMO numero, 5
   * MINUTOS DEPOIS, para decidir se volta a tocar a sirene inteira. Se o
   * medico saiu da tela assim que silenciou, o numero congelado nunca
   * mais mudou — e o reengate toca de novo achando que ainda ha gente,
   * mesmo que o paciente ja tenha sido atendido por outra via havera
   * muito tempo. E a mesma classe de defeito do Assistente Meeds (D64,
   * "abstencao nao e prova de ainda cheia"): la o sinal expirava em 12s
   * porque um decisor com prazo de validade; aqui nao ha decisor nenhum
   * — o numero so fica parado, o que e pior, porque nunca vira "nao
   * sei" sozinho.
   *
   * Por isso o REENGATE (nao o uso comum de quantosAguardando) passa a
   * exigir leitura FRESCA antes de soar de novo. */
  function evidenciaFrescaDoContador() {
    return ultimoContadorEm > 0 && Date.now() - ultimoContadorEm <= LIMITE_FRESCOR_CONTADOR_MS;
  }

  function textoDoMotivo() {
    var n = quantosAguardando();
    var partes = [];
    if (n > 0) partes.push(n + " aguardando");
    if (chegadaEm) {
      var min = Math.floor((Date.now() - chegadaEm) / 60000);
      if (min >= 1) partes.push("tocando há " + min + " min");
    }
    var espera = esperaDoMaisAntigoMs();
    if (espera !== null && espera >= 60000) partes.push("o mais antigo há " + Math.floor(espera / 60000) + " min");
    return partes.join(" · ") || "Novo paciente na fila";
  }

  /* contagem: quantos a FONTE diz que ha, ou undefined/null quando ela so
   * sabe que "chegou alguem" (o toast). semJanela: a fonte provou, por
   * identidade, que ha um paciente que nenhum aviso anterior cobriu —
   * entao a janela de "mesma chegada" nao se aplica. */
  function sinalizarChegada(origem, contagem, semJanela) {
    var agora = Date.now();
    var desdeUltimo = agora - ultimoDisparo;
    if (desdeUltimo < DEBOUNCE_MS) return false; // toast + rede = um alarme

    var fresco = Fila.lerContadorAguardando();
    var sabido = contagem !== undefined && contagem !== null ? contagem : fresco;

    /* Mesma chegada, visto por outro caminho: dentro da janela e sem
     * nenhum paciente alem dos que ja foram avisados. "Ja avisados" inclui
     * o pico do ULTIMO alarme, e nao so `alertados`: se o toast chegou
     * antes de o contador renderizar, o poll leu 0 e zerou `alertados` —
     * e, quando o contador subiu para 1, a mesma chegada parecia nova. */
    if (!semJanela && desdeUltimo < JANELA_MESMA_CHEGADA_MS &&
        sabido !== null && sabido > 0 && sabido <= Math.max(alertados, picoAvisado)) {
      /* So descarta; NAO absorve a leitura em `alertados`. Absorver parecia
       * natural, mas engole o segundo paciente quando um sai e outro entra
       * em menos de 10 s: ele pareceria "ja avisado" e nunca tocaria. Sem
       * absorver, o contador continua "maior que os avisados" e o alarme
       * dele sai quando a janela expira — atrasado, mas sai. Entre chegar
       * 10 s tarde e nunca chegar, o primeiro e o erro barato. A mesma
       * chegada vista duas vezes, o caso que a absorcao pretendia cobrir,
       * ja e tratada acima: um 0 de renderizacao nao zera `alertados`. */
      return false;
    }

    ultimoDisparo = agora;
    chegadaConfirmadaPeloDom = origem === "contador-dom" || (fresco !== null && fresco > 0);
    if (origem !== "rede-queues-mine") chegadasSemRede++;
    console.debug("[Meeds B] chegada detectada por", origem);
    /* A organizacao de quem chegou so vem da rede (aoResponderFila ja a
     * anotou). Chegada vista pelo toast ou pelo contador ainda nao tem
     * quem: o cartao mostra so a contagem, em vez da de um paciente velho.
     * O repique de 1 min reusa o valor (a rede ja tera trazido). */
    if (origem !== "rede-queues-mine") ultimaOrigem = null;
    /* A contagem usada no texto e a leitura FRESCA do cartao (feita acima),
     * nao a do ultimo poll: quando quem disparou e o toast ou a rede, o
     * proximo poll do DOM (a cada 4 s) ainda nao rodou. Mesma ideia do
     * Assistente Meeds em atualizarDistintivo() — "le o cartao AGORA".
     *
     * Se ninguem sabe quantos sao (o cartao nao esta na tela e a fonte
     * nao diz), a chegada AINDA E uma chegada: pelo menos mais um do que os
     * ja avisados. Sem esse piso a contagem ficava em 0 e a escada inteira
     * — titulo, favicone, notificacao do sistema, lembrete — era pulada
     * justamente quando o medico estava em outra tela (C2). Na duvida,
     * errar para MAIS: contar um a menos deixa um paciente sem aviso. */
    var n = sabido !== null && sabido > 0
      ? sabido
      : Math.max(quantosAguardando(), alertados + 1, 1);
    ultimoContador = n;
    /* So uma LEITURA renova o frescor. Um piso estimado ("pelo menos 1")
     * nao e leitura — e a mesma regra da D64: abstencao nao e prova. */
    if (sabido !== null && sabido > 0) ultimoContadorEm = agora;
    alertados = Math.max(alertados, n);
    picoAvisado = n;
    dispararAlarme("chegada");
    return true;
  }

  /* motivo: "chegada" (padrao) ou "ainda-aguardando" (repique do Discreto:
   * o MESMO paciente de 1 min atras continua na fila, ninguem novo
   * chegou). So muda o TITULO do cartao — o resto do disparo e identico. */
  function dispararAlarme(motivo) {
    if (tocando) return;
    var modo = intensidadeAtual();
    tocando = true;
    chegadaEm = Date.now();
    motivoAtual = motivo || "chegada";

    /* Faixa e moldura so no modo completo. No discreto o aviso e o cartao
     * mais o som curto (duas vezes) mais a escada de atencao; no
     * silencioso, so a escada. */
    var degrau = motivoAtual === "ainda-aguardando" && modo.som === "curto" &&
      (esperaDoMaisAntigoMs() || 0) >= DEGRAU_ESPERA_MS;
    if (modo.banner || degrau) {
      atualizarBanner();
      if (elBanner) elBanner.hidden = false;
      if (elMoldura) elMoldura.hidden = false;
    }

    marcarAtencao(true);

    if (modo.cartao) mostrarCartaoDeChegada(motivo);

    if (modo.som === "repetido") {
      tocarUmaVez();
      var tipo = somDaVez();
      intervaloSirene = setInterval(function () { tocarUmaVez(); }, tipo.intervaloMs);
      /* Trava de seguranca: uma sirene que ninguem silencia nao pode tocar
       * o plantao inteiro. Ao bater o limite ela faz uma parada COMPLETA,
       * que devolve `tocando` a false — senao o alarme travaria em silencio
       * para sempre depois da primeira vez. */
      timeoutLimite = setTimeout(silenciarComReengate, DURACAO_MAX_SOM_MS);
    } else if (modo.som === "curto") {
      /* Toca DUAS vezes, espacadas pelo intervalo natural do proprio som
       * (o mesmo intervaloMs que o modo completo usa para repetir a
       * sirene) — uma vez so passava despercebida num plantao barulhento. */
      var tipoCurto = somDaVez();
      tocarUmaVez(tipoCurto);
      timeoutSomCurtoRepique = setTimeout(function () {
        timeoutSomCurtoRepique = null;
        tocarUmaVez(tipoCurto);
      }, tipoCurto.intervaloMs);
      /* Nao ha o que silenciar num toque curto: o estado volta sozinho,
       * senao o proximo paciente nao dispararia nada (o guard `tocando`
       * do topo barraria). Mas isto e o FIM NATURAL do toque, nao o medico
       * reconhecendo o alarme — por isso NAO passa por silenciarAlarme():
       * ate a v1.4.0 passava, e ele cancelava o repique de 1 min que acabou
       * de ser agendado logo abaixo, 4 s depois (C3). Quem insiste no
       * Discreto e o repique. */
      timeoutLimite = setTimeout(fecharCicloCurto, 4000);
      agendarRepiqueDeEsperaDiscreto();
    } else {
      /* Silencioso: nada a tocar nem a esconder, mas o ciclo precisa se
       * fechar do mesmo jeito — e, como no Discreto, e o FIM NATURAL dele:
       * passar por silenciarAlarme() fechava a janela de aviso 4 s depois
       * de aberta, a que o README diz que "fica ate alguem fechar". */
      timeoutLimite = setTimeout(function () {
        fecharCicloCurto();
        armarReengate();
      }, 4000);
    }
  }

  /* ------------------------------------------------------------------
   * REPIQUE DE ESPERA — SO NO MODO DISCRETO
   * ------------------------------------------------------------------
   * UM SO TIMER, agendado a cada disparo do modo curto — nunca um por
   * paciente. Cada vez que dispara, agenda a PROXIMA checagem em 1 min; na
   * hora de checar, confere de novo se ainda ha alguem esperando E se a
   * intensidade continua Discreto. Se qualquer uma das duas nao for mais
   * verdade, para sozinho — sem precisar de um botao "silenciar" que o
   * Discreto nunca teve.
   *
   * DE PROPOSITO NAO HA LIMITE DE REPETICOES: um alarme que desiste
   * sozinho depois de N vezes pode deixar um paciente esperando sem
   * ninguem saber. A saida para quem quer parar de ouvir e trocar para
   * 🔕 Silencioso.
   * ------------------------------------------------------------------ */
  function agendarRepiqueDeEsperaDiscreto() {
    if (timeoutRepiqueDiscreto) return; // ja ha um repique agendado
    timeoutRepiqueDiscreto = setTimeout(repicarEsperaDiscreto, INTERVALO_REPIQUE_DISCRETO_MS);
  }

  /* jaConsultou: chamado de volta pela consulta que este repique pediu */
  function repicarEsperaDiscreto(jaConsultou) {
    cancelarRepique(); // chamado de volta pela consulta, pode haver outro agendado no meio
    if (quantosAguardando() <= 0) return;           // paciente ja saiu da fila
    if (config.intensidade !== "discreto") {        // medico trocou de modo:
      armarLembreteDeEspera();                      // o lembrete passa ao ritmo do novo modo
      return;
    }
    /* Mesma regra do reengate (D64): sem leitura FRESCA do contador, nao
     * toca as cegas — pede a consulta na hora e decide na resposta; se nao
     * der para consultar (ou ela falhar), reagenda em silencio, no mesmo ritmo. */
    if (!evidenciaFrescaDoContador()) {
      if (jaConsultou !== true && consultarParaDecidir(function () { repicarEsperaDiscreto(true); })) return;
      console.debug("[Meeds B] sem leitura fresca da fila — repique reagendado em silencio");
      agendarRepiqueDeEsperaDiscreto();
      return;
    }
    console.debug("[Meeds B] paciente ainda esperando, repique do modo discreto");
    dispararAlarme("ainda-aguardando");
  }

  function pararSom() {
    if (intervaloSirene) { clearInterval(intervaloSirene); intervaloSirene = null; }
    if (timeoutLimite) { clearTimeout(timeoutLimite); timeoutLimite = null; }
    if (timeoutSomCurtoRepique) { clearTimeout(timeoutSomCurtoRepique); timeoutSomCurtoRepique = null; }
    /* O repique do Discreto NAO e som: e o lembrete. Esta funcao ja o
     * cancelou uma vez, por ter "parar" no nome, e matou o recurso que a
     * v1.4.0 trazia. Cancelar o lembrete e uma decisao — cancelarRepique(). */
  }

  function cancelarRepique() {
    if (timeoutRepiqueDiscreto) { clearTimeout(timeoutRepiqueDiscreto); timeoutRepiqueDiscreto = null; }
  }

  /* Fim natural do toque curto (Discreto). Nao e uma acao do medico: nao
   * esconde o cartao (ele tem a duracao dele), nao fecha a janela de aviso,
   * nao arma o lembrete de 1 min nem cancela o repique. So devolve o estado. */
  function fecharCicloCurto() {
    pararSom();
    tocando = false;
    chegadaEm = null;
  }

  /* A fila esvaziou — medido na tela, na rede, ou pelo medico ao clicar em
   * Atender. Tudo que existia por haver "paciente esperando" perde o
   * motivo: som, faixa, cartao, lembrete e contagem na aba. */
  function aoFilaVazia() {
    alertados = 0;
    ultimoContador = 0;
    if (timeoutReengate) { clearTimeout(timeoutReengate); timeoutReengate = null; }
    cancelarRepique();
    vistoDesde = {};
    if (tocando) silenciarAlarme();
    /* o degrau do Discreto deixa a faixa acesa depois do ciclo curto */
    if (elBanner) elBanner.hidden = true;
    if (elMoldura) elMoldura.hidden = true;
    marcarAtencao(false); // com 0, limpa titulo, favicone e janela
  }

  /* Havia gente esperando quando o alarme ligou (aba recarregada, script
   * atualizado). Nao toca agora — norma 3 — mas tambem nao pode ficar sem
   * lembrete: sem nenhum timer, esse paciente esperaria para sempre se
   * ninguem novo chegasse. */
  function armarLembreteDeEspera() {
    if (tocando || timeoutReengate || timeoutRepiqueDiscreto) return;
    if (config.intensidade === "discreto") {
      agendarRepiqueDeEsperaDiscreto();
      return;
    }
    timeoutReengate = setTimeout(tentarReengatarAlarme, REENGATE_MS);
  }

  /* Toda contagem CONFIRMADA — cartao do DOM ou corpo da rede — passa por
   * aqui. O que o resto do alarme consome e o numero E o instante em que
   * ele foi visto. */
  function registrarLeitura(n) {
    ultimoContador = n;
    ultimoContadorEm = Date.now();
    if (!baseAssentada) {
      baseAssentada = true;
      alertados = n;                       // quem ja estava la nao e "chegada"
    } else if (n < alertados) {
      alertados = n;                       // alguem saiu: o proximo a chegar conta
    }
    /* Toda leitura com gente esperando garante a corrente de lembretes (idempotente):
     * so na base, um esqueleto "0" ou um desconto errado a matavam para sempre. */
    if (n > 0) armarLembreteDeEspera();
    if (n === 0) aoFilaVazia();
  }

  /* "Atender" clicado na linha de um paciente da fila e o sinal mais forte
   * de que ele deixou de esperar — e chega ANTES de a tela mudar, quando o
   * contador ainda existe. So vale na tela da fila: na Agenda o mesmo
   * rotulo atende uma consulta MARCADA, que nao e quem esta na fila, e
   * contar esse clique tiraria um paciente real da memoria do alarme.
   * Se o rotulo mudar, isto simplesmente para de agir e o comportamento
   * volta ao anterior (a contagem so cai quando alguem a le). */
  function aoClicarNaPagina(ev) {
    try {
      var alvo = ev && ev.target;
      var botao = alvo && typeof alvo.closest === "function" ? alvo.closest("button") : null;
      if (!botao) return;
      var rotulo = Fila.normalizar(botao.textContent);
      if (rotulo !== Fila.ROTULO_ATENDER && rotulo.indexOf(Fila.ROTULO_ATENDER + " ") !== 0) return;
      if (Fila.lerContadorAguardando() === null) return; // nao e a tela da fila
      if (atendimentoRecente()) return; // o claim da rede ja descontou este
      ultimoAtendimento = { em: Date.now(), id: null, clique: true };
      aoMedicoAtender();
    } catch (e) {
      /* silencioso: este sinal e reforco, nunca pode quebrar a pagina */
    }
  }

  /* Clique e claim da rede descrevem o MESMO atendimento: o segundo, dentro
   * de 3 s, nao desconta outro paciente. */
  var JANELA_DO_ATENDIMENTO_MS = 3000;
  var ultimoAtendimento = null; // { em, id (so em memoria), clique }
  function atendimentoRecente() {
    return !!ultimoAtendimento && Date.now() - ultimoAtendimento.em <= JANELA_DO_ATENDIMENTO_MS;
  }

  /* Resposta do claim ("Atender"): 2xx = e meu; 4xx = outro medico puxou. */
  function aoResponderClaim(url, status) {
    try {
      if (status >= 200 && status < 300) {
        esconderBarraDaFila(); // o medico vai entrar na consulta: a barra nao pode ficar la
        var m = /\/consultations\/([^\/?]+)\/claim/.exec(String(url));
        var id = m ? m[1] : null;
        /* roteiro da organizacao (ex. callmedusa): abre sobre a consulta, sem navegar */
        if (orientacoes && id && tenantPorId[id]) orientacoes.abrir(tenantPorId[id]);
        if (atendimentoRecente() && (ultimoAtendimento.clique || ultimoAtendimento.id === id)) {
          ultimoAtendimento = { em: ultimoAtendimento.em, id: id, clique: false };
          return;
        }
        /* as mesmas guardas do clique: so desconta quem esta na fila, na tela da fila */
        if (!idsVistos || !idsVistos[id]) return;
        if (Fila.lerContadorAguardando() === null) return;
        ultimoAtendimento = { em: Date.now(), id: id, clique: false };
        aoMedicoAtender();
      } else if (status >= 400 && status < 500) {
        mostrarBarraDaFila("Outro médico já atendeu este paciente.");
      }
    } catch (e) {
      /* silencioso: este sinal e reforco, nunca pode quebrar a pagina */
    }
  }

  function mostrarBarraDaFila(texto) {
    if (!elBarraFila) return;
    shadow.getElementById("mb-fila-mudou-texto").textContent = texto;
    elBarraFila.hidden = false;
  }

  function esconderBarraDaFila() {
    if (elBarraFila) elBarraFila.hidden = true;
  }

  function aoMedicoAtender() {
    var n = Math.max(0, quantosAguardando() - 1);
    ultimoContador = n;
    ultimoContadorEm = Date.now();
    alertados = Math.min(alertados, n);
    if (n === 0) {
      aoFilaVazia();
    } else {
      if (tocando) atualizarBanner();
      marcarAtencao(false);
    }
  }

  function silenciarAlarme() {
    if (timeoutReengate) { clearTimeout(timeoutReengate); timeoutReengate = null; }
    cancelarRepique(); // silenciar DE PROPOSITO tambem cala o lembrete
    pararSom();
    tocando = false;
    chegadaEm = null;
    if (elBanner) elBanner.hidden = true;
    if (elMoldura) elMoldura.hidden = true;
    esconderCartao();
    /* A janela fecha junto com o silenciar: ela existe para chamar de
     * volta, e quem silenciou ja voltou. */
    if (Atencao) Atencao.fecharJanelaDeAviso();
    /* O distintivo NAO some aqui: silenciar o som nao tira o paciente da
     * fila. Ele so some quando a fila esvazia. */
    marcarAtencao(false);
  }

  /* Volta em 1 min, se ainda houver quem esperar nessa hora. */
  function armarReengate() {
    if (timeoutReengate) { clearTimeout(timeoutReengate); timeoutReengate = null; }
    if (quantosAguardando() <= 0) return;
    timeoutReengate = setTimeout(tentarReengatarAlarme, REENGATE_MS);
  }

  /* "Estou indo" — nao e "ignorar". Se o medico nao atender de fato, o
   * alarme volta, que e o acknowledge do plantao de software. */
  function silenciarComReengate() {
    var haviaFila = quantosAguardando() > 0;
    silenciarAlarme();
    if (haviaFila) armarReengate();
  }

  /* Sem leitura fresca do contador (medico fora da tela da fila havera
   * mais de LIMITE_FRESCOR_CONTADOR_MS): nao toca as cegas em cima de um
   * numero que pode ter ficado parado ha minutos. Primeiro pede a consulta
   * na hora (consultarParaDecidir) e decide na resposta. Sem consulta
   * possivel, ou se ela falhar, nao desiste —
   * tenta de novo mais tarde, na MESMA cadencia, ate uma leitura fresca
   * aparecer (o medico volta a tela, ou so o proximo poll de 4s pega o
   * contador visivel de novo). A corrente so morre quando ha PROVA fresca
   * de fila vazia; ate la, ela so para de SOAR sem prova.
   *
   * Vale para TODO lembrete que soa sozinho: o reengate de 1 min, o lembrete
   * de quem ja esperava quando o alarme ligou, e (via
   * repiqueDeEsperaDiscreto) o repique de 1 min do Discreto. */
  function tentarReengatarAlarme(jaConsultou) {
    if (timeoutReengate) clearTimeout(timeoutReengate); // chamado de volta pela consulta, pode haver outro agendado no meio
    timeoutReengate = null;
    if (!evidenciaFrescaDoContador()) {
      /* antes de reagendar: a consulta na hora resolve a duvida (I4) */
      if (jaConsultou !== true && consultarParaDecidir(function () { tentarReengatarAlarme(true); })) return;
      console.debug("[Meeds B] sem leitura fresca da fila apos silenciar — reagendando em silencio, sem tocar");
      timeoutReengate = setTimeout(tentarReengatarAlarme, REENGATE_MS);
      return;
    }
    if (quantosAguardando() > 0) dispararAlarme("ainda-aguardando");
  }

  function marcarAtencao(podeNotificar) {
    if (!Atencao) return;
    var n = quantosAguardando();
    if (n <= 0) {
      Atencao.limpar();
      Atencao.fecharJanelaDeAviso();
      return;
    }

    /* Terceiro canal, e o mais barulhento: a notificacao do sistema
     * aparece e some, a janela FICA na barra de tarefas ate alguem
     * fechar. So abre quando o medico esta FORA da aba — abrir uma
     * janela por cima de quem ja esta olhando o Meeds e so atrapalhar. */
    if (config.janela && podeNotificar && Atencao.ondeEstaOMedico() === "fora") {
      Atencao.abrirJanelaDeAviso({
        titulo: "Paciente na fila",
        corpo: textoDoMotivo(),
      });
    }

    Atencao.marcar({
      contagem: n,
      notificar: !!podeNotificar,
      titulo: "Paciente na fila",
      corpo: textoDoMotivo(),
      tag: "meeds-b-fila",
      exigeInteracao: true,
      aoClicar: silenciarComReengate,
    });
  }

  /* ------------------------------------------------------------------
   * O CARTAO DISCRETO
   * ------------------------------------------------------------------
   * Aparece no canto de baixo pra cima, diz a organizacao e o motivo, e sai
   * sozinho. Nao bloqueia nada e nao repete som — e o meio-termo que
   * faltava entre "sirene" e "nao fico sabendo". Mesma experiencia do
   * Assistente Meeds (ver a nota de paridade la em cima).
   * ------------------------------------------------------------------ */
  function mostrarCartaoDeChegada(motivo) {
    var linhas = [];
    if (ultimaOrigem) linhas.push(ultimaOrigem);
    linhas.push(textoDoMotivo());
    mostrarCartao(motivo === "ainda-aguardando" ? "Paciente ainda aguardando" : "Novo paciente na fila", linhas);
  }

  function mostrarCartao(titulo, linhas) {
    if (!elCartao) return;
    var elTitulo = shadow.getElementById("mb-cartao-titulo");
    var elCorpo = shadow.getElementById("mb-cartao-corpo");
    if (!elTitulo || !elCorpo) return;

    elTitulo.textContent = titulo;
    elCorpo.innerHTML = "";
    linhas.forEach(function (linha) {
      var p = document.createElement("div");
      p.textContent = linha;
      elCorpo.appendChild(p);
    });

    if (timeoutCartao) clearTimeout(timeoutCartao);
    elCartao.hidden = false; // a entrada e uma animacao de CSS, que roda ao aparecer
    timeoutCartao = setTimeout(esconderCartao, DURACAO_CARTAO_MS);
    refletirLateral();
  }

  function esconderCartao() {
    if (timeoutCartao) { clearTimeout(timeoutCartao); timeoutCartao = null; }
    if (!elCartao) return;
    elCartao.hidden = true;
    refletirLateral();
  }

  /* ------------------------------------------------------------------
   * O CARTAO DA AGENDA
   * ------------------------------------------------------------------
   * Fica ate o medico fechar ou o horario acabar (lembrete de hora nao
   * pode sumir sozinho em 12 s), com contagem ao vivo. Quando passa do
   * inicio vira o cartao ambar de "ja comecou".
   * shortcut: um cartao de agenda por vez (a consulta mais nova substitui), empilhar se aparecerem horarios colados.
   * ------------------------------------------------------------------ */
  var DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  function dois(n) { return (n < 10 ? "0" : "") + n; }

  function mostrarLembrete(c) {
    if (!elLembrete) return;
    lembreteAtual = c;
    var d = new Date(c.inicio);
    shadow.getElementById("mb-lembrete-sub").textContent =
      "Agenda de hoje · " + DIAS[d.getDay()] + ", " + dois(d.getDate()) + "/" + dois(d.getMonth() + 1);
    shadow.getElementById("mb-lembrete-hora").textContent = dois(d.getHours()) + "h" + dois(d.getMinutes());
    shadow.getElementById("mb-lembrete-esp").textContent = c.especialidade || "";
    elLembrete.className = ""; // forca atualizarLembrete a desenhar o icone da variante
    elLembrete.hidden = false;
    atualizarLembrete();
  }

  function atualizarLembrete() {
    if (!lembreteAtual || !elLembrete) return;
    var agora = Date.now();
    if (agora >= lembreteAtual.fim) return esconderLembrete();
    var falta = Math.ceil((lembreteAtual.inicio - agora) / 1000);
    var comecou = falta <= 0;
    var conta;
    if (!comecou) conta = "começa em " + Math.floor(falta / 60) + ":" + dois(falta % 60);
    else {
      var min = Math.floor((agora - lembreteAtual.inicio) / 60000);
      conta = min < 1 ? "começando agora" : "começou há " + min + " min";
    }
    var mins = Math.ceil(falta / 60);
    shadow.getElementById("mb-lembrete-titulo").textContent = comecou
      ? "Sua consulta já começou"
      : "Consulta em " + (mins === 1 ? "1 minuto" : mins + " minutos");
    shadow.getElementById("mb-lembrete-frase").textContent = comecou
      ? "Está no horário. O paciente pode estar esperando por você."
      : "Falta pouquinho! Sua consulta já vai começar. Bom atendimento!";
    shadow.getElementById("mb-lembrete-conta").textContent = conta;
    var classe = comecou ? "mb-aviso atencao" : "mb-aviso";
    if (elLembrete.className !== classe) {
      elLembrete.className = classe;
      shadow.getElementById("mb-lembrete-ico").innerHTML = Visual.icone(comecou ? "agenda-atencao" : "agenda");
    }
  }

  function esconderLembrete() {
    lembreteAtual = null;
    if (elLembrete) elLembrete.hidden = true;
    refletirLateral();
  }

  /* So o clique do medico leva a Agenda: nada aqui troca de tela sozinho. */
  function abrirAgenda() {
    esconderLembrete();
    Fila.clicarMenu("agenda");
  }

  /* Badges, sino em alerta e translucidez: tudo o que a lateral mostra,
   * recalculado num lugar so (a cada segundo e a cada mudanca de aviso). */
  function refletirLateral() {
    if (!elDock) return;
    var n = quantosAguardando();
    var badge = shadow.getElementById("mb-badge-fila");
    badge.hidden = !(n > 0);
    badge.textContent = n > 0 ? String(n) : "";
    var temLembrete = !!lembreteAtual;
    shadow.getElementById("mb-badge-agenda").hidden = !temLembrete;
    shadow.getElementById("mb-agenda").className = "mb-bt" + (temLembrete ? " ativo" : "");
    elBotao.className = "mb-bt" + (tocando ? " ativo" : "");
    var alerta = tocando || temLembrete || (elCartao && !elCartao.hidden);
    elDock.className = alerta ? "" : "translucido";
  }

  /* ---------------- sinais ---------------- */

  function lerContadorEReagir() {
    var n = Fila.lerContadorAguardando();
    /* Fora do Pronto Atendimento o cartao nao existe: nao ha o que dizer —
     * e tambem nada a DESdizer. O ultimo numero fica, e a IDADE dele
     * (ultimoContadorEm) e o que qualquer lembrete consulta antes de soar
     * (evidenciaFrescaDoContador). */
    if (n === null) {
      esconderBarraDaFila(); // saiu do PA (ex.: entrou na consulta): a barra nao serve la
      return;
    }

    /* A tela NAO se atualiza sozinha: um numero que nao mudou desde a
     * leitura anterior do DOM nao e evidencia nova. Se a rede leu depois da
     * ultima mudanca do DOM, a rede vale e o numero parado e ignorado —
     * senao a consulta dizia 0 e o contador parado em 1 virava "chegada"
     * a cada 15 s, para sempre (C1). Uma chegada nova aparece como MUDANCA
     * do contador, ou pelo toast. */
    var mudou = n !== ultimoLidoDom;
    ultimoLidoDom = n;
    if (mudou) ultimaMudancaDomEm = Date.now();
    else if (ultimaLeituraRedeEm > ultimaMudancaDomEm) return;

    /* Um "0" logo depois de uma chegada que o contador AINDA NAO mostrava
     * (o toast ou a rede chegaram antes de a tela renderizar) e atraso de
     * renderizacao, nao "a fila esvaziou". Tratar como esvaziou calava o
     * alarme da propria chegada com 1 s de vida e apagava o que ele acabara
     * de aprender. Passada a janela, um 0 que persiste e verdadeiro; e um 0
     * vindo da REDE nunca e adiado — ele e a resposta do servidor. */
    if (n === 0 && !chegadaConfirmadaPeloDom && (alertados > 0 || tocando) &&
        Date.now() - ultimoDisparo < JANELA_MESMA_CHEGADA_MS) {
      return;
    }

    var haviaBase = baseAssentada;
    registrarLeitura(n);
    /* Chegada = mais gente do que a que ja foi AVISADA, nao "o numero
     * subiu desde o poll anterior": a segunda definicao toca de novo para
     * quem o toast ja anunciou e o contador so renderizou depois. */
    if (haviaBase && n > alertados) sinalizarChegada("contador-dom", n);
    if (tocando) atualizarBanner();
    if (n > 0) marcarAtencao(false);
  }

  /* origem: "tela" (o gancho viu a tela buscar) ou "consulta" (a nossa) */
  function aoResponderFila(json, origem) {
    if (origem === "tela") respostasDaTela++;
    var ids;
    try {
      ids = Fila.idsDeFolhas(json);
    } catch (e) {
      return; // formato inesperado: os outros sinais cobrem
    }
    var total = null;
    try {
      total = Fila.contagemDaFila(json); // null = "nao sei", nunca "zero"
    } catch (e) {
      total = null;
    }

    /* so formato reconhecido mexe na espera: "nao sei" nao apaga ninguem */
    if (total !== null) {
      var agoraMs = Date.now();
      var vistoAgora = {};
      var tenantAgora = {};
      Fila.chegadasDaFila(json).forEach(function (c) {
        vistoAgora[c.id] = vistoDesde[c.id] || (c.chegadaMs !== null ? c.chegadaMs : agoraMs);
        if (c.tenant) tenantAgora[c.id] = c.tenant;
      });
      vistoDesde = vistoAgora;
      tenantPorId = tenantAgora;
    }

    var tinhaBase = idsVistos !== null;
    var atual = {};
    var novos = 0;
    var tenantsDosNovos = {};
    for (var i = 0; i < ids.length; i++) {
      atual[ids[i]] = true;
      if (tinhaBase && !idsVistos[ids[i]]) {
        novos++;
        tenantsDosNovos[tenantPorId[ids[i]] || ""] = true;
      }
    }
    /* chegou gente: o cartao diz a organizacao so se todos os novos sao da
     * mesma (e ela e conhecida); senao, so a contagem — nunca adivinha */
    if (novos > 0) {
      var unicos = Object.keys(tenantsDosNovos);
      ultimaOrigem = unicos.length === 1 && unicos[0] ? unicos[0] : null;
    }
    var saiuAlguem = false;
    if (tinhaBase) for (var k in idsVistos) if (!atual[k]) saiuAlguem = true;
    idsVistos = atual;

    /* A tela da fila acabou de ser atualizada; fora dela (consulta propria)
     * o medico ve a lista velha, entao avisamos — sem clicar por ele. */
    if (origem === "tela") esconderBarraDaFila();
    else if (origem === "consulta" && saiuAlguem && Fila.lerContadorAguardando() !== null) {
      mostrarBarraDaFila("A fila mudou — outro médico pode ter atendido.");
    }

    /* Chegadas que o toast ou o contador JA avisaram desde a ultima
     * resposta. Sem este desconto, o clique no menu — que busca a fila e
     * traz o MESMO paciente que acabou de ser anunciado — o contava como
     * novo e tocava de novo, justamente quando o medico chegava para
     * atender (H4). So o que sobra e chegada que ninguem avisou. */
    var jaAvisadas = chegadasSemRede;
    chegadasSemRede = 0;

    /* A rede sabe QUANTOS, em qualquer tela. E a unica fonte que ve a fila
     * vazia quando o contador nao esta na tela (C1). */
    if (total !== null) {
      ultimaLeituraRedeEm = Date.now();
      registrarLeitura(total);
      /* A primeira resposta tambem so assenta a base: se o DOM leu "0" de
       * um esqueleto antes de os dados chegarem, quem ja esperava nao pode
       * virar chegada so porque o numero subiu de 0 para N. */
      if (!tinhaBase && total > alertados) alertados = total;
    }

    if (tinhaBase && novos - jaAvisadas > 0) {
      sinalizarChegada("rede-queues-mine", total, true);
    }
  }

  /* ------------------------------------------------------------------
   * ESCUTA DE REDE
   * ------------------------------------------------------------------
   * O gancho so LE o que a propria tela ja pediu: copia a resposta e
   * devolve a original intacta. Da chamada da tela ele anota tambem o
   * endereco e os cabecalhos (o token), so em memoria, para a NOSSA
   * consulta — um GET de leitura a cada 15 s no mesmo /queues/mine, que
   * e por definicao a fila do medico logado. Nenhum outro dado e pedido.
   * ------------------------------------------------------------------ */
  var INTERVALO_CONSULTA_MS = 15000;
  /* o clique no sino so consulta a versao publicada a cada 30 min (em memoria) */
  var INTERVALO_VERIFICAR_ATUALIZACAO_MS = 30 * 60000;
  var ultimaVerificacaoEm = null;
  /* Abrir os ajustes e "ver se saiu versao nova": confere na hora, e so
   * repete depois de 1 min (abrir e fechar o painel nao vira rajada). */
  var INTERVALO_CONFERIR_NO_PAINEL_MS = 60000;
  var conferidoNoPainelEm = null;
  var instalarNovaVersao = null;  // .user.js da versao nova achada pelo painel
  /* menor que o frescor (40 s): um erro so nao pode calar o lembrete seguinte */
  var ESPERA_APOS_ERRO_MS = 30000;
  /* rede presa (Wi-Fi trocando, notebook acordando) nunca termina sozinha */
  var PRAZO_DA_CONSULTA_MS = 10000;
  var fetchOriginal = null;
  var urlDaFila = null;           // absoluta, da ultima chamada da tela
  var cabecalhosDaFila = null;    // nome -> valor, da ultima chamada da tela; nunca vai a disco
  /* o modo de credenciais que a tela usou: a chamada dela prova que o CORS da API aceita */
  var credenciaisDaFila = "same-origin";
  var consultaSuspensa = false;   // 401/403: espera a tela buscar de novo (token novo)
  var consultaEmAndamento = false;
  var timerConsulta = null;
  var respostasDaTela = 0;        // so para teste: quantas respostas vieram pelo gancho
  var aoTerminarConsulta = null;  // um lembrete esperando a consulta que ele pediu

  /* Headers, array de pares ou objeto simples -> objeto simples */
  function copiarCabecalhos(h) {
    var saida = {};
    if (!h) return saida;
    if (Array.isArray(h)) {
      h.forEach(function (par) { saida[par[0]] = String(par[1]); });
    } else if (typeof h.forEach === "function") {
      h.forEach(function (valor, nome) { saida[nome] = valor; });
    } else {
      Object.keys(h).forEach(function (nome) { saida[nome] = String(h[nome]); });
    }
    return saida;
  }

  /* A tela acabou de buscar a fila: e o endereco e o token mais novos.
   * A consulta so comeca depois da primeira chamada da tela: antes dela
   * nao se sabe o host da API nem o cabecalho de autenticacao. */
  function anotarChamadaDaTela(url, cabecalhos, credenciais) {
    var primeira = urlDaFila === null;
    try {
      urlDaFila = new URL(url, location.href).href;
    } catch (e) {
      return; // sem endereco confiavel, nao ha o que consultar
    }
    /* Uma chamada sem token (ou um XHR que o app abra sem cabecalho) nao
     * pode apagar o token que ja temos: a consulta seguinte levaria 401. */
    if (cabecalhosDaFila === null || temAutorizacao(cabecalhos)) cabecalhosDaFila = cabecalhos;
    credenciaisDaFila = credenciais || "same-origin";
    if (primeira || consultaSuspensa) {
      consultaSuspensa = false;
      refletirEstado();
      agendarConsulta(INTERVALO_CONSULTA_MS);
    }
  }

  function temAutorizacao(cabecalhos) {
    return Object.keys(cabecalhos || {}).some(function (nome) { return nome.toLowerCase() === "authorization"; });
  }

  /* Um lembrete na hora, com a leitura velha: consulta AGORA e decide na
   * resposta (I4). false = nao da para consultar (sem endereco/token
   * capturado, ou suspensa por 401/403) — o lembrete reagenda em silencio. */
  function consultarParaDecidir(decidir) {
    if (!urlDaFila || consultaSuspensa || typeof fetchOriginal !== "function") return false;
    aoTerminarConsulta = decidir;
    if (!consultaEmAndamento) consultarFilaAgora(); // em andamento: o fim dela chama decidir
    return true;
  }

  /* Um timer so: reagendar substitui o anterior, nunca empilha. */
  function agendarConsulta(ms) {
    if (typeof fetchOriginal !== "function") return;
    if (timerConsulta) clearTimeout(timerConsulta);
    timerConsulta = setTimeout(consultarFilaAgora, ms);
  }

  /* GET so de leitura com o token da tela. fetchOriginal, nunca raiz.fetch:
   * a nossa consulta nao passa pelo gancho. */
  function pedirComToken(url, controle) {
    return fetchOriginal.call(raiz, url, {
      method: "GET",
      credentials: credenciaisDaFila,
      cache: "no-store",
      headers: cabecalhosDaFila || {},
      signal: controle ? controle.signal : undefined,
    });
  }

  /* Com responseType "json" o responseText LANCA em vez de devolver o
   * texto, e o corpo ja vem como objeto em `response`. Ler so responseText
   * fazia o sinal morrer em silencio num app que configure o XHR assim. */
  function aoCarregarJson(xhr, fn) {
    xhr.addEventListener("load", function () {
      try {
        if (xhr.status !== 200) return;
        fn(xhr.responseType === "json" ? xhr.response : JSON.parse(xhr.responseText));
      } catch (e) {
        /* silencioso */
      }
    });
  }

  function consultarFilaAgora() {
    if (timerConsulta) clearTimeout(timerConsulta); // pedida por um lembrete, fora do ritmo
    timerConsulta = null;
    if (!urlDaFila) return;
    if (consultaEmAndamento || consultaSuspensa) return agendarConsulta(INTERVALO_CONSULTA_MS);
    consultaEmAndamento = true;
    var controle = typeof raiz.AbortController === "function" ? new raiz.AbortController() : null;
    var prazo = controle ? setTimeout(function () { controle.abort(); }, PRAZO_DA_CONSULTA_MS) : null;
    /* o fim de toda consulta, com ou sem sucesso: libera a proxima e chama o lembrete que esperava */
    function terminar(proxima) {
      if (!consultaEmAndamento) return; // abort tardio depois do fim: ja terminou
      consultaEmAndamento = false;
      if (prazo) clearTimeout(prazo);
      if (proxima) agendarConsulta(proxima);
      var decidir = aoTerminarConsulta;
      aoTerminarConsulta = null;
      if (decidir) decidir();
    }
    function falhou() { terminar(ESPERA_APOS_ERRO_MS); }
    try {
      pedirComToken(urlDaFila, controle)
        .then(function (resposta) {
          if (resposta.status === 401 || resposta.status === 403) {
            consultaSuspensa = true; // sem reagendar: a proxima busca da tela retoma
            refletirEstado();
            return terminar(null);
          }
          if (!resposta.ok) return falhou();
          return resposta.json().then(function (json) {
            aoResponderFila(json, "consulta");
            terminar(INTERVALO_CONSULTA_MS);
          });
        })
        .catch(falhou);
    } catch (e) {
      falhou();
    }
  }

  /* ------------------------------------------------------------------
   * LEMBRETE DE CONSULTA AGENDADA (regras em src/agenda.js)
   * ------------------------------------------------------------------
   * Mesmo token e mesmo host da consulta da fila; um GET a cada 30 s (a API
   * aceita 600 por minuto). Era 1 min, e o Jam de 09/12 mostrou o custo: a
   * tela leu a agenda vazia, a consulta foi criada em cima da hora e o
   * medico abriu a Agenda antes da nossa leitura seguinte. O relogio e checado a cada 15 s porque aba de fundo tem
   * timer atrasado pelo navegador — checar mais vezes reduz o atraso.
   * ------------------------------------------------------------------ */
  var INTERVALO_AGENDA_MS = 30000;
  var VERIFICAR_AGENDA_MS = 15000;
  var consultasDaAgenda = [];     // so horario/especialidade/chave, nunca paciente
  var agendaPedidaEm = 0;
  var lembretesFeitos = new Map(); // chave -> quando avisou (para repetir apos o horario)
  var agendaLidaEm = 0;
  /* insistir exige leitura recente: sem ela nao da para saber se ja iniciou */
  var FRESCOR_PARA_REPETIR_MS = 2 * 60000;

  var agendaEmAndamento = false;
  var ultimaContagemLogada = -1;

  /* chamado so com resposta da semana vigiada (o gancho filtra pela URL) */
  function aoResponderAgenda(json) {
    var lista = Agenda.consultasAgendadas(json);
    if (!lista) return;
    agendaPedidaEm = agendaLidaEm = Date.now(); // a tela acabou de buscar: a nossa consulta espera o proximo ciclo
    consultasDaAgenda = lista; // substitui: cancelada, remarcada ou iniciada some daqui
    var vigentes = new Set(lista.map(function (c) { return c.chave; }));
    lembretesFeitos.forEach(function (_, k) { if (!vigentes.has(k)) lembretesFeitos.delete(k); });
    if (lembreteAtual && !vigentes.has(lembreteAtual.chave)) esconderLembrete(); // iniciou ou cancelou
    verificarLembretes();
  }

  /* Mesmo pedido, prazo e suspensao por 401/403 da consulta da fila. */
  function consultarAgenda() {
    if (!urlDaFila || consultaSuspensa || agendaEmAndamento || typeof fetchOriginal !== "function") return;
    agendaPedidaEm = Date.now();
    var url;
    try { url = new URL(Agenda.caminhoDaSemana(Date.now()), urlDaFila).href; } catch (e) { return; }
    agendaEmAndamento = true;
    var controle = typeof raiz.AbortController === "function" ? new raiz.AbortController() : null;
    var prazo = controle ? setTimeout(function () { controle.abort(); }, PRAZO_DA_CONSULTA_MS) : null;
    function fim() { agendaEmAndamento = false; if (prazo) clearTimeout(prazo); }
    pedirComToken(url, controle)
      .then(function (r) {
        if (r.status === 401 || r.status === 403) { consultaSuspensa = true; refletirEstado(); }
        return r.ok ? r.json() : null;
      })
      .then(function (json) {
        fim();
        if (!json) return;
        aoResponderAgenda(json);
        /* uma linha por mudanca, para um Jam provar que a leitura propria roda */
        if (consultasDaAgenda.length !== ultimaContagemLogada) {
          ultimaContagemLogada = consultasDaAgenda.length;
          console.info("[Meeds B] agenda lida sozinha: " + ultimaContagemLogada + " consulta(s) por vir ou em andamento na semana.");
        }
      })
      .catch(fim);
  }

  function verificarLembretes() {
    if (config.lembreteAgenda === false) return; // desligado nos ajustes: nem consulta a agenda
    var agora = Date.now();
    if (agora - agendaPedidaEm >= INTERVALO_AGENDA_MS) consultarAgenda();
    var fresca = agora - agendaLidaEm <= FRESCOR_PARA_REPETIR_MS;
    Agenda.lembretesDevidos(consultasDaAgenda, agora, lembretesFeitos).forEach(function (c) {
      if (lembretesFeitos.has(c.chave) && !fresca) return;
      lembretesFeitos.set(c.chave, agora);
      avisarConsulta(c, Agenda.mensagem(c, agora));
    });
  }

  /* Avisa nos tres modos: lembrete de agenda foi pedido pelo medico e e raro.
   * Silencioso so tira o som. */
  /* O som da agenda e do medico para a agenda, separado da intensidade da
   * fila: antes usava o som curto do Discreto e passava despercebido. Toca
   * duas vezes, como o Discreto faz, porque uma vez so some num plantao. */
  function tocarSomDaAgenda() {
    var som = SONS[config.somAgenda];
    if (!som) return; // "nenhum"
    tocarUmaVez(som);
    setTimeout(function () { tocarUmaVez(som); }, som.intervaloMs || 1500);
  }

  function avisarConsulta(c, m) {
    tocarSomDaAgenda();
    mostrarLembrete(c);
    if (Atencao && Atencao.ondeEstaOMedico() === "fora") {
      Atencao.notificar({
        titulo: m.titulo,
        corpo: m.corpo,
        tag: "meeds-b-agenda",
        exigeInteracao: true,
        /* sem aoClicar: o clique so traz a aba para frente. Trocar de tela
         * daqui tiraria o medico de um atendimento em curso (a notificacao
         * repete a cada minuto e pode ser clicada no meio de outra consulta).
         * Ir para a Agenda fica com os botoes do cartao e da lateral. */
      });
    }
  }

  function instalarEscutaDeRede() {
    fetchOriginal = raiz.fetch;
    if (typeof fetchOriginal === "function") {
      raiz.fetch = function (entrada, opcoes) {
        var url = typeof entrada === "string" ? entrada : (entrada && entrada.url) || "";
        var promessa = fetchOriginal.apply(this, arguments);
        var metodoDoPedido = (opcoes && opcoes.method) || (entrada && typeof entrada !== "string" && entrada.method);
        if (Fila.ehChamadaDeClaim(url, metodoDoPedido)) {
          promessa.then(function (resposta) { aoResponderClaim(url, resposta.status); }).catch(function () {});
        }
        if (Agenda.ehDaSemanaVigiada(url, Date.now())) {
          promessa.then(function (r) {
            if (r.ok) r.clone().json().then(aoResponderAgenda).catch(function () {});
          }).catch(function () {});
        }
        if (Fila.ehChamadaDaFila(url)) {
          try {
            var pedido = typeof entrada !== "string" && entrada ? entrada : {};
            anotarChamadaDaTela(url, copiarCabecalhos((opcoes && opcoes.headers) || pedido.headers),
              (opcoes && opcoes.credentials) || pedido.credentials);
          } catch (e) {
            /* silencioso: anotar e reforco, nunca pode quebrar a pagina */
          }
          promessa
            .then(function (resposta) {
              /* clone(): ler o corpo consome o stream, e consumir o
               * original deixaria a tela sem os dados dela. */
              resposta.clone().json().then(function (json) { aoResponderFila(json, "tela"); }).catch(function () {});
              return resposta;
            })
            .catch(function () {});
        }
        return promessa;
      };
    }

    var abrirOriginal = raiz.XMLHttpRequest && raiz.XMLHttpRequest.prototype.open;
    if (abrirOriginal) {
      raiz.XMLHttpRequest.prototype.open = function (metodo, url) {
        this.__meedsBUrl = url;
        this.__meedsBMetodo = metodo;
        return abrirOriginal.apply(this, arguments);
      };
      var cabecalhoOriginal = raiz.XMLHttpRequest.prototype.setRequestHeader;
      if (cabecalhoOriginal) {
        raiz.XMLHttpRequest.prototype.setRequestHeader = function (nome, valor) {
          (this.__meedsBCabecalhos = this.__meedsBCabecalhos || {})[nome] = String(valor);
          return cabecalhoOriginal.apply(this, arguments);
        };
      }
      var enviarOriginal = raiz.XMLHttpRequest.prototype.send;
      raiz.XMLHttpRequest.prototype.send = function () {
        var xhr = this;
        if (Fila.ehChamadaDeClaim(xhr.__meedsBUrl, xhr.__meedsBMetodo)) {
          xhr.addEventListener("load", function () { aoResponderClaim(xhr.__meedsBUrl, xhr.status); });
        }
        if (Agenda.ehDaSemanaVigiada(xhr.__meedsBUrl, Date.now())) aoCarregarJson(xhr, aoResponderAgenda);
        if (Fila.ehChamadaDaFila(xhr.__meedsBUrl)) {
          try {
            anotarChamadaDaTela(xhr.__meedsBUrl, xhr.__meedsBCabecalhos || {},
              xhr.withCredentials ? "include" : "same-origin");
          } catch (e) {
            /* silencioso: anotar e reforco, nunca pode quebrar a pagina */
          }
          aoCarregarJson(xhr, function (corpo) { aoResponderFila(corpo, "tela"); });
        }
        return enviarOriginal.apply(this, arguments);
      };
    }
  }

  /* ---------------- interface ---------------- */

  var CSS = [
    ":host { all: initial; }",
    Visual.CSS,
    Convite.CSS,
    Orientacoes.CSS,
    /* acima do sino, embaixo a direita; abaixo do painel (z-index) para ele cobrir o cartao, nunca o contrario */
    "#mb-atualizacao {",
    "  position: fixed; right: 92px; bottom: 24px; z-index: 2147483002; width: 320px; max-width: calc(100vw - 108px);",
    "  background: #fff; color: #1f2a37; border-radius: 20px; box-shadow: 0 20px 60px rgba(0,0,0,.3);",
    "  font: 400 13.5px/1.5 system-ui, sans-serif; overflow: hidden;",
    "}",
    "#mb-atualizacao[hidden] { display: none; }",
    "#mb-atualizacao p { margin: 0; padding: 14px 18px 4px; }",
    "#mb-atualizacao .mb-atu-botoes { display: flex; gap: 8px; flex-wrap: wrap; padding: 10px 18px 16px; }",
    "#mb-atualizacao button.mb-atu-bt {",
    "  border: none; border-radius: 10px; padding: 9px 14px; font: 600 13px system-ui, sans-serif;",
    "  cursor: pointer; background: #f1f3f5; color: #1f2a37;",
    "}",
    "#mb-atualizacao button.mb-atu-bt.principal { background: #0b7285; color: #fff; }",
    "#mb-atualizacao button.mb-atu-bt:focus-visible { outline: 2px solid #0b7285; outline-offset: 2px; }",
    /* A lateral do Assistente Meeds (#dock do core/dock.js), com os mesmos
       tokens: o medico que usa os dois nao precisa reaprender. Recolhida e
       translucida enquanto nada acontece; inteira quando ha aviso. */
    ":host { --ms-tinta:#0b7285; --ms-tinta-escura:#095c6b; --ms-tinta-fundo:#e6f4f5; --ms-linha-tinta:#b6dde1;",
    "  --ms-texto:#1f2a37; --ms-texto-2:#5b6573; --ms-linha:#e3e7ec; --ms-fundo-2:#f1f3f5; --ms-fundo-3:#e9ecef;",
    "  --ms-ease:cubic-bezier(.23,1,.32,1);",
    "  --ms-fonte:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif; }",
    "#mb-dock {",
    "  position: fixed; right: 16px; bottom: 24px; z-index: 2147483000;",
    "  display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 8px;",
    "  background: #fff; border: 1px solid var(--ms-linha); border-radius: 20px;",
    "  box-shadow: 0 12px 32px rgba(15,23,42,.16); font-family: var(--ms-fonte);",
    "  transition: opacity .45s ease;",
    "}",
    "#mb-dock.translucido { opacity: .28; }",
    "#mb-dock.translucido:hover, #mb-dock.translucido:focus-within { opacity: 1; transition-duration: .12s; }",
    "@media (hover: none) { #mb-dock.translucido { opacity: .5; } }",
    ".mb-sigla { width: 36px; height: 36px; border-radius: 12px; background: var(--ms-tinta); color: #fff;",
    "  display: flex; align-items: center; justify-content: center; font: 800 14px var(--ms-fonte); margin-bottom: 4px; }",
    ".mb-bt { position: relative; width: 48px; height: 48px; border: none; border-radius: 12px; background: transparent;",
    "  cursor: pointer; padding: 0; display: flex; align-items: center; justify-content: center; }",
    ".mb-bt svg { width: 24px; height: 24px; display: block; }",
    ".mb-bt:hover { background: var(--ms-fundo-2); }",
    ".mb-bt:active { background: var(--ms-fundo-3); transform: scale(.98); }",
    ".mb-bt:focus-visible { outline: 2px solid var(--ms-tinta); outline-offset: 2px; }",
    "#mb-botao.ativo { background: linear-gradient(135deg,#f97316,#dc2626); animation: mb-sino-pulsa 2.2s ease-in-out infinite; }",
    "#mb-botao.ativo svg path { stroke: #fff; }",
    "@keyframes mb-sino-pulsa { 0%,100% { box-shadow: 0 0 0 0 rgba(220,38,38,.45); } 50% { box-shadow: 0 0 0 8px rgba(220,38,38,0); } }",
    "#mb-agenda.ativo { background: var(--ms-tinta-fundo); }",
    ".mb-badge { position: absolute; top: 2px; right: 2px; min-width: 20px; height: 20px; padding: 0 5px; box-sizing: border-box;",
    "  border-radius: 10px; border: 2px solid #fff; background: #dc2626; color: #fff;",
    "  font: 800 11px/16px var(--ms-fonte); text-align: center; font-variant-numeric: tabular-nums; }",
    ".mb-badge.tinta { background: var(--ms-tinta); }",
    ".mb-badge[hidden] { display: none; }",
    ".mb-divisoria { width: 28px; height: 1px; background: var(--ms-linha); margin: 2px 0; }",
    "#mb-banner {",
    "  position: fixed; top: 0; left: 0; right: 0; z-index: 2147483001;",
    "  display: flex; align-items: center; justify-content: center; gap: 14px; flex-wrap: wrap;",
    "  padding: 13px 18px; color: #fff; font: 700 16px system-ui, sans-serif;",
    "  background: linear-gradient(90deg,#dc2626,#f97316,#dc2626); background-size: 200% 100%;",
    "  animation: mb-desliza 1.1s linear infinite;",
    "}",
    "#mb-banner[hidden], #mb-moldura[hidden], #mb-painel[hidden], #mb-fila-mudou[hidden] { display: none; }",
    "#mb-fila-mudou {",
    /* embaixo e a esquerda: o topo e do banner do alarme (com o "Silenciar"), e o canto direito do sino e da engrenagem */
    "  position: fixed; bottom: 20px; left: 20px; max-width: calc(100vw - 130px); z-index: 2147483001;",
    "  display: flex; align-items: center; gap: 14px; flex-wrap: wrap; border-radius: 8px; box-shadow: 0 8px 24px rgba(15,23,42,.3);",
    "  padding: 10px 16px; color: #fff; font: 600 14px var(--ms-fonte); background: #16221f;",
    "}",
    "#mb-fila-mudou button {",
    "  background: rgba(255,255,255,.2); border: 1.5px solid rgba(255,255,255,.75); color: #fff;",
    "  padding: 6px 14px; border-radius: 8px; font: 700 14px system-ui, sans-serif; cursor: pointer;",
    "}",
    "@keyframes mb-desliza { from { background-position: 0 0; } to { background-position: 200% 0; } }",
    "#mb-motivo { font-weight: 500; font-size: 14px; opacity: .95; }",
    ".mb-banner-ico svg { width: 22px; height: 22px; display: block; }",
    "#mb-banner button {",
    "  background: rgba(255,255,255,.2); border: 1.5px solid rgba(255,255,255,.75); color: #fff;",
    "  padding: 7px 15px; border-radius: 8px; font: 700 14px system-ui, sans-serif; cursor: pointer;",
    "}",
    "#mb-moldura {",
    "  position: fixed; inset: 0; z-index: 2147482999; pointer-events: none;",
    "  box-shadow: inset 0 0 0 6px rgba(220,38,38,.9), inset 0 0 60px rgba(220,38,38,.35);",
    "  animation: mb-pulsa 1.1s ease-in-out infinite;",
    "}",
    "@keyframes mb-pulsa {",
    "  0%,100% { box-shadow: inset 0 0 0 6px rgba(220,38,38,.9), inset 0 0 60px rgba(220,38,38,.35); }",
    "  50% { box-shadow: inset 0 0 0 12px rgba(248,113,113,1), inset 0 0 110px rgba(220,38,38,.6); }",
    "}",
    /* Quem pediu menos movimento no sistema nao esta pedindo menos
       alarme: o som, o vermelho e o texto continuam. So para de pulsar. */
    "@media (prefers-reduced-motion: reduce) { #mb-banner, #mb-moldura { animation: none !important; } }",
    "#mb-painel {",
    "  position: fixed; right: 92px; bottom: 24px; z-index: 2147483002; width: 340px; max-width: calc(100vw - 108px);",
    "  max-height: calc(100vh - 48px); overflow: auto; box-sizing: border-box;",
    "  background: #fff; color: var(--ms-texto); border-radius: 20px; padding: 0 18px 18px;",
    "  box-shadow: 0 20px 60px rgba(15,23,42,.28); font: 400 13px var(--ms-fonte);",
    "}",
    "#mb-painel .msc-head { margin: 0 -18px 4px; }",
    "#mb-painel .mb-rotulo { display: block; font-size: 12px; font-weight: 600; color: var(--ms-texto-2); margin: 14px 0 6px; }",
    "#mb-painel select, #mb-painel input[type=range] { width: 100%; box-sizing: border-box; accent-color: var(--ms-tinta); }",
    "#mb-painel select { padding: 8px; border-radius: 8px; border: 1px solid var(--ms-linha); font: inherit; color: var(--ms-texto); background: #fff; }",
    ".mb-intensidades { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }",
    ".mb-int { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 10px 4px; cursor: pointer;",
    "  border: 1px solid var(--ms-linha); border-radius: 10px; background: #fff; color: var(--ms-texto); font: 600 12.5px var(--ms-fonte); }",
    ".mb-int svg { width: 24px; height: 24px; }",
    ".mb-int:hover { background: var(--ms-fundo-2); }",
    ".mb-int[aria-pressed=true] { background: var(--ms-tinta-fundo); border-color: var(--ms-tinta); color: var(--ms-tinta-escura); }",
    ".mb-int:focus-visible { outline: 2px solid var(--ms-tinta); outline-offset: 2px; }",
    "#mb-painel label.mb-linha { display:flex; align-items:center; gap:10px; font-weight:600; color:var(--ms-texto); margin:14px 0 4px; cursor:pointer; }",
    "#mb-painel label.mb-linha input { width:auto; margin:0; accent-color: var(--ms-tinta); }",
    "#mb-painel label.mb-linha[hidden] { display:none; }",
    "#mb-painel label.mb-linha small { display:block; font-weight:400; font-size:11.5px; color:var(--ms-texto-2); }",
    "#mb-painel label.mb-chave { justify-content: space-between; }",
    "#mb-painel label.mb-chave input { appearance: none; -webkit-appearance: none; flex: none; width: 40px; height: 24px; border-radius: 12px;",
    "  background: #cdd3da; position: relative; cursor: pointer; transition: background .18s var(--ms-ease); }",
    "#mb-painel label.mb-chave input::after { content: ''; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%;",
    "  background: #fff; box-shadow: 0 1px 3px rgba(15,23,42,.25); transition: transform .18s var(--ms-ease); }",
    "#mb-painel label.mb-chave input:checked { background: var(--ms-tinta); }",
    "#mb-painel label.mb-chave input:checked::after { transform: translateX(16px); }",
    "#mb-painel label.mb-chave input:focus-visible { outline: 2px solid var(--ms-tinta); outline-offset: 2px; }",
    "#mb-painel .mb-dica { font-size:11.5px; color:var(--ms-texto-2); line-height:1.45; margin:6px 0 4px; }",
    "#mb-estado { font-size: 11.5px; color: var(--ms-texto-2); line-height: 1.5; margin-top: 12px; }",
    "#mb-painel button.acao {",
    "  margin-top: 10px; width: 100%; padding: 9px; border-radius: 8px; cursor: pointer;",
    "  border: 1px solid var(--ms-linha-tinta); background: #fff; color: var(--ms-tinta-escura); font: 600 12.5px var(--ms-fonte);",
    "}",
    "#mb-painel button.acao:hover { background: var(--ms-tinta-fundo); }",
    "#mb-painel button.acao:disabled { opacity: .45; cursor: default; }",
    "#mb-liberar[hidden] { display: none; }",
    ".mb-versao { margin: 12px 0 2px; padding: 10px 12px; border-radius: 10px; background: var(--ms-fundo-2);",
    "  font-size: 12.5px; color: var(--ms-texto-2); display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }",
    ".mb-versao[hidden], .mb-versao button[hidden] { display: none; }",
    ".mb-versao.nova { background: var(--ms-tinta-fundo); color: var(--ms-tinta-escura); font-weight: 600; }",
    ".mb-versao span { flex: 1; min-width: 160px; }",
    /* Os cartoes de aviso do Suite (.ms-aviso): nascem ao lado da lateral,
       perto do sino que os originou, e empilham (agenda e fila convivem). */
    ".mb-avisos { position: fixed; right: 92px; bottom: 24px; z-index: 2147483001; width: min(380px, calc(100vw - 108px));",
    "  display: flex; flex-direction: column; gap: 10px; font-family: var(--ms-fonte); pointer-events: none; }",
    ".mb-aviso { pointer-events: auto; background: #fff; color: var(--ms-texto); border: 1px solid var(--ms-linha); border-radius: 10px;",
    "  box-shadow: 0 4px 14px rgba(15,23,42,.18); padding: 14px 14px 14px 16px; font-size: 13px; line-height: 1.5;",
    "  animation: mb-aviso-entra .18s ease-out; }",
    ".mb-aviso[hidden] { display: none; }",
    "@keyframes mb-aviso-entra { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }",
    ".mb-aviso.atencao { background: #fffbeb; border-color: #fde68a; animation: mb-aviso-entra .18s ease-out, mb-aviso-pulsa .9s ease-in-out .3s 3; }",
    "@keyframes mb-aviso-pulsa { 0%,100% { box-shadow: 0 4px 14px rgba(15,23,42,.18); } 50% { box-shadow: 0 4px 14px rgba(15,23,42,.18), 0 0 0 5px rgba(253,230,138,.9); } }",
    ".mb-aviso-cab { display: flex; align-items: flex-start; gap: 12px; }",
    ".mb-aviso-ico { width: 32px; height: 32px; border-radius: 10px; background: var(--ms-tinta-fundo); flex: none;",
    "  display: flex; align-items: center; justify-content: center; }",
    ".mb-aviso-ico svg { width: 20px; height: 20px; display: block; }",
    ".mb-aviso-ico.fila { background: #fff4e6; }",
    ".mb-aviso.atencao .mb-aviso-ico { background: #fef3c7; }",
    ".mb-aviso-txt { flex: 1; min-width: 0; }",
    ".mb-aviso-titulo { margin: 0; font-size: 13px; font-weight: 600; line-height: 1.3; color: var(--ms-tinta-escura); }",
    ".mb-aviso.atencao .mb-aviso-titulo { color: #92400e; }",
    ".mb-aviso-sub { margin: 2px 0 0; font-size: 12.5px; color: var(--ms-texto-2); }",
    ".mb-aviso-x { width: 28px; height: 28px; border: none; border-radius: 8px; background: transparent; color: #5f6a77;",
    "  cursor: pointer; padding: 0; flex: none; display: flex; align-items: center; justify-content: center; }",
    ".mb-aviso-x svg { width: 16px; height: 16px; }",
    ".mb-aviso-x:hover { background: var(--ms-fundo-2); }",
    ".mb-aviso-corpo { margin: 8px 0 0 44px; }",
    ".mb-aviso-corpo p { margin: 0; }",
    ".mb-destaque { display: flex; align-items: baseline; flex-wrap: wrap; gap: 0 8px; margin-bottom: 4px; }",
    ".mb-destaque b { font-size: 22px; font-weight: 800; line-height: 1.1; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }",
    ".mb-destaque span { font-size: 13px; font-weight: 600; color: var(--ms-texto-2); }",
    ".mb-pilula { display: inline-flex; align-items: center; gap: 6px; margin-top: 8px; padding: 3px 10px; border-radius: 999px;",
    "  background: var(--ms-tinta-fundo); color: var(--ms-tinta-escura); font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; }",
    ".mb-pilula svg { width: 13px; height: 13px; }",
    ".mb-aviso.atencao .mb-pilula { background: #fef3c7; color: #92400e; }",
    ".mb-aviso-acoes { display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0 0 44px; }",
    ".mb-aviso-btn { border: none; border-radius: 6px; background: var(--ms-tinta); color: #fff; cursor: pointer;",
    "  padding: 8px 14px; font: 600 13px var(--ms-fonte); }",
    ".mb-aviso-btn:hover { background: var(--ms-tinta-escura); }",
    ".mb-aviso-btn.sec { background: #fff; color: var(--ms-tinta-escura); border: 1px solid var(--ms-linha-tinta); }",
    ".mb-aviso-btn.sec:hover { background: var(--ms-tinta-fundo); }",
    ".mb-aviso-btn:focus-visible, .mb-aviso-x:focus-visible { outline: 2px solid var(--ms-tinta); outline-offset: 2px; }",
    "@media (prefers-reduced-motion: reduce) { .mb-aviso, .mb-aviso.atencao, #mb-botao.ativo { animation: none !important; } #mb-dock { transition: none; } }",
    /* iPad: a lateral vira barra embaixo (no toque nao da para "espiar" o
       canto) e os cartoes ficam centralizados sobre ela, com alvos de 44px. */
    "@media (max-width: 820px) {",
    "  #mb-dock { flex-direction: row; right: auto; left: 50%; bottom: 16px; transform: translateX(-50%); }",
    "  .mb-sigla { margin: 0 4px 0 0; }",
    "  .mb-divisoria { width: 1px; height: 28px; margin: 0 2px; }",
    "  .mb-avisos, #mb-painel, #mb-convite, #mb-atualizacao { right: auto; left: 50%; transform: translateX(-50%); width: min(400px, calc(100vw - 24px)); bottom: 96px; }",
    "  .mb-aviso-btn { min-height: 44px; font-size: 14px; padding: 0 18px; }",
    "  .mb-aviso-x, #mb-painel .msc-fechar { width: 44px; height: 44px; }",
    "  #mb-fila-mudou { bottom: 96px; }",
    "}",
  ].join("\n");

  function montarUI() {
    var host = document.createElement("div");
    host.id = "meeds-b-host";
    (document.body || document.documentElement).appendChild(host);
    shadow = host.attachShadow({ mode: "open" });

    var estilo = document.createElement("style");
    estilo.textContent = CSS;
    shadow.appendChild(estilo);

    shadow.innerHTML +=
      '<div id="mb-moldura" hidden></div>' +
      '<div id="mb-banner" hidden>' +
      '  <span class="mb-banner-ico" aria-hidden="true">' + Visual.icone("sirene") + "</span>" +
      '  <span id="mb-banner-titulo">Novo paciente na fila!</span>' +
      '  <span id="mb-motivo"></span>' +
      '  <button type="button" id="mb-silenciar">Silenciar alarme</button>' +
      "</div>" +
      '<div id="mb-fila-mudou" role="status" hidden>' +
      '  <span id="mb-fila-mudou-texto"></span>' +
      '  <button type="button" id="mb-atualizar-fila">Atualizar fila</button>' +
      "</div>" +
      /* A lateral: sino (clique cicla a intensidade, como o botao de som do
       * Waze), agenda (leva a Agenda do app) e a engrenagem, que e o caminho
       * visivel para os ajustes. */
      '<div id="mb-dock" class="translucido" role="toolbar" aria-label="Meeds B">' +
      '  <span class="mb-sigla" aria-hidden="true">B</span>' +
      '  <button type="button" class="mb-bt" id="mb-botao" title="Alarme de fila" aria-label="Alarme de fila">' +
      '    <span id="mb-sino"></span><span class="mb-badge" id="mb-badge-fila" hidden></span></button>' +
      '  <button type="button" class="mb-bt" id="mb-agenda" title="Abrir a Agenda" aria-label="Abrir a Agenda">' +
      Visual.icone("agenda") + '<span class="mb-badge tinta" id="mb-badge-agenda" hidden>1</span></button>' +
      '  <span class="mb-divisoria" aria-hidden="true"></span>' +
      '  <button type="button" class="mb-bt" id="mb-config" title="Ajustes do Meeds B" aria-label="Ajustes do Meeds B">' +
      Visual.icone("engrenagem") + "</button>" +
      "</div>" +
      '<div id="mb-painel" role="dialog" aria-labelledby="mb-painel-titulo" hidden>' +
      '  <div id="mb-cabecalho"></div>' +
      '  <div class="mb-versao" id="mb-versao" role="status" hidden><span id="mb-versao-texto"></span>' +
      '    <button type="button" class="mb-aviso-btn" id="mb-versao-atualizar" hidden>Atualizar agora</button></div>' +
      '  <span class="mb-rotulo" id="mb-intensidade-rotulo">Quanto o alarme de fila deve incomodar</span>' +
      '  <div class="mb-intensidades" role="group" aria-labelledby="mb-intensidade-rotulo">' +
      ORDEM_INTENSIDADE.map(function (k) {
        return '<button type="button" class="mb-int" id="mb-int-' + k + '" aria-pressed="false">' +
          Visual.sino(k) + INTENSIDADES[k].rotulo + "</button>";
      }).join("") +
      "  </div>" +
      '  <div class="mb-dica" id="mb-intensidade-dica"></div>' +
      '  <label class="mb-linha mb-chave" for="mb-lembrete-agenda"><span>Lembrar das consultas agendadas' +
      "    <small>5 minutos antes do horário, em qualquer intensidade</small></span>" +
      '    <input type="checkbox" id="mb-lembrete-agenda" /></label>' +
      '  <label class="mb-rotulo" for="mb-som-agenda">Som do lembrete de agenda</label><select id="mb-som-agenda">' +
      Object.keys(SONS).map(function (id) { return '<option value="' + id + '">' + SONS[id].nome + "</option>"; }).join("") +
      '<option value="nenhum">Sem som (só cartão e notificação)</option></select>' +
      '  <label class="mb-rotulo" for="mb-som" id="mb-som-rotulo">Som</label><select id="mb-som"></select>' +
      '  <label class="mb-rotulo" for="mb-volume">Volume</label><input type="range" id="mb-volume" min="0" max="100" step="5" />' +
      '  <button type="button" class="acao" id="mb-testar">Testar som</button>' +
      '  <label class="mb-linha" id="mb-janela-linha" for="mb-janela" hidden>' +
      '    <input type="checkbox" id="mb-janela" /> Abrir uma janela de aviso' +
      "  </label>" +
      '  <div class="mb-dica" id="mb-janela-dica"></div>' +
      '  <button type="button" class="acao" id="mb-convite-abrir">Configurar avisos fora da aba</button>' +
      '  <div id="mb-estado"></div>' +
      '  <button type="button" class="acao" id="mb-liberar" hidden>Ativar avisos do sistema</button>' +
      "</div>" +
      '<div id="mb-convite" role="dialog" aria-labelledby="mb-convite-titulo" hidden></div>' +
      '<div id="mb-orient" hidden></div>' +
      '<div id="mb-atualizacao" role="dialog" aria-labelledby="mb-atualizacao-titulo" hidden></div>' +
      '<div class="mb-avisos">' +
      /* lembrete da agenda: role=alert porque e sensivel a hora */
      '  <div class="mb-aviso" id="mb-lembrete" role="alert" hidden>' +
      '    <div class="mb-aviso-cab"><span class="mb-aviso-ico" id="mb-lembrete-ico" aria-hidden="true"></span>' +
      '      <div class="mb-aviso-txt"><h3 class="mb-aviso-titulo" id="mb-lembrete-titulo"></h3><p class="mb-aviso-sub" id="mb-lembrete-sub"></p></div>' +
      '      <button type="button" class="mb-aviso-x" id="mb-lembrete-fechar" aria-label="Fechar aviso">' + Visual.icone("x") + "</button></div>" +
      '    <div class="mb-aviso-corpo"><div class="mb-destaque"><b id="mb-lembrete-hora"></b><span id="mb-lembrete-esp"></span></div>' +
      '      <p id="mb-lembrete-frase"></p>' +
      '      <span class="mb-pilula" aria-live="off">' + Visual.icone("relogio") + '<span id="mb-lembrete-conta"></span></span></div>' +
      '    <div class="mb-aviso-acoes"><button type="button" class="mb-aviso-btn" id="mb-lembrete-abrir">Abrir agenda</button>' +
      '      <button type="button" class="mb-aviso-btn sec" id="mb-lembrete-ok">Ok</button></div>' +
      "  </div>" +
      '  <div class="mb-aviso" id="mb-cartao" role="status" hidden>' +
      '    <div class="mb-aviso-cab"><span class="mb-aviso-ico fila" aria-hidden="true">' + Visual.icone("fila") + "</span>" +
      '      <div class="mb-aviso-txt"><h3 class="mb-aviso-titulo" id="mb-cartao-titulo"></h3><div class="mb-aviso-sub" id="mb-cartao-corpo"></div></div>' +
      '      <button type="button" class="mb-aviso-x" id="mb-cartao-fechar" aria-label="Fechar aviso">' + Visual.icone("x") + "</button></div>" +
      '    <div class="mb-aviso-acoes"><button type="button" class="mb-aviso-btn" id="mb-cartao-ir">Ir para a fila</button>' +
      '      <button type="button" class="mb-aviso-btn sec" id="mb-cartao-ok">Ok</button></div>' +
      "  </div>" +
      "</div>";

    elMoldura = shadow.getElementById("mb-moldura");
    elBanner = shadow.getElementById("mb-banner");
    elBotao = shadow.getElementById("mb-botao");
    elBarraFila = shadow.getElementById("mb-fila-mudou");
    shadow.getElementById("mb-atualizar-fila").addEventListener("click", function () {
      /* Nunca recarrega a pagina: no meio de um atendimento isso perderia o
       * que o medico digitou. Sem o menu, a barra so some. */
      esconderBarraDaFila();
      Fila.clicarMenu("pronto atendimento");
    });
    elPainel = shadow.getElementById("mb-painel");
    desenharCabecalho();
    elCartao = shadow.getElementById("mb-cartao");
    elLembrete = shadow.getElementById("mb-lembrete");
    elDock = shadow.getElementById("mb-dock");
    shadow.getElementById("mb-cartao-fechar").addEventListener("click", esconderCartao);
    shadow.getElementById("mb-cartao-ok").addEventListener("click", esconderCartao);
    shadow.getElementById("mb-cartao-ir").addEventListener("click", function () {
      esconderCartao();
      Fila.clicarMenu("pronto atendimento");
    });
    shadow.getElementById("mb-lembrete-fechar").addEventListener("click", esconderLembrete);
    shadow.getElementById("mb-lembrete-ok").addEventListener("click", esconderLembrete);
    shadow.getElementById("mb-lembrete-abrir").addEventListener("click", abrirAgenda);
    shadow.getElementById("mb-agenda").addEventListener("click", abrirAgenda);
    shadow.getElementById("mb-versao-atualizar").addEventListener("click", function () {
      if (instalarNovaVersao) raiz.open(instalarNovaVersao, "_blank"); // o Tampermonkey/Userscripts mostra a tela de atualizacao
    });
    elPainel.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") elPainel.hidden = true;
    });
    elAtualizacao = shadow.getElementById("mb-atualizacao");
    elAtualizacao.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") fecharAtualizacao();
    });
    convite = Convite.criar({ shadow: shadow, Atencao: Atencao, aoConcluir: aoConcluirConvite });
    orientacoes = Orientacoes.criar({ shadow: shadow });
    shadow.getElementById("mb-convite-abrir").addEventListener("click", function () {
      elPainel.hidden = true;
      convite.abrir();
    });
    var elConfig = shadow.getElementById("mb-config");

    var sel = shadow.getElementById("mb-som");

    /* Como o botao de som do Waze: um toque cicla entre as intensidades,
     * em vez de so ligar e desligar. A engrenagem ao lado (elConfig,
     * abaixo) e o jeito visivel de chegar aos ajustes — direito/shift no
     * sino continuam funcionando, para quem ja usa assim. */
    elBotao.addEventListener("click", function (ev) {
      if (ev.shiftKey) return abrirPainel();
      /* Aproveita o gesto para destravar o audio: o navegador so deixa
       * tocar som depois de uma interacao do usuario. */
      contexto();
      verificarAtualizacao();
      var i = ORDEM_INTENSIDADE.indexOf(config.intensidade);
      config.intensidade = ORDEM_INTENSIDADE[(i + 1) % ORDEM_INTENSIDADE.length];
      if (config.intensidade === "silencioso" && tocando) silenciarAlarme();
      gravar();
      refletir();
    });
    elBotao.addEventListener("contextmenu", function (ev) {
      ev.preventDefault();
      abrirPainel();
    });
    elConfig.addEventListener("click", function (ev) {
      ev.stopPropagation();
      abrirPainel();
    });
    shadow.getElementById("mb-silenciar").addEventListener("click", silenciarComReengate);
    sel.addEventListener("change", function () {
      if (intensidadeAtual().som === "curto") config.somCurto = sel.value;
      else config.som = sel.value;
      gravar();
      /* Toca a amostra na hora. Antes era preciso escolher e depois
       * clicar em "Testar" — dois passos para responder "como e esse?",
       * que e a unica pergunta que existe ao mexer nessa lista. */
      contexto();
      tocarUmaVez(SONS[sel.value]);
    });

    ORDEM_INTENSIDADE.forEach(function (k) {
      shadow.getElementById("mb-int-" + k).addEventListener("click", function () {
        config.intensidade = k;
        if (config.intensidade === "silencioso" && tocando) silenciarAlarme();
        gravar();
        refletir();
      });
    });
    shadow.getElementById("mb-som-agenda").addEventListener("change", function (ev) {
      config.somAgenda = ev.target.value;
      gravar();
      contexto();
      tocarSomDaAgenda(); // a amostra na hora, como na lista do alarme
    });
    shadow.getElementById("mb-lembrete-agenda").addEventListener("change", function (ev) {
      config.lembreteAgenda = ev.target.checked;
      if (!config.lembreteAgenda) esconderLembrete();
      gravar();
    });

    shadow.getElementById("mb-janela").addEventListener("change", function (ev) {
      config.janela = ev.target.checked;
      gravar();
      /* Abre uma de teste no ato: e a unica forma de o medico descobrir
       * AGORA que o navegador bloqueia pop-up, em vez de as 3 da manha
       * quando o aviso nao vier. */
      if (config.janela && Atencao) {
        Atencao.abrirJanelaDeAviso({
          titulo: "Janela de aviso ligada",
          corpo: "É assim que ela vai aparecer quando chegar paciente.",
        });
        setTimeout(function () { Atencao.fecharJanelaDeAviso(); }, 3000);
      }
      refletirJanela();
    });
    shadow.getElementById("mb-volume").addEventListener("input", function (ev) {
      config.volume = parseInt(ev.target.value, 10);
      gravar();
    });
    shadow.getElementById("mb-testar").addEventListener("click", function () {
      contexto();
      tocarUmaVez();
    });
    shadow.getElementById("mb-liberar").addEventListener("click", function () {
      if (!Atencao) return;
      Atencao.pedirPermissaoDeNotificacao().then(function (liberou) {
        refletirEstado();
        /* O Edge silencia esse pedido de fabrica e so pisca um sino na
         * barra de endereco. Sem esta linha o medico clica e parece que
         * nada aconteceu. */
        if (!liberou && Atencao.permissaoDeNotificacao() === "default") {
          shadow.getElementById("mb-estado").textContent =
            "O navegador não mostrou a pergunta — ele silencia esse pedido por padrão. " +
            "Procure o ícone de sino na barra de endereço e escolha permitir.";
        }
      });
    });

    document.addEventListener("click", function (ev) {
      if (!elPainel || elPainel.hidden) return;
      if (!ev.composedPath || ev.composedPath().indexOf(host) === -1) elPainel.hidden = true;
    });

    refletir();
    /* O convite espera 3 s: o medico acabou de abrir a pagina e o painel de
     * avisos nao pode competir com ela. No silencioso nao convida: quem
     * escolheu nao ser avisado nao quer pergunta sobre avisos. */
    setTimeout(function () {
      if (config.convite === "pendente" && config.intensidade !== "silencioso") convite.abrir();
    }, 3000);
  }

  /* Grava o que o convite decidiu; `janela` so vem quando ele decidiu sobre ela. */
  function aoConcluirConvite(r) {
    if (typeof r.janela === "boolean") config.janela = r.janela;
    if (r.visto) config.convite = "visto";
    gravar();
    refletirJanela();
  }

  /* O subtitulo diz a intensidade atual, entao o cabecalho e redesenhado
   * a cada refletir() — e o X precisa ser ligado de novo a cada vez. */
  function desenharCabecalho() {
    var el = shadow && shadow.getElementById("mb-cabecalho");
    if (!el) return;
    el.innerHTML = Visual.cabecalho({
      titulo: "Alarme e lembretes",
      subtitulo: "Meeds B" + (raiz.MeedsBVersao ? " · versão " + raiz.MeedsBVersao : "") + " · modo " + intensidadeAtual().rotulo.toLowerCase(),
      idFechar: "mb-fechar",
    }).replace("<h2>", '<h2 id="mb-painel-titulo">');
    shadow.getElementById("mb-fechar").addEventListener("click", function () {
      elPainel.hidden = true;
    });
  }

  function fecharAtualizacao() {
    elAtualizacao.hidden = true;
    elAtualizacao.innerHTML = "";
  }

  function mostrarAtualizacao(nova, atual, instalar) {
    elAtualizacao.innerHTML =
      Visual.cabecalho({ titulo: "Nova versão do alarme", idFechar: "mb-atualizacao-fechar" })
        .replace("<h2>", '<h2 id="mb-atualizacao-titulo">') +
      "<p>A versão " + nova + " está disponível (você usa a " + atual + ").</p>" +
      '<div class="mb-atu-botoes">' +
      '<button type="button" class="mb-atu-bt principal" id="mb-atualizar">Atualizar agora</button>' +
      '<button type="button" class="mb-atu-bt" id="mb-atualizacao-depois">Depois</button></div>';
    elAtualizacao.hidden = false;
    shadow.getElementById("mb-atualizacao-fechar").addEventListener("click", fecharAtualizacao);
    shadow.getElementById("mb-atualizacao-depois").addEventListener("click", fecharAtualizacao);
    shadow.getElementById("mb-atualizar").addEventListener("click", function () {
      raiz.open(instalar, "_blank"); // o Tampermonkey/Userscripts mostra a tela de atualizacao
      fecharAtualizacao();
    });
    var foco = shadow.getElementById("mb-atualizar");
    if (foco && foco.focus) foco.focus();
  }

  /* No clique do sino, no maximo a cada 30 min; sem versao nova nada aparece. */
  function verificarAtualizacao() {
    if (!Atualizacao || !raiz.MeedsBVersao) return;
    var agora = Date.now();
    if (ultimaVerificacaoEm !== null && agora - ultimaVerificacaoEm < INTERVALO_VERIFICAR_ATUALIZACAO_MS) return;
    ultimaVerificacaoEm = agora;
    var variante = typeof GM_getValue === "function" ? "tampermonkey" : "safari";
    Atualizacao.verificar(raiz.MeedsBVersao, variante, function (r) {
      if (r.nova) mostrarAtualizacao(r.versao, raiz.MeedsBVersao, r.instalar);
    });
  }

  function abrirPainel() {
    elPainel.hidden = !elPainel.hidden;
    if (!elPainel.hidden) {
      refletirEstado();
      conferirVersaoNoPainel();
    }
  }

  /* Diz no topo do painel se ha versao nova, com o botao de atualizar ali
   * mesmo: o medico abre os ajustes e ja ve, sem esperar o clique no sino. */
  function conferirVersaoNoPainel() {
    var caixa = shadow.getElementById("mb-versao");
    if (!Atualizacao || !raiz.MeedsBVersao) return;
    var agora = Date.now();
    if (conferidoNoPainelEm !== null && agora - conferidoNoPainelEm < INTERVALO_CONFERIR_NO_PAINEL_MS) return;
    conferidoNoPainelEm = agora;
    var texto = shadow.getElementById("mb-versao-texto");
    var botao = shadow.getElementById("mb-versao-atualizar");
    var atual = raiz.MeedsBVersao;
    caixa.hidden = false;
    caixa.className = "mb-versao";
    botao.hidden = true;
    texto.textContent = "Versão " + atual + " · conferindo se há atualização…";
    var variante = typeof GM_getValue === "function" ? "tampermonkey" : "safari";
    Atualizacao.verificar(atual, variante, function (r) {
      if (r.nova) {
        caixa.className = "mb-versao nova";
        texto.textContent = "Saiu a versão " + r.versao + " (você usa a " + atual + ").";
        botao.hidden = false;
        instalarNovaVersao = r.instalar;
      } else if (r.versao) {
        texto.textContent = "Você está na versão mais recente (" + atual + ").";
      } else {
        texto.textContent = "Versão " + atual + ". Não deu para conferir atualização agora.";
      }
    });
  }

  function atualizarBanner() {
    if (!shadow) return;
    var titulo = shadow.getElementById("mb-banner-titulo");
    if (titulo) {
      titulo.textContent = motivoAtual === "ainda-aguardando"
        ? "Paciente ainda aguardando"
        : "Novo paciente na fila!";
    }
    var el = shadow.getElementById("mb-motivo");
    if (el) el.textContent = textoDoMotivo();
  }

  function refletir() {
    if (!elBotao) return;
    var modo = intensidadeAtual();
    shadow.getElementById("mb-sino").innerHTML = Visual.sino(config.intensidade);
    elBotao.setAttribute("aria-label", "Alarme de fila: modo " + modo.rotulo.toLowerCase());
    elBotao.title =
      "Alarme: " + modo.rotulo + " — " + modo.resumo +
      " Clique para trocar de intensidade; a engrenagem abre os ajustes.";

    if (shadow) {
      desenharCabecalho();
      var curto = modo.som === "curto";
      preencherSons(curto);
      var sel = shadow.getElementById("mb-som");
      if (sel) sel.value = curto ? config.somCurto : config.som;
      var rotuloSom = shadow.getElementById("mb-som-rotulo");
      if (rotuloSom) {
        rotuloSom.textContent = curto ? "Som da fila (modo discreto)" : "Som da fila (modo completo)";
      }
      /* No silencioso nao toca som nenhum. Deixar a lista e o botao de
       * testar ativos ali seria oferecer um controle que nao faz nada —
       * o medico mexe, nao ouve, e conclui que o alarme quebrou. */
      var mudo = modo.som === false;
      var testar = shadow.getElementById("mb-testar");
      if (sel) sel.disabled = mudo;
      if (testar) testar.disabled = mudo;
      if (rotuloSom) rotuloSom.style.opacity = mudo ? ".45" : "";
      shadow.getElementById("mb-volume").value = config.volume;
      var dica = shadow.getElementById("mb-intensidade-dica");
      if (dica) dica.textContent = modo.resumo;
      ORDEM_INTENSIDADE.forEach(function (k) {
        shadow.getElementById("mb-int-" + k).setAttribute("aria-pressed", String(k === config.intensidade));
      });
      shadow.getElementById("mb-lembrete-agenda").checked = config.lembreteAgenda !== false;
      shadow.getElementById("mb-som-agenda").value = config.somAgenda;
      refletirLateral();
      refletirJanela();
    }
  }

  /* A lista de sons muda com a intensidade: no discreto so aparecem os
   * curtos, no completo so os que repetem. Mostrar os onze sempre faria
   * o medico escolher uma sirene para o modo que toca uma vez so — e ela
   * sairia truncada, sem ele entender por que. */
  function preencherSons(curto) {
    var sel = shadow.getElementById("mb-som");
    if (!sel) return;
    var querido = curto ? config.somCurto : config.som;
    if (sel.getAttribute("data-curto") === String(curto)) return; // ja esta certa
    sel.setAttribute("data-curto", String(curto));
    sel.innerHTML = "";
    Object.keys(SONS)
      .filter(function (id) { return !!SONS[id].curto === curto; })
      .forEach(function (id) {
        var o = document.createElement("option");
        o.value = id;
        o.textContent = SONS[id].nome;
        sel.appendChild(o);
      });
    sel.value = querido;
  }

  /* A janela de aviso depende de coisas que a tela precisa dizer: no
   * iPad ela nao existe, e no Chrome pode ter sido bloqueada. Uma chave
   * que nao explica por que nao funcionou vira desconfianca no resto. */
  function refletirJanela() {
    var linha = shadow.getElementById("mb-janela-linha");
    var chave = shadow.getElementById("mb-janela");
    var dica = shadow.getElementById("mb-janela-dica");
    if (!linha || !chave || !Atencao) return;

    if (!Atencao.suportaJanela()) {
      /* No iPad nao ha janela: o iOS abre uma ABA por cima do Meeds, e
       * so a partir de um gesto. Oferecer a opcao ali seria oferecer algo
       * que nao acontece — e a instrucao de desbloquear pop-up fala de um
       * icone na barra de enderecos que o iPad nao tem. */
      linha.hidden = true;
      return;
    }
    linha.hidden = false;
    chave.checked = !!config.janela;
    if (dica) {
      dica.textContent = Atencao.janelaBloqueada()
        ? "O navegador bloqueou a janela. Procure o ícone de pop-up bloqueado na barra de endereço e permita para este site."
        : "Abre uma janelinha que fica na barra de tarefas até você fechar. Só aparece quando você está fora da aba do Meeds.";
    }
  }

  /* O aviso do sistema nao e uma chave: e como o alarme funciona. O que
   * o limita e PERMISSAO do navegador, e permissao nao se resolve com um
   * liga/desliga — se resolve pedindo. A tela diz o estado e oferece o
   * unico passo que resolve, quando existe um. */
  function refletirEstado() {
    if (!shadow) return;
    var estado = shadow.getElementById("mb-estado");
    var botao = shadow.getElementById("mb-liberar");
    var permissao = Atencao ? Atencao.permissaoDeNotificacao() : "indisponivel";
    botao.hidden = permissao !== "default";

    if (permissao === "granted") {
      estado.textContent =
        "Avisos do sistema ligados. Aparecem com o navegador minimizado; clicar traz a aba " +
        "para frente e silencia — se você não atender, o alarme volta em 1 minuto.";
    } else if (permissao === "denied") {
      estado.textContent =
        "As notificações estão bloqueadas para este site. Libere no cadeado da barra de " +
        "endereço para ser avisado fora da aba. O alarme continua tocando aqui dentro.";
    } else if (permissao === "indisponivel") {
      estado.textContent =
        "Este navegador não oferece notificação do sistema. O alarme continua tocando nesta aba.";
    } else {
      estado.textContent =
        "Você pode ser avisado mesmo com o navegador minimizado. O navegador pede sua " +
        "autorização uma vez.";
    }
    if (Atencao && Atencao.suportaTelaAcesa()) {
      estado.textContent += " A tela não apaga enquanto esta aba estiver aberta.";
    }
    if (consultaSuspensa) {
      estado.textContent = "A consulta automática da fila parou (sessão expirada?). " +
        "Abra o Pronto atendimento para retomar. " + estado.textContent;
    }
  }

  /* ---------------- ligar tudo ---------------- */

  function iniciar() {
    carregarConfig();
    instalarEscutaDeRede(); // a consulta propria comeca na primeira busca da fila pela tela

    function quandoTiverCorpo() {
      if (!document.body) return setTimeout(quandoTiverCorpo, 200);
      montarUI();
      /* Fase de captura: o clique em "Atender" precisa ser visto ANTES de o
       * app trocar de tela e fazer o contador sumir. */
      document.addEventListener("click", aoClicarNaPagina, true);
      pararToast = Fila.observarToast(function () { sinalizarChegada("toast-do-app"); });
      timers.push(setInterval(lerContadorEReagir, INTERVALO_DOM_MS));
      timers.push(setInterval(verificarLembretes, VERIFICAR_AGENDA_MS));
      timers.push(setInterval(function () { atualizarLembrete(); refletirLateral(); }, 1000));
      lerContadorEReagir();
      if (Atencao) {
        Atencao.manterTelaAcesa(true);
        pararSuspensao = Atencao.aoAcordarDeSuspensao(function (atrasoMs) {
          // silencioso = alarme mudo de proposito: avisar que ele "nao
          // tocou" enquanto suspenso seria alarme falso sobre um alarme
          // que o medico ja escolheu nao ouvir
          if (config.intensidade === "silencioso") return;
          var min = Math.round(atrasoMs / 60000);
          if (min < 2) return;
          console.warn("[Meeds B] aba suspensa por ~" + min + " min; o alarme nao pode tocar.");
          alertarSuspensao(min);
        });
      }
      console.debug("[Meeds B] alarme de fila no ar.");
    }
    quandoTiverCorpo();
  }

  /* Aba suspensa pelo navegador (o Edge faz isso de fabrica) para os
   * timers: a tela deixa de consultar a fila e o alarme simplesmente nao
   * toca — sem erro, sem aviso. Nao da para impedir pela pagina; da para
   * contar ao medico que houve um periodo sem vigilancia. */
  function alertarSuspensao(min) {
    if (!shadow) return;
    var el = shadow.getElementById("mb-estado");
    elPainel.hidden = false;
    if (el) {
      el.textContent =
        "Esta aba ficou suspensa pelo navegador por cerca de " + min +
        " min e o alarme não pôde tocar nesse período. Confira a fila.";
    }
  }

  raiz.MeedsB = {
    iniciar: iniciar,
    /* expostos para teste */
    _sinalizarChegada: function (o) { sinalizarChegada(o); },
    _aoResponderFila: function (j, origem) { aoResponderFila(j, origem); },
    _passoDoConvite: function () { return convite ? convite.passo() : null; },
    _estado: function () {
      return {
        tocando: tocando,
        aguardando: quantosAguardando(),
        alertados: alertados,
        intensidade: config && config.intensidade,
        config: config,
        respostasDaTela: respostasDaTela,
      };
    },
    /* Exposto para o teste de reengate (o mesmo defeito da D64 do
     * Assistente Meeds, ver evidenciaFrescaDoContador). Entra direto
     * pelo estado interno, sem depender do polling de 4s do DOM. */
    _definirContador: function (n) { ultimoContador = n; ultimoContadorEm = Date.now(); },
    _envelhecerContador: function (ms) { ultimoContadorEm -= ms; },
    _dispararAlarme: function () { dispararAlarme(); },
    _silenciarComReengate: function () { silenciarComReengate(); },
    _configurar: function (c) { config = Object.assign(config || {}, c); },
    _carregarConfig: function () { carregarConfig(); },
  };
})(typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis);
