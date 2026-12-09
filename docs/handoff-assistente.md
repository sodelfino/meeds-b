# Handoff: assistente Meeds B (lateral, avisos de agenda e de fila)

Protótipo: [`prototipo/assistente.html`](../prototipo/assistente.html). Abra no navegador e troque o estado na coluna da esquerda. A URL aceita `?estado=agenda|agenda-comecou|fila-discreto|fila-completo|outro-medico|ajustes|repouso`, `&aparelho=ipad` e `&fora=1`.
Destino: userscript ES5 sem dependências, em Shadow DOM (`src/alarme.js` monta a UI; `src/visual.js` guarda ícones e CSS compartilhado).

## Visão geral

O Meeds B passa a ser **irmão do Assistente Meeds** (meeds-suite): mesma lateral, mesmos cartões de aviso, mesma faixa vermelha. São os mesmos médicos, e eles já sabem usar esse layout. Ele junta duas funções:

1. **Alarme de fila**, que já existe: Completo, Discreto e Silencioso.
2. **Lembrete de consulta agendada**, novo na 1.7: aviso 5 minutos antes (eram 2 na 1.7.0), ou "já começou" se a aba acordou atrasada.

Contexto de uso: plantão de teleconsulta, metade no computador com várias janelas abertas, metade no iPad. O médico precisa entender em 1 segundo o que aconteceu e agir com um toque. Quando nada está acontecendo, o assistente fica recolhido e translúcido.

O que muda em relação à 1.6 (o "impacto na versão do alarme"):

| Hoje (1.6) | Novo |
|---|---|
| Sino redondo solto (`#mb-botao`) e engrenagem escura (`#mb-config`) | Uma lateral branca recolhida, no padrão `#dock` do Suite: sigla "B", sino, agenda, engrenagem |
| Cartão do Discreto escuro (`#mb-cartao`, fundo `#16221f`) | Cartão de aviso branco do Suite (`.ms-aviso`), com ícone, título, destaque e ações |
| Painel com `<select>` de intensidade e emoji | Painel com o cabeçalho `.msc-head`, três botões de intensidade com ícone e um interruptor do lembrete |
| Emoji nos títulos (🚨, 🔔, ⚙️) | Ícones SVG em duas cores na grade de 24, como o `core/icones.js` do Suite (emoji só na notificação do sistema operacional) |
| Faixa vermelha e moldura | **Sem mudança**: já são iguais às do Suite |

## Layout

Tudo fica em posição fixa sobre o Meeds Doctor e nada empurra o layout do app. Ordem de empilhamento (z-index a partir de `Z = 2147483000`):

| Camada | z-index | Posição (computador) |
|---|---|---|
| Moldura vermelha | `Z - 1` | `inset: 0`, `pointer-events: none` |
| Lateral (`.dock`) | `Z` | `right: 16px; bottom: 24px` |
| Cartões de aviso (`.avisos`) | `Z + 1` | `right: 92px; bottom: 24px`, largura `min(380px, 100vw - 108px)`, em coluna com `gap: 10px` |
| Faixa vermelha (`.banner`) | `Z + 2` | `top: 0; left: 0; right: 0` |
| Toast | `Z + 3` | centro, `bottom: 28px`, `max-width: 360px` |
| Painel de ajustes | `Z + 4` | `right: 92px; bottom: 24px`, largura 340px |

Por que `right: 92px`: o cartão nasce encostado à esquerda da lateral (16 px + 48 px de botão + 2×8 px de padding + 12 px de respiro), igual ao `#avisos` do Suite. Assim o aviso aparece perto do sino que o originou.

## Design tokens

Os nomes e valores vêm de `meeds-suite/core/dock.js` (`:host`). **Use os mesmos nomes `--ms-*`.** Se um dia os dois scripts compartilharem CSS, nada precisa ser renomeado.

