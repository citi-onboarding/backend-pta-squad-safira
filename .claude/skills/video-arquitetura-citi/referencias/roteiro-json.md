# Esquema do `roteiro.json`

Arquivo único por vídeo, em `~/Documents/citi-videos/<nome>/roteiro.json`. Caminhos de arquivo são sempre relativos à pasta mapeada (como aparecem em `mapa.json`).

```json
{
  "titulo": "Arquitetura da funcionalidade de pedidos",
  "funcionalidade": "Pedidos",
  "nome": "arquitetura-pedidos",
  "voz": { "ritmo": 1.0 },
  "pronuncia": { "Observable": "obzérvabol" },
  "legendas": true,
  "musica": { "arquivo": "C:/trilhas/suave.mp3", "volume": 0.25 },
  "tema": { "marca": { "site": "citi.org.br" } },
  "cenas": [ ... ]
}
```

| Campo | Uso |
|---|---|
| `titulo` / `funcionalidade` | Um dos dois é obrigatório. `funcionalidade` aparece no topo de todas as cenas |
| `nome` | Nome dos arquivos de saída (vira slug) |
| `voz.ritmo` | 1 padrão; maior fala mais rápido |
| `voz: false` | Grava sem narração: cada frase da `fala` vira legenda pelo tempo de leitura (~14,5 caracteres/s) e o MP4 sai com áudio silencioso, ou só com a `musica`. Não precisa do Piper |
| `pronuncia` | Palavra escrita para como deve soar. Soma-se ao glossário do motor |
| `legendas` | `false` tira a legenda da imagem (o `.srt` sai igual) |
| `musica` | Opcional: arquivo do usuário e volume (0 a 1) |
| `tema` | Mescla com `src/tema/tema.json` (cores, marca, fontes) |
| `app` | Para cenas `tela`: `url` (base, ex.: `http://localhost:5173`), `ocultar` (seletores mascarados em todas as telas), `tema` (`"escuro"` liga o modo escuro do navegador) |

## Campos comuns de cena

| Campo | Uso |
|---|---|
| `tipo` | Obrigatório: um dos onze abaixo |
| `id` | Opcional, único |
| `fala` | Texto narrado. Cada frase (terminada em `.`, `!` ou `?`) vira um trecho de áudio |
| `capitulo` | Texto da etiqueta no canto superior direito. Há um padrão por tipo; `""` esconde |
| `quando` (em itens) | Índice da frase (a partir de 0) em que o item entra. Sem `quando`, os itens se distribuem ao longo da cena |

Destaque em títulos: `**palavra**` vira verde. `\n` quebra linha.

## Tipos de cena

### `abertura`
`selo` (etiqueta arredondada, ex.: "Arquitetura"), `titulo` (use `\n` e `**`), `subtitulo`. Sempre a primeira cena.

### `problema`
`titulo`, `itens`: lista de até 4 (`"texto"` ou `{ "texto", "quando" }`). Para o "porquê": o que a funcionalidade resolve ou a regra que organiza o código.

### `mapa-pastas`
`raiz` (subpasta a mostrar, vazio = tudo), `profundidade` (3 padrão), `maxLinhas` (14), `titulo`, `foco`: caminhos destacados, `notas`: `[{ "caminho", "texto", "quando" }]`. Arquivos sensíveis nunca aparecem. A árvore é cortada para caber.

### `camadas`
`titulo`, `camadas`: até 5 `{ "nome", "descricao", "arquivos": [...], "itens": [...], "quando" }`. `itens` sobrescreve os nomes tirados dos `arquivos` (nome da classe principal de cada um). Sem `camadas`, o motor infere pelas convenções de nome e pasta.

### `dependencias`
`centro`: o arquivo no meio (vazio = o mais usado), `titulo`, `maxPorLado` (5). Mostra quem usa o centro e o que o centro usa, pelas importações reais.

### `fluxo`
`titulo`, `passos`: 2 a 6 `{ "rotulo", "detalhe", "arquivo", "quando" }`, `retorno`: frase curta sobre o caminho de volta. Uma cápsula percorre os passos.

### `codigo`
`arquivo` e uma das opções: `simbolo` (`"Classe.metodo"` ou `"funcao"`, as linhas vêm do mapa) ou `linhas` (`[18, 24]`). Máximo de 20 linhas e ~78 colunas. `destaque`: `[{ "linhas": [19, 19], "nota": "texto curto", "quando": 1 }]` (ou `simbolo`). `legenda`: frase curta ao lado. Valores sensíveis aparecem como `[oculto]`.

### `decisao`
`titulo`, `escolha`, `motivo`, `alternativas`: até 3 textos curtos descartados.

### `onde-mexer`
`titulo`, `itens`: até 6 `{ "tarefa", "arquivo", "quando" }`. `arquivo` pode ser uma pasta.

### `tela`
Mostra a aplicação rodando. `titulo`, `dispositivo` (`desktop` padrão, 1440x900; `celular`, 390x844), `endereco` (texto fixo na barra do navegador; padrão: caminho da página), `ocultar` (seletores mascarados nesta cena), `passos`: até 6 com print.

Cada passo: `acao`, `alvo` (seletor Playwright), `nota` (texto da lista ao lado), `quando`, `espera` (ms após a ação, padrão 700), `print: false` (executa sem mostrar, ex.: senha).

| `acao` | Campos |
|---|---|
| `abrir` | `url` (relativa a `app.url`) |
| `clicar`, `passar` | `alvo` |
| `digitar` | `alvo`, `valor` (`"$VARIAVEL"` lê do ambiente e mascara o campo) |
| `selecionar` | `alvo`, `valor` |
| `tecla` | `valor` (ex.: `Enter`), `alvo` opcional |
| `rolar` | `alvo` (rola até ele) ou `y` (pixels) |
| `esperar` | `texto` que deve aparecer |

Seletores preferidos: `role=button[name="Entrar"]`, `#email`, `[data-testid=novo-pedido]`, `text=Novo pedido`. A sessão continua entre cenas do mesmo dispositivo: faça o login uma vez. Exemplo:

```json
{ "tipo": "tela", "titulo": "Criar um **pedido**", "fala": "Entre no portal. Abra a lista de pedidos. Crie um pedido novo.",
  "passos": [
    { "acao": "abrir", "url": "/login", "nota": "Login", "quando": 0 },
    { "acao": "digitar", "alvo": "#email", "valor": "$DISTRILUX_EMAIL", "print": false },
    { "acao": "digitar", "alvo": "#senha", "valor": "$DISTRILUX_SENHA", "print": false },
    { "acao": "clicar", "alvo": "role=button[name=\"Entrar\"]", "nota": "Lista de pedidos", "quando": 1 },
    { "acao": "clicar", "alvo": "text=Novo pedido", "nota": "Novo pedido", "quando": 2 } ] }
```

### `encerramento`
`titulo`, `chamada` (botão verde, ex.: `citi.org.br`), `resumo`: até 4 palavras-chave. Sempre a última cena.

## Limites que o `validar` cobra

- Frase de até ~28 palavras (ideal 22); fala de até ~85 palavras por cena; cena de até ~35 s.
- Duração total entre 75 s e 240 s (alvo 120 a 180 s).
- Sem registro informal, travessão ou "·".
- Todos os arquivos, símbolos e faixas de linhas precisam existir no `mapa.json`.

Exemplo completo: `exemplos/roteiro-exemplo.json` (sobre `exemplos/mini-funcionalidade`).
