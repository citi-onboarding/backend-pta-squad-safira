// diagnostico e preparo do ambiente (navegador, ffmpeg, voz Piper, fontes, memoria).
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { CASA, MODELO_VOZ_PADRAO, RAIZ, achar, executar, ffmpeg, log, memoriaLivreMB } from './base.mjs';
import { acharNavegador } from './navegador.mjs';
import { modeloDaVoz, pythonDaVoz } from '../voz/narrar.mjs';

const URL_VOZ = (nome) => {
  const [lingua, quem, qualidade] = nome.split('-');
  const pasta = `${lingua.split('_')[0]}/${lingua}/${quem}/${qualidade}`;
  return `https://huggingface.co/rhasspy/piper-voices/resolve/main/${pasta}/${nome}`;
};

export function diagnostico() {
  const itens = [];
  const add = (nome, ok, detalhe, correcao, voz = false) => itens.push({ nome, ok, detalhe, correcao, voz });
  const major = Number(process.versions.node.split('.')[0]);
  add('Node.js', major >= 20, `v${process.versions.node}`, 'Instale o Node.js 20 ou superior.');
  add('playwright-core', fs.existsSync(path.join(RAIZ, 'node_modules', 'playwright-core')), 'dependencia npm', `Rode: npm install (em ${RAIZ})`);
  const nav = acharNavegador();
  add('Navegador', !!nav, nav || 'nao encontrado', 'Instale o Chrome ou o Edge, ou defina CITI_ARQ_NAVEGADOR.');
  const ff = ffmpeg();
  add('ffmpeg', !!ff, ff || 'nao encontrado', 'Rode: winget install Gyan.FFmpeg ou sudo apt install ffmpeg (ou defina CITI_ARQ_FFMPEG).');
  add('Piper (ambiente Python)', fs.existsSync(pythonDaVoz()), pythonDaVoz(), 'Rode: node bin/arq.mjs preparar', true);
  add(`Voz ${MODELO_VOZ_PADRAO}`, fs.existsSync(modeloDaVoz()), modeloDaVoz(), 'Rode: node bin/arq.mjs preparar', true);
  const fontes = ['Inter.ttf', 'JetBrainsMono.ttf'].every((f) => fs.existsSync(path.join(RAIZ, 'ativos', 'fontes', f)));
  add('Fontes (Inter, JetBrains Mono)', fontes, 'ativos/fontes', 'Restaure a pasta ativos/fontes.');
  add('Logotipo CITi', fs.existsSync(path.join(RAIZ, 'ativos', 'marca', 'citi-icon.svg')), 'ativos/marca/citi-icon.svg', 'Restaure ativos/marca/citi-icon.svg.');
  const livre = memoriaLivreMB();
  add('Memoria livre', livre >= 900, `${livre} MB`, 'Feche navegador com muitas abas, editores e Docker Desktop antes de renderizar.');
  return itens;
}

// semVoz: Piper e modelo de voz deixam de ser obrigatorios.
export function imprimirDiagnostico({ semVoz = false } = {}) {
  const itens = diagnostico().filter((i) => !(semVoz && i.voz));
  for (const i of itens) {
    console.log(`  ${i.ok ? '[ok]  ' : '[FALHA]'} ${i.nome}: ${i.detalhe}`);
    if (!i.ok) console.log(`           correcao: ${i.correcao}`);
  }
  const falhas = itens.filter((i) => !i.ok && i.nome !== 'Memoria livre');
  console.log(falhas.length ? `\n${falhas.length} item(ns) para corrigir.` : '\nAmbiente pronto.');
  return falhas.length === 0;
}

async function baixar(url, destino) {
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`Falha ao baixar ${url}: HTTP ${r.status}`);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const tmp = `${destino}.parcial`;
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(tmp));
  fs.renameSync(tmp, destino);
}

// semVoz: instala so o necessario para render e montagem, sem Piper nem modelo de voz.
export async function preparar({ semVoz = false } = {}) {
  fs.mkdirSync(CASA, { recursive: true });
  if (!fs.existsSync(path.join(RAIZ, 'node_modules', 'playwright-core'))) {
    log.info('Instalando dependencias npm...');
    const r = executar(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'], { cwd: RAIZ, shell: process.platform === 'win32' });
    if (r.codigo !== 0) throw new Error(`npm install falhou: ${r.erro.slice(-300)}`);
  }
  if (!semVoz && !fs.existsSync(pythonDaVoz())) {
    const uv = achar('uv');
    if (!uv) throw new Error('uv nao encontrado. Instale: winget install astral-sh.uv');
    log.info('Criando ambiente Python isolado para a voz (Piper)...');
    let r = executar(uv, ['venv', '--python', '3.12', path.join(CASA, 'venv-voz')]);
    if (r.codigo !== 0) throw new Error(`uv venv falhou: ${r.erro.slice(-300)}`);
    r = executar(uv, ['pip', 'install', '--python', pythonDaVoz(), 'piper-tts']);
    if (r.codigo !== 0) throw new Error(`instalacao do piper-tts falhou: ${r.erro.slice(-300)}`);
  }
  if (!semVoz && !fs.existsSync(modeloDaVoz())) {
    log.info(`Baixando a voz ${MODELO_VOZ_PADRAO} (CC0, ~60 MB)...`);
    const base = URL_VOZ(MODELO_VOZ_PADRAO);
    await baixar(`${base}.onnx`, modeloDaVoz());
    await baixar(`${base}.onnx.json`, `${modeloDaVoz()}.json`);
  }
  if (!ffmpeg()) log.aviso('ffmpeg ausente. Instale: winget install Gyan.FFmpeg ou sudo apt install ffmpeg');
  log.ok('Preparo concluido.');
}
