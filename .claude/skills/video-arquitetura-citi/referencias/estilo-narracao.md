# Como escrever a narração

## Tom

Técnico, direto e confiante, como no site do CITi: frases curtas, afirmações claras, foco no resultado para quem vai mexer no código. Sem gíria, sem contração ("pra", "tá"), sem "a gente". Imperativo e terceira pessoa ("Abra a pasta", "O serviço valida os dados"). Sem travessão: use vírgula, ponto ou dois-pontos.

## Estrutura que funciona (2 a 3 minutos)

| Cena | Pergunta que responde | Duração típica |
|---|---|---|
| `abertura` | O que o vídeo vai mostrar? | 10 a 14 s |
| `problema` | Qual regra ou problema organiza o código? | 14 a 18 s |
| `mapa-pastas` | Onde as coisas ficam? | 14 a 18 s |
| `camadas` | Quem chama quem? | 14 a 18 s |
| `dependencias` | O que depende do quê? | 12 a 16 s |
| `fluxo` | O que acontece de ponta a ponta? | 15 a 20 s |
| `codigo` (1 a 3) | Como isso é feito de fato? | 15 a 22 s cada |
| `decisao` | Por que foi feito assim? | 12 a 16 s |
| `onde-mexer` | Por onde começar a mudar? | 16 a 22 s |
| `encerramento` | O que levar daqui? | 10 a 14 s |

Não use todas as cenas por obrigação: três funcionalidades pequenas pedem 6 a 7 cenas. Corte `dependencias` ou `decisao` quando não acrescentarem.

## Regras de escrita

- Primeira frase de cada cena diz o que a imagem mostra; as seguintes percorrem os itens na ordem em que aparecem (use `quando` para casar).
- Uma ideia por cena. Se a fala passar de ~60 palavras, divida em duas cenas.
- Frases de 8 a 20 palavras. Fale de papéis ("o serviço valida"), não de linhas ("na linha 19").
- Nomes de arquivo e classe: diga o nome curto uma vez ("o PedidoService"); não leia caminhos completos.
- Nada que o vídeo não mostre. Se a fala cita o repositório, a cena precisa exibi-lo.
- Números: por extenso quando curtos ("duas telas"), algarismos quando a legenda precisa ("21 arquivos").
- Siglas em maiúsculas (API, DTO, HTTP); as mais comuns já têm pronúncia no glossário. Para outras, use `pronuncia`.

## Pronúncia

A voz é sintética e pode errar nomes próprios e termos em inglês. Depois de `narrar`, leia a tabela e procure palavras estrangeiras ou siglas novas. Reescreva foneticamente em `pronuncia` (por exemplo `"Observable": "obzérvabol"`) e rode `narrar` de novo; só as frases afetadas são regeneradas. A legenda sempre mostra o texto original.

## Exemplos de fala

- Abertura: "Esta é a arquitetura da funcionalidade de pedidos. Em poucos minutos, você vai saber onde cada responsabilidade mora e por onde começar a mexer."
- Camadas: "A chamada sempre desce em um só sentido. A apresentação chama a aplicação. A aplicação chama a camada de dados."
- Fluxo: "Veja o caminho de um novo pedido. O formulário chama o serviço. O serviço pede a validação. Se estiver tudo certo, o repositório envia o pedido para a API."
- Encerramento: "Com papéis claros, cada mudança tem um lugar certo para acontecer."
