# video-arquitetura-citi

Skill do Claude Code que transforma a pasta de código de uma funcionalidade em um vídeo narrado (2 a 3 min) sobre sua arquitetura e organização, no visual do CITi. Entrega MP4, legendas SRT e capa.

- **Imagens:** cenas geradas do próprio código (mapa de pastas, camadas, grafo de dependências, fluxo, trechos com realce, decisões, onde mexer) e telas reais da aplicação (cena `tela`: o comando `capturar` executa os passos do roteiro num Chrome sem janela, em desktop ou celular, e o vídeo mostra cada tela com cursor e cliques).
- **Voz:** Piper TTS em CPU, modelo `pt_BR-faber-medium` (CC0). Tudo local, sem API externa. Opcional: com `"voz": false` no roteiro o vídeo sai sem narração, só com legendas.
- **Render:** quadro a quadro e determinístico (Chrome ou Edge sem janela + ffmpeg).
- **Segurança:** só lê o código; segredos, e-mails e CPF são redigidos; `.env`, chaves e credenciais nunca são lidos.

## Instalação

```
node bin/arq.mjs diagnostico
node bin/arq.mjs preparar
```

Requisitos: Node 20+, Chrome/Edge/Brave, ffmpeg (`winget install Gyan.FFmpeg` ou `sudo apt install ffmpeg`) e uv (`winget install astral-sh.uv`). Para vídeos sem voz, `diagnostico --sem-voz` e `preparar --sem-voz` dispensam Piper e uv.

## Uso rápido

```
node bin/arq.mjs mapear <pasta-do-codigo> --video=meu-video
# escrever ~/Documents/citi-videos/meu-video/roteiro.json (ver referencias/roteiro-json.md)
node bin/arq.mjs capturar meu-video   # so se o roteiro tiver cenas "tela"
node bin/arq.mjs validar meu-video
node bin/arq.mjs narrar meu-video
node bin/arq.mjs tudo meu-video
node bin/arq.mjs entregar meu-video
```

O fluxo completo, as perguntas ao usuário e as regras estão em [`SKILL.md`](SKILL.md). Testes: `npm test`.

## Licenças de terceiros

- Piper (GPL-3.0-or-later), usado como ferramenta externa em ambiente isolado; voz `pt_BR-faber-medium` sob CC0.
- Inter e JetBrains Mono (SIL OFL 1.1), em `ativos/fontes/`.
- Playwright Core (Apache-2.0) e ffmpeg, usados como dependências.
- Logotipo e cores: identidade do CITi (https://citi.org.br), usados com a autorização de quem solicitou a skill, que é do CITi.