| Token | Valor | Uso |
|---|---|---|
| `--ms-tinta` | `#0b7285` | Sigla "B", botão primário, interruptor ligado, badge da agenda, anel de foco |
| `--ms-tinta-escura` | `#095c6b` | Título do aviso, hover do primário, texto do botão secundário |
| `--ms-tinta-fundo` | `#e6f4f5` | Fundo do ícone do aviso, pílula da contagem, botão da agenda em alerta, intensidade selecionada |
| `--ms-linha-tinta` | `#b6dde1` | Borda do botão secundário |
| `--ms-texto` | `#1f2a37` | Texto principal, hora em destaque |
| `--ms-texto-2` | `#5b6573` | Subtítulo, especialidade, dicas |
| `--ms-texto-3` | `#5f6a77` | X de fechar |
| `--ms-linha` | `#e3e7ec` | Bordas da lateral e do cartão, divisória acima da engrenagem |
| `--ms-fundo-2` / `--ms-fundo-3` | `#f1f3f5` / `#e9ecef` | Hover / pressionado dos botões da lateral, fundo do X do painel |
| `--ms-ambar-fundo` / `--ms-ambar-borda` / `--ms-ambar-texto` | `#fffbeb` / `#fde68a` / `#92400e` | Aviso de atenção ("já começou"); o Suite usa os mesmos valores literais em `.ms-aviso-atencao` |
| `--ms-vermelho` / `--ms-laranja` | `#dc2626` / `#f97316` | Faixa, moldura, sino em alerta, badge da fila |
| `--ms-ease` | `cubic-bezier(.23,1,.32,1)` | Interruptor e transições de layout |
| Raios | 6 px botão do aviso · 10 px cartão de aviso e intensidades · 12 px botões da lateral e sigla · 20 px lateral e painel | |
| Sombra da lateral | `0 12px 32px rgba(15,23,42,.16)` | |
| Sombra do cartão | `0 4px 14px rgba(15,23,42,.18)` | |
| Sombra do painel | `0 20px 60px rgba(15,23,42,.28)` | |
| Fonte | `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif` | Toda a UI; números com `font-variant-numeric: tabular-nums` |

Escala de tipo:

| Papel | Tamanho / peso / altura |
|---|---|
| Título do painel (`.msc-head h2`) | 16 / 700 / 1.25 |
| Título do aviso | 13 / 600 / 1.3 (o mesmo `.ms-aviso-titulo` do Suite) |
| Hora ou contagem em destaque | 22 / 800 / 1.1, `letter-spacing: -.01em`, tabular |
| Corpo do aviso | 13 / 400 / 1.5 |
| Subtítulo do aviso, especialidade | 12,5–13 / 400–600 |
| Pílula da contagem | 12 / 700 |
| Botão do aviso | 13 / 600 (14 no iPad) |
| Badge | 11 / 800 |
| Faixa | 16 / 700, motivo 14 / 500 |

## Componentes

| Componente | Variantes | Conteúdo / props | Notas |
|---|---|---|---|
| **Lateral** (`.dock`) | `translucido` (repouso), `tem-alerta` | sigla "B"; sino (ícone pela intensidade: `sino`, `sino-baixo`, `sino-mudo`); agenda; engrenagem | Recolhida sempre: botões de 48×48, sem rótulo, nome no `title`/`aria-label`. Em repouso fica com `opacity: .28` (`.5` em telas de toque) e volta a 1 com hover ou foco. Em alerta, nunca translúcida |
| Botão do sino | normal, `ativo` (Completo tocando) | badge vermelho com a contagem da fila | `ativo` = degradê laranja→vermelho + pulso de 2,2 s, copiado do Suite |
| Botão da agenda | normal, `ativo-agenda` | badge azul-petróleo "1" enquanto há lembrete aberto | Novo. O clique leva à Agenda pelo menu do app (`Fila.clicarMenu("agenda")`) |
| **Cartão de aviso** (`.aviso`) | `agenda`, `agenda-comecou` (`.atencao`), `fila` | ícone 32×32 em fundo de 10 px de raio; título; subtítulo; destaque (hora ou número grande + rótulo); frase; pílula de contagem; 1 ou 2 ações; X | O corpo e as ações recuam 56 px para alinhar com o título, não com o ícone |
| Faixa (`.banner`) | só no Completo | ícone de sirene, "Novo paciente na fila!", motivo, "Silenciar 1 min" | Igual à 1.6 e ao Suite; troque o emoji 🚨 pelo SVG |
| Moldura (`.moldura`) | só no Completo | — | Igual à 1.6 |
| Toast | neutro | texto curto | Fundo `#16221f`, 8 px de raio. Usado para "Outro médico já atendeu este paciente." |
| **Painel de ajustes** | — | cabeçalho `.msc-head` (ícone do sino em `#fff4e6`, título, versão, X); intensidade (3 botões); interruptor "Lembrar das consultas agendadas"; volume; estado das notificações | Os três botões de intensidade substituem o `<select>`: o médico vê os três ícones que já conhece do sino |
| Notificação do sistema | agenda, fila | título + corpo | Já existe (`Atencao.notificar`). O texto da agenda é o de `src/agenda.js` |

### Textos

