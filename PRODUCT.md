# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Médicos de teleconsulta do Meeds Doctor (`doctor.calltechsaude.com.br`), que atende pacientes do privado. Atendem em plantão, metade no computador (notebook ou desktop, alternando entre Meeds Doctor, Memed, prontuário e outras janelas) e metade no iPad pelo Safari (toque, uma coisa por vez). O trabalho deles é atender quem chega na fila do Pronto Atendimento e cumprir as consultas agendadas no horário.

## Product Purpose

O Meeds B é um userscript (Tampermonkey e app Userscripts no Safari) que leva os avisos do Meeds Doctor até onde o médico está. O app só avisa dentro da própria aba, com um toast que ninguém vê quando o médico está em outra janela. O Meeds B avisa quando chega paciente na fila e, desde a 1.7, 5 minutos antes (2 minutos na 1.7.0) de cada consulta agendada. Sucesso é o paciente não esperar porque o médico não soube.

## Positioning

Ele vive dentro da tela do próprio Meeds Doctor e lê o que o app já sabe (a fila e a agenda do médico logado), sem servidor próprio e sem cadastro. Escala o aviso por canal (na aba, aba de fundo, fora do navegador, ninguém reagiu), não por volume.

## Operating Context

- Injetado por cima de um app web de terceiros (SPA React com classes utilitárias); a UI do script vive em Shadow DOM e não pode atrapalhar a tela nem o atendimento por vídeo.
- Escada de atenção: som + aviso na tela; contador no título e no favicone; notificação do sistema clicável; reengate em 1 min se ninguém reagiu.
- Três intensidades escolhidas pelo médico: Completo, Discreto, Silencioso.
- Quando não há nada acontecendo (fila vazia, sem consulta próxima), o assistente fica reduzido ao mínimo e só aparece de verdade quando há aviso (decisão do usuário, 09/12/2026). No layout do Suite isso é a lateral recolhida e translúcida.

## Capabilities and Constraints

- Fila: sabe quantos aguardam e há quanto tempo (`waitingSince`); detecta "Atender" e quando outro médico já puxou o paciente.
- Agenda: sabe horário, fim do horário e especialidade de cada consulta agendada da semana; lembra 5 min antes, ou "já começou" se a aba acordou atrasada.
- Só funciona com a aba do Meeds Doctor aberta e logada. Aba suspensa pelo navegador não avisa.
- Atualiza-se sozinho pelo GitHub (`sodelfino/meeds-b`), com aviso de versão nova.
- Código ES5 sem dependências, concatenado num arquivo só.

## Brand Commitments

- Nome: **Meeds B**. O assistente é **irmão do Assistente Meeds (meeds-suite)**: copia o mesmo layout e a mesma linguagem (lateral branca com sigla azul-petróleo, cartões de aviso, faixa vermelha do alarme, painel de ajustes), porque são os mesmos médicos e eles já estão acostumados (decisão do usuário, 09/12/2026, que substituiu a de visual próprio). Fonte do visual: `sodelfino/meeds-suite`, `core/dock.js`, `core/icones.js`, `core/cabecalho.js`, `modules/alarme-fila`.
- Voz: português do Brasil, direta e amigável, sem alarmismo ("Falta pouquinho! A consulta de Clínico Geral das 11h30 já vai começar. Bom atendimento!").

## Evidence on Hand

- Gravações Jam do usuário são a fonte de verdade do comportamento do site.
- Formato real das respostas de `/api/doctor/queues/mine` e `/api/doctor/schedule/appointments` (ver `src/fila.js`, `src/agenda.js`).
- Não há depoimentos, métricas de uso nem número de médicos registrados: não inventar.

## Product Principles

1. Chegar no canal onde o médico está vale mais que tocar mais alto.
2. Nunca mostrar nome, CPF ou queixa do paciente; o aviso fala em quantidade, tempo, horário e especialidade.
3. Não mexer na tela do médico sem um clique dele (nada de auto-clique).
4. Alarme demais vira alarme desligado: cada aviso diz por que está tocando e some quando o motivo some.
5. Falhar fechado na leitura e aberto no aviso: na dúvida sobre o dado, não inventa; na dúvida se deve lembrar, lembra.

## Accessibility & Inclusion

- WCAG 2.3.1: nada pisca mais de 3 vezes por segundo; animações somem com `prefers-reduced-motion`.
- Precisa funcionar com toque (iPad) e com teclado/mouse (computador).
