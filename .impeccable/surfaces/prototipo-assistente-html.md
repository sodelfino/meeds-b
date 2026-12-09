---
version: 1
slug: "prototipo-assistente-html"
primary_target: "prototipo/assistente.html"
related_targets: []
---

# Assistente Meeds B — protótipo do aviso

Escopo: o assistente que o userscript injeta no Meeds Doctor (lateral, aviso de consulta agendada, alarme de fila, ajustes). Modo: Operate. Build code-led, sem geração de imagem.
Público e tarefa: médico de teleconsulta, metade computador com várias janelas, metade iPad. Precisa saber em 1 segundo o que aconteceu (consulta em 2 min, paciente chegou, paciente esperando) e agir com um toque.
Restrições: irmão do Assistente Meeds (mesmo layout); fica recolhido e translúcido até ter aviso; nunca nome/CPF; WCAG 2.3.1; Shadow DOM, ES5, sem dependências.
Mundo herdado: meeds-suite (core/dock.js tokens --ms-*, core/icones.js, core/cabecalho.js, modules/alarme-fila). Extensão de um mundo estabelecido: sem novo DESIGN.md de identidade.

## Direction contract

THESIS: O Meeds B é a mesma lateral e os mesmos avisos que o médico já conhece no Assistente Meeds, agora também para a agenda. Recusa inventar uma linguagem nova que o médico teria de reaprender.
OWN-WORLD: Tokens do meeds-suite: tinta azul-petróleo #0b7285 (escura #095c6b, fundo #e6f4f5), texto #1f2a37/#5b6573, linhas #e3e7ec, âmbar de atenção #fffbeb/#fde68a/#92400e, vermelho do alarme #dc2626→#f97316, raios 6/10/12/20 px, pilha de sistema, ícones SVG em duas cores na grade de 24.
STORY: O médico vê o cartão de aviso no canto (ou a faixa vermelha, no Completo), entende se é agenda ou fila pelo ícone e pelo título, e age: abrir a agenda, ir para a fila, silenciar ou ok.
FIRST VIEWPORT: Tela do Meeds Doctor ao fundo. No canto inferior direito, a lateral branca recolhida (sigla "B", sino, agenda, engrenagem), translúcida em repouso. No aviso de agenda, um cartão de aviso de 380 px à esquerda da lateral: ícone de calendário + "Consulta em 2 minutos", "11h30 · Clínico Geral" com contagem regressiva, frase amigável, botões "Abrir agenda" e "Ok".
FORM: Mundo fixado pelo usuário, sem sorteio. seed: none (pinned) — "copia o mesmo layout do meeds suite... é melhor ser um irmão mesmo... como serão os mesmos medicos eles já se acostumam."
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
