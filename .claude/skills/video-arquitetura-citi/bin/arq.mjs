#!/usr/bin/env node
// CLI da skill video-arquitetura-citi.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PASTA_VIDEOS, barras, caminhosVideo, gravarJson, log, pastaDoVideo } from '../src/util/base.mjs';
import { imprimirDiagnostico, preparar } from '../src/util/ambiente.mjs';
import { mapear } from '../src/analise/mapear.mjs';
import { validarRoteiro, tabelaDeRevisao } from '../src/roteiro/validar.mjs';
import { narrar } from '../src/voz/narrar.mjs';

// render e montagem dependem do playwright-core: carregados so quando usados, para diagnostico e preparar rodarem antes do npm install
const render = () => import('../src/render/renderizar.mjs');
const montagem = () => import('../src/montagem/montar.mjs');
const captura = () => import('../src/captura/capturar.mjs');

const AJUDA = `video-arquitetura-citi: videos narrados sobre a arquitetura de uma funcionalidade (visual CITi)

Uso: node bin/arq.mjs <comando> [pasta-do-video] [opcoes]

  diagnostico                    confere navegador, ffmpeg, voz, fontes e memoria   [--sem-voz]
  preparar                       instala a voz Piper (ambiente isolado) e o modelo pt-BR   [--sem-voz]
  mapear <pasta-do-codigo>       analisa o codigo e grava mapa.json   [--video=<nome|pasta>]
  validar [video]                valida roteiro.json e avisa sobre tom, ritmo e duracao
  tabela [video]                 tabela cena | fala | duracao para aprovacao
  capturar [video]               abre a aplicacao e tira os prints das cenas "tela"
  narrar [video]                 gera a voz (Piper) e a linha do tempo   [--forcar]
                                 com "voz": false no roteiro, so calcula os tempos de leitura
  previa [video]                 render rapido em baixa resolucao        [--segundos=N]
  amostras [video]               um quadro por cena em saida/verificacao/quadros (inspecao visual)
  renderizar [video]             render final quadro a quadro            [--fps=30]
  montar [video]                 junta audio, gera .srt e capas
  conferir [video]               folha de contatos e checagens de layout
  entregar [video]               copia mp4, srt e capas                  [--destino=<pasta>]
  tudo [video]                   (capturar, se faltar) + narrar + renderizar + montar + conferir

"video" e uma pasta com roteiro.json (padrao: pasta atual ou ${barras(PASTA_VIDEOS)}/<nome>).`;

function lerArgs(lista) {
  const pos = [];
  const opc = {};
  for (const a of lista) {
    if (a.startsWith('--')) { const [k, v] = a.slice(2).split('='); opc[k] = v === undefined ? true : v; } else pos.push(a);
  }
  return { pos, opc };
}

