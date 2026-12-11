// Utilidades comuns: caminhos, JSON, hash, processos e mensagens.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CASA = process.env.CITI_ARQ_CASA || path.join(os.homedir(), '.citi-arq');
export const PASTA_VIDEOS = process.env.CITI_ARQ_VIDEOS || path.join(os.homedir(), 'Documents', 'citi-videos');
export const MODELO_VOZ_PADRAO = 'pt_BR-faber-medium';

export const ehWindows = process.platform === 'win32';

export function lerJson(arquivo, padrao) {
  try {
    return JSON.parse(fs.readFileSync(arquivo, 'utf8').replace(/^﻿/, ''));
  } catch (e) {
    if (padrao !== undefined && e.code === 'ENOENT') return padrao;
    throw new Error(`Nao foi possivel ler ${arquivo}: ${e.message}`);
  }
}

export function gravarJson(arquivo, dados) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, JSON.stringify(dados, null, 2) + '\n', 'utf8');
}

export const hash = (texto, n = 12) => crypto.createHash('sha1').update(String(texto)).digest('hex').slice(0, n);

export const barras = (p) => p.split(path.sep).join('/');

export function pastaDoVideo(arg) {
  const base = arg ? path.resolve(arg) : process.cwd();
  if (!fs.existsSync(path.join(base, 'roteiro.json')) && !fs.existsSync(path.join(base, 'mapa.json'))) {
    const alt = path.join(PASTA_VIDEOS, arg || '');
    if (arg && fs.existsSync(alt)) return alt;
  }
  return base;
}

export const caminhosVideo = (dir) => ({
  dir,
  roteiro: path.join(dir, 'roteiro.json'),
  mapa: path.join(dir, 'mapa.json'),
  saida: path.join(dir, 'saida'),
  audio: path.join(dir, 'saida', 'audio'),
  tempos: path.join(dir, 'saida', 'tempos.json'),
  narracao: path.join(dir, 'saida', 'narracao.wav'),
  plano: path.join(dir, 'saida', 'plano.json'),
  mudo: path.join(dir, 'saida', 'video-mudo.mp4'),
  telas: path.join(dir, 'saida', 'telas', 'telas.json'),
  verificacao: path.join(dir, 'saida', 'verificacao'),
});

export function configUsuario() {
  return lerJson(path.join(CASA, 'config.json'), {});
}

// Executa um programa e devolve { codigo, saida, erro }.
export function executar(cmd, args, opcoes = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, ...opcoes });
  return { codigo: r.status ?? -1, saida: r.stdout || '', erro: (r.stderr || '') + (r.error ? String(r.error) : '') };
}

export function iniciar(cmd, args, opcoes = {}) {
  return spawn(cmd, args, { windowsHide: true, ...opcoes });
}

export function achar(programa) {
  const r = executar(ehWindows ? 'where' : 'which', [programa]);
  return r.codigo === 0 ? r.saida.split(/\r?\n/)[0].trim() : null;
}

export function ffmpeg() {
  const env = process.env.CITI_ARQ_FFMPEG;
  if (env && fs.existsSync(env)) return env;
  return achar('ffmpeg');
}

export const log = {
  info: (m) => console.log(m),
  ok: (m) => console.log(`  [ok] ${m}`),
  aviso: (m) => console.log(`  [aviso] ${m}`),
  erro: (m) => console.error(`  [erro] ${m}`),
};

export function formatarTempo(seg) {
  const m = Math.floor(seg / 60);
  const s = seg - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export function memoriaLivreMB() {
  return Math.round(os.freemem() / 1048576);
}
