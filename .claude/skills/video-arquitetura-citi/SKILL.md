---
name: video-arquitetura-citi
description: Produz vídeos narrados em pt-BR que explicam a arquitetura e a organização do código de uma funcionalidade (mapa de pastas, camadas, dependências, fluxo de uma requisição, trechos de código, decisões de projeto e onde mexer) e que mostram a própria aplicação funcionando (telas reais da plataforma web ou mobile, com cursor e cliques), no visual do CITi (preto, verde #00db58, logotipo oficial). Lê a pasta do código, gera diagramas e trechos animados, captura as telas da aplicação rodando, narra com voz local gratuita (Piper), ou grava sem voz com as falas como legenda, e entrega MP4, legendas SRT e capa. Sem painel e sem API externa. Use sempre que o usuário pedir vídeo, demonstração, tour da plataforma, explicação em vídeo, walkthrough, onboarding técnico ou apresentação sobre uma aplicação feita pelo squad, sobre a arquitetura, a estrutura de pastas ou a organização do código de uma funcionalidade, módulo, feature ou serviço, mesmo sem citar a skill.
---

# Vídeo de arquitetura de código (CITi)

Transforma uma pasta de código em um vídeo de 2 a 3 minutos (teto 4) com narração, legendas e identidade visual do CITi. Tudo roda na máquina, em CPU, sem enviar código nem texto para serviços externos.

`<skill>` = a pasta deste arquivo (`.claude/skills/video-arquitetura-citi` na raiz do repositório). Todos os comandos: `node <skill>/bin/arq.mjs <comando> [pasta-do-video]`.

## Princípios

- **O código é a fonte.** Trechos, nomes de classe, caminhos e o grafo de dependências vêm do `mapa.json` e dos arquivos reais. Nunca digite código à mão no roteiro: referencie por `arquivo` + `linhas` ou `simbolo`.
- **Telas reais da aplicação.** A cena `tela` abre a aplicação num Chrome sem janela (desktop ou celular), executa os passos do roteiro e mostra um print de cada passo com cursor animado, clique destacado e notas. Use contra o ambiente local ou de homologação: cliques e formulários em produção criam dados reais. Senhas e logins entram só como `"$VARIAVEL"` de ambiente, nunca escritos no roteiro; campos de senha e valores vindos de variável saem mascarados no print.
- **Somente leitura.** Nunca altere, crie ou apague nada na pasta analisada. A saída fica em `~/Documents/citi-videos/<nome>/`.
- **Nada de segredo na tela.** O mapeamento redige chaves, tokens, senhas, e-mails e CPF; arquivos `.env`, chaves e credenciais nunca são lidos. Se o `mapear` avisar, conte ao usuário no resumo.
- **Com ou sem voz.** Por padrão o vídeo é narrado. Com `"voz": false` no roteiro não há narração: cada frase da `fala` aparece como legenda pelo tempo de leitura, e o MP4 sai com faixa de áudio silenciosa (ou só a música, se houver). Piper não é necessário nesse modo.
- **Voz local e sintética.** Piper em CPU (voz `pt_BR-faber-medium`, CC0). Nunca imite a voz de uma pessoa; use só a voz padrão. Sem ElevenLabs, Edge TTS ou similares. Não use a GPU.
- **Tom técnico e direto**, pt-BR, imperativo e terceira pessoa, frases curtas. Sem gíria nem "pra/tá". Sem travessão: use vírgula, ponto ou dois-pontos. Em títulos use `|`; no lugar de "·" use hífen curto.
- **Não faça commit** e não rode suítes de teste do projeto analisado.

## Primeira vez na máquina

```
node <skill>/bin/arq.mjs diagnostico   # confere tudo
node <skill>/bin/arq.mjs preparar      # instala Piper (ambiente isolado via uv) e baixa a voz (~60 MB)
```
Para gravar sem voz, use `diagnostico --sem-voz` e `preparar --sem-voz`: Piper, uv e o modelo de voz deixam de ser exigidos.

Requisitos: Node 20+, Chrome/Edge/Brave, ffmpeg (`winget install Gyan.FFmpeg` ou `sudo apt install ffmpeg`), uv (só com voz). Ambiente e voz ficam em `~/.citi-arq/`. O render pede ~700 MB livres: se faltar memória, peça para fechar navegador com muitas abas, editores e Docker Desktop.

## Perguntas antes de produzir

Use `AskUserQuestion` (2 a 4 opções, recomendada primeiro, cada pergunta compreensível sozinha, agrupe até 4). Só pergunte o que o pedido não disse e o que você não consegue descobrir lendo o código.

1. **Escopo:** qual pasta/funcionalidade? O vídeo é de arquitetura, de demonstração da plataforma ou misto? Para demonstração: qual endereço (local ou homologação), web ou celular, qual fluxo mostrar e qual usuário de teste usar (peça para a pessoa exportar as credenciais como variáveis de ambiente). Se o repositório tiver várias candidatas (o `mapear` mostra as raízes do grafo), ofereça as 2 a 3 mais prováveis.
2. **Público e profundidade:** quem vai assistir (pessoas novas no projeto, revisão técnica, cliente) e até onde descer (visão geral ou até trechos de código).
3. **Voz:** com narração (Piper, recomendado) ou sem voz (só legendas, para assistir sem som ou quando o Piper não pode ser instalado)? Sem voz, grave `"voz": false` no roteiro.
4. **Sensível:** há pastas, arquivos ou trechos que não devem aparecer? Se o `mapear` redigiu algo, diga o quê.
5. **Aprovação da narração**, sempre, antes de renderizar (passo 7).

Entre uma etapa longa e outra, diga em uma ou duas frases o que foi feito e o que vem a seguir.

## Passo a passo

1. **Preparar:** `diagnostico`. Corrija os `[FALHA]` seguindo a correção impressa.
2. **Mapear:** `mapear <pasta-do-codigo> --video=<nome>` grava `~/Documents/citi-videos/<nome>/mapa.json` e imprime camadas, raízes do grafo, arquivos mais usados e alertas. Se a pasta for grande demais (aviso "pasta grande"), peça uma subpasta.
3. **Entender:** abra com `Read` só o que o mapa indica como central (arquivos mais usados, raízes do grafo, o serviço/controlador principal). O objetivo é saber: qual problema a funcionalidade resolve, como as camadas se chamam, qual é o caminho de uma operação típica e 1 ou 2 decisões de projeto que valem ser contadas.
4. **Roteiro:** escreva `<video>/roteiro.json` (esquema e exemplos em `referencias/roteiro-json.md`; tom em `referencias/estilo-narracao.md`). Ordem recomendada: `abertura`, `problema`, `mapa-pastas`, `camadas`, `dependencias`, `fluxo`, 1 a 3 `codigo`, 0 a 2 `decisao`, `onde-mexer`, `encerramento`. Uma ideia por cena; use `quando` para sincronizar cada item com a frase que o cita.
   Para mostrar a aplicação, use cenas `tela` com `app.url` na raiz do roteiro. Antes de escrever os passos, leia as rotas e os componentes da tela para escolher seletores estáveis (`role=button[name="Entrar"]`, `#id`, `[data-testid=...]`, `text=...`). Uma demonstração pura pode ter só `abertura`, 2 a 5 `tela` e `encerramento`.
5. **Capturar (só com cenas `tela`):** suba a aplicação (ou use a homologação) e rode `capturar <video>`. Se um passo falhar, a mensagem diz qual seletor não apareceu e em que URL. Abra 2 ou 3 prints em `saida/telas/` para conferir que a tela certa foi capturada e que nada sensível aparece. Rodar de novo refaz todas as capturas.
6. **Validar:** `validar <video>` (erros impedem o render; avisos de tom, frases longas, cenas longas e duração devem ser corrigidos).
7. **Narrar e aprovar:** sem voz, `narrar` não sintetiza nada: só calcula o tempo de leitura de cada frase e imprime a mesma tabela, que segue para aprovação igual. Com voz, `narrar <video>` gera a voz (cache por frase, segundos) e imprime a tabela cena | fala | duração. Mostre a tabela ao usuário, aponte incoerências (fala cita algo que a cena não mostra) e peça aprovação com `AskUserQuestion` (aprovar, ajustar texto, ajustar estrutura). Ajuste o `roteiro.json` e rode `narrar` de novo: só as frases alteradas são regeneradas.
8. **Conferir o visual:** `amostras <video>` salva um quadro por cena em `saida/verificacao/quadros/`. Abra 3 ou 4 (código, fluxo, mapa de pastas, dependências) e corrija texto cortado, árvore longa demais ou trecho com linhas largas. `previa <video> --segundos=30` faz um render rápido em baixa resolução.
9. **Renderizar:** `renderizar <video>` (quadro a quadro, ~5 a 8 min para 2,5 min de vídeo; rode em segundo plano), depois `montar <video>` (áudio, SRT, capas) e `conferir <video>`. Abra só `saida/verificacao/folha.png` (12 quadros) e leia os avisos impressos. `tudo <video>` encadeia capturar (se ainda não houver prints), narrar, renderizar, montar e conferir.
10. **Entregar:** `entregar <video>` copia `.mp4`, `.srt` e capas para `~/Videos` (ou `--destino=`). No resumo informe: caminho e duração; uma linha por cena; o que foi redigido na tela; se houver voz, que ela é sintética (Piper, voz `pt_BR-faber-medium`, conjunto de dados CC0) e sugira o crédito "Narração sintetizada por IA (Piper TTS)"; sem voz, diga que o vídeo é só legendado; como pedir ajustes.

## Ajustes rápidos

| Pedido | O que fazer |
|---|---|
| Trocar uma frase | Editar `fala` no roteiro e rodar `narrar`, depois `renderizar` e `montar` |
| Mostrar a aplicação | Cena `tela` com `passos`; `"dispositivo": "celular"` para a versão mobile. Depois `capturar` |
| Tela mudou ou passo novo | Ajustar `passos` e rodar `capturar` de novo |
| Esconder dado na tela | `ocultar` (seletores) na cena ou em `app.ocultar` |
| Gravar sem voz | `"voz": false` no roteiro, depois `narrar`, `renderizar` e `montar`. Mantenha `legendas` ligadas |
| Voz mais lenta ou rápida | `voz.ritmo` no roteiro (1 padrão; 0.9 mais lenta) |
| Pronúncia errada | `pronuncia` no roteiro: `{ "Observable": "obzérvabol" }`. Siglas comuns já estão em `src/voz/glossario.json` |
| Trocar trecho de código | Mudar `linhas` ou `simbolo` da cena `codigo` (o texto sempre vem do arquivo) |
| Sem legendas na imagem | `"legendas": false` no roteiro (o `.srt` continua sendo gerado) |
| Música de fundo | `"musica": { "arquivo": "C:/caminho/trilha.mp3", "volume": 0.25 }`. Só arquivo fornecido pelo usuário com direito de uso; nunca baixe música |
| Ajustar cores ou textos da marca | `tema` no roteiro (mescla com `src/tema/tema.json`) |

## Quando algo dá errado

1. Leia a mensagem inteira; não repita o comando às cegas.
2. `diagnostico` aponta o que falta e como corrigir.
3. Veja `referencias/solucao-de-problemas.md`. Se descobrir um problema novo e resolver, acrescente uma linha lá.
4. Se o render falhar por memória, feche programas pesados e rode de novo: o render é determinístico e recomeça do zero sem efeitos colaterais.

## Identidade visual

Tokens do CITi em `src/tema/tema.json` (fundo `#0a0a0a`, destaque verde `#00db58`, texto branco com opacidades, botões e cartões bem arredondados, manchas de gradiente verde) e logotipo em `ativos/marca/citi-icon.svg`. A fonte do site do CITi (Neue Haas Grotesk Display Pro) é comercial e não vem na skill: o vídeo usa Inter (OFL) e passa a usar a Neue Haas automaticamente se ela estiver instalada na máquina. Código usa JetBrains Mono (OFL). Licenças em `ativos/fontes/`.