| Estado | Título | Subtítulo | Destaque | Frase | Pílula | Ações |
|---|---|---|---|---|---|---|
| Agenda, 5 min antes | Consulta em 5 minutos | Agenda de hoje · {dia da semana}, {dd/mm} | {hh}h{mm} + {Especialidade} | Falta pouquinho! Sua consulta já vai começar. Bom atendimento! | começa em {m:ss}, ao vivo | **Abrir agenda** · Ok |
| Agenda, já começou | Sua consulta já começou | idem | idem | Está no horário. O paciente pode estar esperando por você. | começou há {n} min | **Abrir agenda** · Ok |
| Fila, Discreto | Novo paciente na fila (ou "Paciente ainda aguardando" no repique) | Pronto atendimento · {Cidade}, quando a cidade é lida com segurança | {n} + aguardando | — | o mais antigo há {n} min | **Ir para a fila** · Ok |
| Fila, Completo (faixa) | Novo paciente na fila! | — | — | {n} aguardando · o mais antigo há {n} min | — | Silenciar 1 min |

O título da notificação do sistema continua com 📅: o SO não desenha SVG.

## Estados e interações

| Elemento | Estado | Comportamento |
|---|---|---|
| Lateral | repouso | 28% de opacidade; volta a 100% em `.12s` no hover/foco e some de novo em `.45s` |
| Lateral | algum aviso ativo | 100% e sem translucidez enquanto o aviso existir |
| Botão da lateral | hover / pressionado / foco | `--ms-fundo-2` / `--ms-fundo-3` + `scale(.98)` / anel de 2 px `--ms-foco`, `offset 2px` |
| Sino | clique | Igual à 1.6: alterna a intensidade e confere se há versão nova |
| Agenda | clique | Abre a Agenda do app (clique que o próprio médico daria) e fecha o lembrete |
| Engrenagem | clique | Abre ou fecha o painel |
| Cartão de agenda | Abrir agenda | Clica no menu "Agenda" do app e fecha o cartão |
| Cartão | Ok / X | Fecha. Não silencia nada além deste aviso; a consulta não volta a avisar (`lembretesFeitos`) |
| Cartão de agenda | contagem | Atualiza a cada 1 s; aos 0 s vira "começando agora"; ao passar do horário troca para a variante "já começou" na próxima verificação (15 s) |
| Cartão de agenda | fim do horário (`slotEnd`) | Sai sozinho |
| Cartão da fila (Discreto) | sem ação | Sai sozinho em 12 s (`DURACAO_CARTAO_MS`), como hoje |
| Cartão da fila | Ir para a fila | `Fila.clicarMenuProntoAtendimento()` → `clicarMenu("pronto atendimento")` |
| Faixa | Silenciar 1 min | `silenciarComReengate()`, como hoje |
| Intensidade (painel) | clique | Grava na hora; o ícone do sino da lateral acompanha |
| Interruptor do lembrete | desligado | Para de consultar a agenda (não chama `consultarAgenda`) e não avisa. **Novo campo de config:** `lembreteAgenda: true` por padrão |
| Vários avisos ao mesmo tempo | — | Empilham em `.avisos`, o mais novo embaixo, perto do olhar. Agenda e fila convivem; a faixa do Completo fica acima de tudo |

## Comportamento responsivo

| Largura do host | Mudanças |
|---|---|
| Computador (> 820 px) | Layout padrão acima |
| iPad (≤ 820 px) | A lateral vira barra horizontal centralizada embaixo (`bottom: 16px`), com a divisória da engrenagem na vertical. Avisos e painel continuam com a silhueta estreita do Suite, centralizados sobre a barra (`left: 50%; transform: translateX(-50%); width: min(400px, 100vw - 24px); bottom: 96px`). Botões do aviso sobem para 44 px de altura e 14 px de fonte, e os X de fechar para 44×44 (alvo de toque). Lateral em repouso a 50% de opacidade, porque no toque não dá para "espiar antes" |
| Celular (< 560 px) | O mesmo do iPad. O Meeds Doctor não é usado no celular, mas nada pode quebrar |

Use `@media (max-width: 820px)` no Shadow DOM. No protótipo isso é simulado com a classe `.ipad` e uma container query.

## Casos de borda

