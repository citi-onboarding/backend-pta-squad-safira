# Solução de problemas

Formato: sintoma | causa | solução. Acrescente linhas ao resolver algo novo.

| Sintoma | Causa | Solução |
|---|---|---|
| `Voz nao instalada` | Ambiente do Piper ou modelo ausente | `node bin/arq.mjs preparar` (precisa do `uv`: `winget install astral-sh.uv`) |
| `ffmpeg nao encontrado` | ffmpeg fora do PATH | `winget install Gyan.FFmpeg` ou `CITI_ARQ_FFMPEG=<caminho do ffmpeg.exe>` |
| `Nenhum navegador Chromium encontrado` | Chrome/Edge/Brave ausentes | Instale um deles ou defina `CITI_ARQ_NAVEGADOR=<caminho do exe>` |
| `Erro na pagina: ...` ao renderizar | Cena com dado inválido ou arquivo estático ausente | Leia a mensagem; rode `validar` e `amostras` para achar a cena |
| `mapa.json ausente` | `mapear` não foi rodado | `mapear <pasta> --video=<nome>` |
| Aviso "arquivo ... nao existe no mapa" | Caminho no roteiro difere do mapa | Use o caminho relativo à pasta mapeada (veja `mapa.json`); se o nome for único, basta o final dele |
| Aviso "pasta grande" | Mais de 6000 arquivos | Aponte a subpasta da funcionalidade |
| Aviso "linha de N colunas" em `codigo` | Trecho com linhas largas | Escolha outro trecho ou outro método (`simbolo`) |
| Texto cortado na conferência | Frase ou título maior que a caixa | Encurte o texto; para árvore longa, reduza `profundidade` ou aponte uma subpasta em `raiz` |
| Render falha por memória | Menos de ~700 MB livres | Feche navegador com muitas abas, editor e Docker Desktop; rode de novo |
| Duração do MP4 difere do plano | `narrar` não foi rodado depois de editar falas | `narrar` e depois `renderizar` e `montar` |
| Palavra pronunciada errada | Termo estrangeiro ou sigla | `pronuncia` no roteiro, depois `narrar` |
| Fonte do vídeo não é a do site | Neue Haas Grotesk é comercial e não acompanha a skill | Instale a fonte licenciada no sistema: o tema a usa primeiro; senão, Inter |