const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function principal() {
  const { pos, opc } = lerArgs(process.argv.slice(2));
  const [cmd, alvo] = pos;
  switch (cmd) {
    case undefined: case 'ajuda': case 'help': console.log(AJUDA); return 0;
    case 'diagnostico': return imprimirDiagnostico({ semVoz: !!opc['sem-voz'] }) ? 0 : 1;
    case 'preparar': await preparar({ semVoz: !!opc['sem-voz'] }); return 0;
    case 'mapear': {
      if (!alvo) throw new Error('Informe a pasta do codigo: mapear <pasta>');
      const mapa = mapear(alvo);
      const video = opc.video ? (fs.existsSync(String(opc.video)) || String(opc.video).includes(path.sep) || String(opc.video).includes('/') ? path.resolve(String(opc.video)) : path.join(PASTA_VIDEOS, String(opc.video))) : path.join(PASTA_VIDEOS, slug(mapa.nome));
      const c = caminhosVideo(video);
      gravarJson(c.mapa, mapa);
      const r = mapa.resumo;
      log.ok(`mapa gravado em ${c.mapa}`);
      console.log(`  ${r.arquivosDeCodigo} arquivos de codigo, ${r.linhas} linhas, linguagens: ${Object.entries(r.linguagens).map(([k, v]) => `${k} ${v}`).join(', ') || 'nenhuma'}`);
      console.log(`  camadas: ${r.camadas.map((x) => `${x.camada} (${x.arquivos})`).join(', ')}`);
      if (mapa.raizes.length) console.log(`  raizes do grafo: ${mapa.raizes.slice(0, 5).join(', ')}`);
      if (mapa.hubs.length) console.log(`  mais usados: ${mapa.hubs.slice(0, 4).map((h) => `${path.posix.basename(h.arquivo)} (${h.usadoPor})`).join(', ')}`);
      for (const a of mapa.alertas) log.aviso(`${a.tipo}${a.arquivo ? ` em ${a.arquivo}` : ''}: ${a.detalhe}`);
      console.log(`\nPasta do video: ${video}`);
      return 0;
    }
    case 'validar': {
      const dir = pastaDoVideo(alvo);
      const { erros, avisos, info } = validarRoteiro(dir);
      erros.forEach((e) => log.erro(e));
      avisos.forEach((a) => log.aviso(a));
      if (!erros.length) log.ok(`roteiro valido${info.total ? `: ${info.total.toFixed(0)}s${info.estimado ? ' (estimado)' : ''}, ${info.cenas.length} cenas` : ''}`);
      return erros.length ? 1 : 0;
    }
    case 'capturar': { const { capturar } = await captura(); await capturar(pastaDoVideo(alvo)); return 0; }
    case 'tabela': console.log(tabelaDeRevisao(pastaDoVideo(alvo))); return 0;
    case 'narrar': {
      const dir = pastaDoVideo(alvo);
      const v = validarRoteiro(dir);
      if (v.erros.length) { v.erros.forEach((e) => log.erro(e)); return 1; }
      const t = await narrar(dir, { forcar: !!opc.forcar });
      const falados = t.cenas.flatMap((c) => c.frases).reduce((s, f) => s + f.duracao, 0);
      log.ok(t.semVoz ? `sem voz: ${falados.toFixed(1)}s de legendas na tela` : `narracao pronta: ${falados.toFixed(1)}s de fala`);
      console.log(tabelaDeRevisao(dir));
      return 0;
    }
    case 'previa': {
      const dir = pastaDoVideo(alvo);
      const c = caminhosVideo(dir);
      const { renderizar } = await render();
      await renderizar(dir, { fps: 10, escala: 0.5, saida: path.join(c.saida, 'previa.mp4'), limite: opc.segundos ? Number(opc.segundos) : undefined });
      return 0;
    }
    case 'amostras': { const { amostrarCenas } = await render(); const a = await amostrarCenas(pastaDoVideo(alvo), { escala: Number(opc.escala) || 1, instante: opc.t ? Number(opc.t) : undefined }); a.forEach((x) => log.ok(x)); return 0; }
    case 'renderizar': { const { renderizar } = await render(); await renderizar(pastaDoVideo(alvo), { fps: Number(opc.fps) || 30 }); return 0; }
    case 'montar': { const { montar } = await montagem(); await montar(pastaDoVideo(alvo)); return 0; }
    case 'conferir': { const { conferir } = await montagem(); const r = await conferir(pastaDoVideo(alvo)); return r.problemas.length ? 2 : 0; }
    case 'tudo': {
      const dir = pastaDoVideo(alvo);
      const [{ renderizar }, { montar, conferir }, { capturar, telasDoRoteiro }] = await Promise.all([render(), montagem(), captura()]);
      const c = caminhosVideo(dir);
      if (telasDoRoteiro(JSON.parse(fs.readFileSync(c.roteiro, 'utf8'))).length && !fs.existsSync(c.telas)) await capturar(dir);
      await narrar(dir, { forcar: !!opc.forcar });
      await renderizar(dir, { fps: Number(opc.fps) || 30 });
      await montar(dir);
      await conferir(dir);
      return 0;
    }
    case 'entregar': {
      const dir = pastaDoVideo(alvo);
      const c = caminhosVideo(dir);
      const { nomeDeSaida } = await montagem();
      const nome = nomeDeSaida(dir);
      const destino = path.resolve(String(opc.destino || path.join(os.homedir(), 'Videos')));
      fs.mkdirSync(destino, { recursive: true });
      for (const ext of ['.mp4', '.srt', '-capa.png', '-capa.jpg']) {
        const origem = path.join(c.saida, `${nome}${ext}`);
        if (fs.existsSync(origem)) { fs.copyFileSync(origem, path.join(destino, `${nome}${ext}`)); log.ok(`${nome}${ext} -> ${destino}`); }
      }
      return 0;
    }
    default: log.erro(`comando desconhecido: ${cmd}`); console.log('\n' + AJUDA); return 1;
  }
}

principal().then((c) => process.exit(c ?? 0)).catch((e) => { log.erro(e.message); if (process.env.CITI_ARQ_DEBUG) console.error(e.stack); process.exit(1); });
