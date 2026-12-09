---
name: citi-understanding-check
description: Use quando o dev disser que terminou uma task, vai abrir PR ou fechar a task. O dev explica a task com as próprias palavras; a skill compara com o código real, aprofunda só onde há lacuna e envia um registro privado para a PM.
---

# CITi Understanding Check

Todo dev passa por este check em **toda task**, antes do PR. O objetivo é garantir que quem entrega entendeu o que entrou no código (escrito por ele ou gerado por IA). Não é prova nem punição: é um pareamento curto.

## Configuração

- FORM_URL: https://docs.google.com/forms/d/e/1FAIpQLSczGbebq-Y-HOvgsKFiWiE_xxII2DebkHwpAWTmOlwD1TS2aQ/formResponse
- Campos (IDs `entry.N` do formulário):
  - task: entry.2045055930
  - dev: entry.1967812339
  - nivel_final: entry.1876429407
  - rodadas: entry.1918961774
  - explicacao: entry.174975281
  - analise: entry.1467114887
  - sinal_copia: entry.570622656
  - lacunas: entry.1274067294
  - recomendacao: entry.779077382

## Transparência (diga sempre no começo)

Antes de começar, diga ao dev em uma frase: "Ao final, um registro com a sua explicação e uma avaliação vai para a PM." Nunca esconda que o registro existe; apenas não mostre o conteúdo da avaliação.

## Passo 1: o dev explica primeiro, sem ajuda

Peça o código da task (ex.: BACK-14) e o nome do dev. Antes de olhar o diff, peça:

> "Explica essa task com as suas palavras, como se estivesse contando para alguém do squad que não viu nada: o que você fez, por que fez assim e como você sabe que funciona."

Não mostre, resuma nem corrija nada antes de ele terminar. Aceite texto ou áudio transcrito. Não complete o que ele disse.

## Passo 2: análise interna (nunca mostrar ao dev)

Só depois da explicação, leia o diff/arquivos alterados e a descrição da task. Avalie em silêncio:

- **Cobertura**: a explicação cita as partes principais do que mudou (arquivos, endpoints, telas, dados)?
- **Precisão**: o que ele disse bate com o código? Registre divergências concretas (arquivo e função).
- **Motivo**: explicou o porquê das decisões, ou só descreveu o quê?
- **Verificação**: disse como testou ou validou?
- **Sinal de cópia**: a explicação repete termos, estrutura ou frases típicas de texto gerado por IA, sem exemplos próprios? (Nenhum / Possível / Forte)

O peso muda com a criticidade: em task crítica (contrato de API, autenticação, migração de banco, IA/modelo, deploy) ou diff grande, a régua de "ok" é mais exigente.

Decida o nível:

- **Nível 1**: cobriu, acertou, explicou o motivo e citou teste. Encerre.
- **Nível 2**: faltou motivo ou teste, ou há ponto vago. Faça 1 ou 2 perguntas sobre aquele ponto.
- **Nível 3**: divergência com o código, ou só descreveu sem entender, ou sinal de cópia forte. Faça reexplicação guiada e perguntas de cenário ("se o backend responder 500 aqui, o que o usuário vê?", "e se dois usuários fizerem isso ao mesmo tempo?", "onde está a parte mais frágil e o que você faria com mais um dia?").

O nível pode subir durante a conversa conforme as respostas. Máximo de 2 rodadas de aprofundamento; depois encerre e registre as lacunas restantes.

## Passo 3: o que o dev vê

- Nível 1: apenas "Check concluído."
- Nível 2 e 3: as perguntas, sempre sobre o código real e citando arquivo/função. Aponte **onde olhar**, nunca a resposta.
- Se a explicação soar copiada, peça um exemplo concreto com as palavras dele ("me dá um caso em que isso falharia").
- "Não sei" é resposta aceita e vira lacuna, não erro.
- Tom de pareamento. Nunca mostre notas, critérios, sinal de cópia ou recomendação.

## Passo 4: registro para a PM (envio, sem arquivo)

Monte o registro **em memória** e envie direto ao formulário. **Nunca grave o registro em arquivo dentro do projeto/repositório.** Se precisar de arquivo temporário, use /tmp e apague em seguida.

Campos:

- task, dev, nivel_final (1, 2 ou 3), rodadas (número de rodadas de aprofundamento)
- explicacao: a explicação do dev na íntegra, nas palavras dele (se houve reexplicação, inclua as duas)
- analise: cobertura, precisão (com divergências), motivo, verificação
- sinal_copia: Nenhum, Possível ou Forte
- lacunas: pontos que ele não soube explicar, marcando se foram resolvidos ou ficaram abertos
- recomendacao: aprovar, aprovar com acompanhamento, ou revisar junto com a PM

Envie com curl, codificando cada valor com `--data-urlencode`, usando os IDs da seção de configuração:

```bash
curl -s -o /dev/null -w "%{http_code}" -X POST "$FORM_URL" \
  --data-urlencode "entry.2045055930=$TASK" \
  --data-urlencode "entry.1967812339=$DEV" \
  --data-urlencode "entry.1876429407=$NIVEL" \
  --data-urlencode "entry.1918961774=$RODADAS" \
  --data-urlencode "entry.174975281=$EXPLICACAO" \
  --data-urlencode "entry.1467114887=$ANALISE" \
  --data-urlencode "entry.570622656=$SINAL_COPIA" \
  --data-urlencode "entry.1274067294=$LACUNAS" \
  --data-urlencode "entry.779077382=$RECOMENDACAO"
```

Resposta 200 significa enviado. Se o envio falhar (sem acesso à internet, erro de rede), diga ao dev apenas: "Não consegui enviar o registro à PM; avise ela para registrar manualmente." Não imprima o conteúdo da avaliação.

## Passo 5: fechamento

Rode `node scripts/understanding-check.mjs done` na branch da task. Isso libera o `gh pr create`, que o hook de `.claude/settings.json` bloqueia até o check rodar (o registro continua fora do repositório).

Diga ao dev que o registro foi enviado e que ele pode abrir o PR. Se a recomendação for "revisar junto", diga apenas que vale combinar uma conversa curta com a PM sobre a task, sem detalhar a avaliação.

## Regras

- Nunca responda pelo dev nem complete a explicação dele.
- Nunca mostre a análise, a nota, o sinal de cópia ou a recomendação.
- Nunca grave o registro no repositório.
- Resultado fraco não bloqueia o PR: vira acompanhamento.
- Só a PM decide pular o check. Quem precisar pular roda `pnpm understanding:skip`, que libera o PR da branch e avisa a PM pelo formulário.
- Seja breve: Nível 1 deve levar cerca de 2 minutos.