- **Sem nada acontecendo:** só a lateral translúcida. Nada de cartão vazio.
- **Especialidade ausente:** o destaque mostra só a hora; a frase não cita especialidade (`mensagem()` já trata isso).
- **Especialidade longa** (ex.: "Medicina de Família e Comunidade"): o destaque quebra linha (`flex-wrap`); não truncar, porque a especialidade decide se o médico se prepara.
- **Cidade não confirmada:** o subtítulo da fila fica só "Pronto atendimento". Nunca mostrar nome, CPF ou queixa.
- **Fila com 100+:** o badge cresce em largura (`min-width: 20px; padding: 0 5px`); o destaque mostra o número inteiro.
- **Duas consultas no mesmo minuto:** dois cartões empilhados, um por consulta (chave `consultationId@slotStart`).
- **Consulta cancelada com o cartão aberto:** na próxima leitura da agenda o cartão sai sozinho.
- **Sem token, ou sem rede:** não há estado de carregando nem de erro visível. O lembrete usa a última leitura, e a lateral não mostra falha (alarme que acusa erro de rede vira ruído). Erros vão só para o `console.debug`.
- **Aba suspensa:** o aviso já existente de "aba ficou suspensa" passa a usar o cartão de atenção âmbar, em vez do texto solto no painel.
- **Textos longos ou outra língua:** o produto é só pt-BR; mesmo assim, títulos com até 40 caracteres cabem numa linha a 380 px.

## Movimento

| Elemento | Gatilho | Animação | Duração | Easing |
|---|---|---|---|---|
| Cartão de aviso, painel, toast | aparecer | `opacity 0→1`, `translateY(10px)→0` | 180 ms | `ease-out` |
| Cartão de atenção (âmbar) | depois de assentar | anel âmbar de 5 px pulsando, **3 vezes**, começa aos 300 ms | 900 ms cada | `ease-in-out` |
| Lateral | repouso ↔ uso | opacidade | some 450 ms / volta 120 ms | `ease` |
| Sino em alerta | Completo tocando | pulso da sombra vermelha | 2,2 s, contínuo | `ease-in-out` |
| Faixa | Completo | degradê deslizando | 1,1 s, contínuo | `linear` |
| Moldura | Completo | borda interna pulsando | 1,1 s, contínuo | `ease-in-out` |
| Interruptor | alternar | bolinha desliza 16 px | 180 ms | `--ms-ease` |

Com `prefers-reduced-motion: reduce`, tudo isso para; ficam só as cores. Nada pisca mais de 3 vezes por segundo (WCAG 2.3.1).

## Acessibilidade

- **Ordem de foco:** faixa (Silenciar) → cartões de aviso (ação primária, Ok, X) → lateral (sino, agenda, engrenagem) → painel quando aberto. O host fica no fim do `body`, então o foco só chega aqui depois do app.
- **Papéis:** lateral `role="toolbar" aria-label="Meeds B"`. Cartão de agenda `role="alert"` (é sensível a tempo). Cartão da fila e toast `role="status"`. Painel `role="dialog" aria-labelledby` no título. A sigla "B" é `aria-hidden`.
- **Rótulos:** cada botão da lateral tem `aria-label` com o estado ("Alarme de fila, 2 aguardando", "Agenda: próxima consulta 11h30"). X: "Fechar aviso". Botões de intensidade com `aria-pressed`.
- **Contagem regressiva:** `aria-live="off"`, para não anunciar a cada segundo. O anúncio vem do `role="alert"` na chegada.
- **Teclado:** Esc fecha o painel e o cartão em foco. Enter e Espaço acionam os botões. Nenhuma armadilha de foco: o painel não é modal.
- **Contraste:** título `#095c6b` sobre branco 7,6:1; texto `#5b6573` sobre branco 5,9:1; título âmbar `#92400e` sobre `#fffbeb` 7,3:1.
- **Toque:** alvos de 48×48 na lateral e de 44 px de altura nos botões do aviso no iPad.

## Notas de implementação

- `src/visual.js`: acrescente os ícones `agenda`, `agenda-atencao`, `fila` e `sirene` ao lado de `SINOS`, e troque `cabecalho()` pelo mesmo `.msc-head` (já está igual). Os SVGs estão no protótipo, no objeto `ICO`.
- `src/alarme.js`: substitua `#mb-botao`, `#mb-config` e `#mb-cartao` pela lateral e pelo contêiner `.avisos`; `mostrarCartao(titulo, linhas)` vira `mostrarAviso({ variante, titulo, subtitulo, destaque, frase, pilula, acoes })`. `avisarConsulta()` passa a montar o cartão de agenda com a contagem ao vivo.
- Config nova: `lembreteAgenda` (boolean, padrão `true`), lida em `verificarLembretes()`.
- Testes: `tests/visual.test.js` e `tests/alarme-sinais.test.js` procuram IDs do DOM atual (`mb-cartao`, `mb-botao`) e precisam ser atualizados junto.
- Proponha os ícones `agenda` e `fila` também para o `core/icones.js` do Suite, para os dois irmãos continuarem iguais.
