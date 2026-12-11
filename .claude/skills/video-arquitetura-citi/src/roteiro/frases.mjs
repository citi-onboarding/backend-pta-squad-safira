// Divisao da fala em frases e preparo do texto que sera pronunciado.
import path from 'node:path';
import fs from 'node:fs';
import { RAIZ } from '../util/base.mjs';

const ABREVIACOES = /\b(?:Sr|Sra|Dr|Dra|Prof|Profa|etc|ex|obs|fig|cap|vs|min|máx)\.$/i;

export function dividirFrases(texto) {
  const bruto = String(texto || '').replace(/\s+/g, ' ').trim();
  if (!bruto) return [];
  const partes = bruto.split(/(?<=[.!?…])\s+(?=[A-ZÀ-Ý0-9"“(])/);
  const frases = [];
  for (const p of partes) {
    const anterior = frases[frases.length - 1];
    if (anterior && ABREVIACOES.test(anterior)) frases[frases.length - 1] = `${anterior} ${p}`;
    else frases.push(p);
  }
  return frases;
}

let glossarioBase = null;
function carregarGlossarioBase() {
  if (!glossarioBase) glossarioBase = JSON.parse(fs.readFileSync(path.join(RAIZ, 'src', 'voz', 'glossario.json'), 'utf8'));
  return glossarioBase;
}

const escaparRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Texto falado: aplica o glossario (do motor e do roteiro) e troca simbolos por palavras.
export function textoFalado(frase, pronuncia = {}) {
  const dic = { ...carregarGlossarioBase(), ...pronuncia };
  let t = frase.replace(/\*\*/g, '').replace(/`/g, '');
  const chaves = Object.keys(dic).sort((a, b) => b.length - a.length);
  for (const k of chaves) {
    t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaparRe(k)}(?![\\p{L}\\p{N}])`, 'gu'), dic[k]);
  }
  return t
    .replace(/\s*[|]\s*/g, ', ')
    .replace(/\s*\/\s*/g, ' barra ')
    .replace(/\s*->\s*/g, ' para ')
    .replace(/\s*[→]\s*/g, ' para ')
    .replace(/\s+/g, ' ')
    .trim();
}
