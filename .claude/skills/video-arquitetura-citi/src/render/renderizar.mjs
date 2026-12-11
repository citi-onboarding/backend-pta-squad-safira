// Captura o video quadro a quadro: o relogio da pagina e avancado por nos, entao o resultado
// nao depende da velocidade da maquina. Cada quadro segue por pipe para o ffmpeg.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { caminhosVideo, ffmpeg, iniciar, log, memoriaLivreMB } from '../util/base.mjs';
import { acharNavegador } from '../util/navegador.mjs';
import { servir } from './servidor.mjs';
import { construirPlano } from './plano.mjs';

export async function abrirSessao(plano, { escala = 1 } = {}) {
  const caminho = acharNavegador();
  if (!caminho) throw new Error('Nenhum navegador Chromium encontrado (Chrome, Edge ou Brave). Defina CITI_ARQ_NAVEGADOR.');
  const servidor = await servir({ tema: plano.tema, pastaSaida: plano.pastaSaida });
  const navegador = await chromium.launch({
    executablePath: caminho,
    headless: true,
    args: ['--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text', '--no-first-run'],
  });
  const contexto = await navegador.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: escala });
  const pagina = await contexto.newPage();
  const erros = [];
  pagina.on('pageerror', (e) => erros.push(String(e)));
  pagina.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
  await pagina.goto(servidor.url, { waitUntil: 'load' });
  await pagina.evaluate((p) => window.__iniciar(p), plano);
  if (erros.length) throw new Error(`Erro na pagina: ${erros[0]}`);
  return {
    pagina,
    erros,
    async fechar() { await navegador.close().catch(() => {}); await servidor.fechar(); },
  };
}

// Procura texto estourando a caixa ou fora da area segura, no fim de cada cena.
export async function verificarLayout(sessao, plano) {
  const achados = [];
  for (let i = 0; i < plano.cenas.length; i++) {
    const c = plano.cenas[i];
    const instantes = [Math.max(0.5, c.dur - 0.8)];
    for (const tl of instantes) {
      const problemas = await sessao.pagina.evaluate(([idx, t]) => window.__medir(idx, t), [i, tl]);
      for (const p of problemas) achados.push(`cena ${i + 1} (${c.id}): ${p}`);
    }
  }
  return achados;
}

export async function renderizar(dir, { fps = 30, escala = 1, saida, limite, qualidade } = {}) {
  const c = caminhosVideo(dir);
  const plano = construirPlano(dir);
  const ff = ffmpeg();
  if (!ff) throw new Error('ffmpeg nao encontrado. Instale (winget install Gyan.FFmpeg) ou defina CITI_ARQ_FFMPEG.');
  if (memoriaLivreMB() < 700) log.aviso(`Pouca memoria livre (${memoriaLivreMB()} MB). Feche programas pesados se o render falhar.`);

  const destino = saida || c.mudo;
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const total = Math.min(plano.total, limite || Infinity);
  const quadros = Math.ceil(total * fps);
  const sessao = await abrirSessao(plano, { escala });
  const largura = Math.round(1920 * escala);
  const altura = Math.round(1080 * escala);

  const enc = iniciar(ff, [
    '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-vf', 'scale=out_range=tv:flags=bicubic,format=yuv420p', '-c:v', 'libx264', '-preset', escala < 1 ? 'ultrafast' : 'veryfast', '-crf', escala < 1 ? '26' : '17', '-pix_fmt', 'yuv420p',
    '-threads', '2', '-movflags', '+faststart', '-r', String(fps), destino,
  ], { stdio: ['pipe', 'ignore', 'pipe'] });
  let erroFf = '';
  enc.stderr.on('data', (d) => { erroFf += d.toString(); });
  const terminou = new Promise((resolve) => enc.on('close', resolve));
  enc.stdin.on('error', () => {});

  const inicio = Date.now();
  let ultimoPct = -1;
  try {
    for (let k = 0; k < quadros; k++) {
      await sessao.pagina.evaluate((t) => window.__quadro(t), k / fps);
      const buf = await sessao.pagina.screenshot({ type: 'jpeg', quality: qualidade || (escala < 1 ? 80 : 94) });
      if (!enc.stdin.write(buf)) await new Promise((r) => enc.stdin.once('drain', r));
      const pct = Math.floor((k / quadros) * 20) * 5;
      if (pct !== ultimoPct) {
        ultimoPct = pct;
        const gasto = (Date.now() - inicio) / 1000;
        const resta = k ? (gasto / k) * (quadros - k) : 0;
        process.stdout.write(`\r  render ${String(pct).padStart(3)}%  quadro ${k}/${quadros}  restam ~${Math.round(resta)}s   `);
      }
    }
    process.stdout.write('\n');
    if (sessao.erros.length) log.aviso(`A pagina registrou erros: ${sessao.erros.slice(0, 2).join(' | ')}`);
  } finally {
    enc.stdin.end();
    await terminou;
    await sessao.fechar();
  }
  if (!fs.existsSync(destino) || fs.statSync(destino).size < 1000) throw new Error(`ffmpeg nao gerou o video. ${erroFf.slice(-400)}`);
  log.ok(`${path.basename(destino)} (${largura}x${altura}, ${fps} fps, ${total.toFixed(1)}s) em ${Math.round((Date.now() - inicio) / 1000)}s`);
  return { destino, plano };
}

export async function renderizarCapa(dir) {
  const c = caminhosVideo(dir);
  const plano = construirPlano(dir);
  const sessao = await abrirSessao({ ...plano, legendas: false });
  try {
    await sessao.pagina.evaluate((p) => window.__capa(p), plano);
    fs.mkdirSync(c.saida, { recursive: true });
    const png = path.join(c.saida, 'capa.png');
    await sessao.pagina.screenshot({ type: 'png', path: png });
    return png;
  } finally {
    await sessao.fechar();
  }
}

// Um quadro por cena (perto do fim, quando tudo ja apareceu) para inspecao visual rapida.
export async function amostrarCenas(dir, { escala = 1, instante } = {}) {
  const c = caminhosVideo(dir);
  const plano = construirPlano(dir);
  const pasta = path.join(c.verificacao, 'quadros');
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta, { recursive: true });
  const sessao = await abrirSessao(plano, { escala });
  const arquivos = [];
  try {
    for (const cena of plano.cenas) {
      const t = cena.inicio + (instante ?? Math.max(1, cena.dur - 1.3));
      await sessao.pagina.evaluate((x) => window.__quadro(x), t);
      const arq = path.join(pasta, `${String(cena.indice + 1).padStart(2, '0')}-${cena.tipo}.png`);
      await sessao.pagina.screenshot({ type: 'png', path: arq });
      arquivos.push(arq);
    }
  } finally {
    await sessao.fechar();
  }
  return arquivos;
}
