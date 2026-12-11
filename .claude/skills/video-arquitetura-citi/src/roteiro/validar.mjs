// Validacao do roteiro: erros que impedem o render e avisos de qualidade (registro, ritmo, duracao).
import fs from 'node:fs';
import { caminhosVideo, lerJson } from '../util/base.mjs';
import { TIPOS } from './dados-cena.mjs';
import { dividirFrases } from './frases.mjs';
import { construirPlano } from '../render/plano.mjs';

const INFORMAL = /\b(pra|pro|tá|tô|né|cê|vc|tb|blz|a gente|beleza|tipo assim|massa|show de bola)\b/i;
const palavras = (t) => (String(t).match(/\S+/g) || []).length;

export function validarRoteiro(dir) {
  const c = caminhosVideo(dir);
  const erros = [];
  const avisos = [];
  let roteiro;
  try { roteiro = lerJson(c.roteiro); } catch (e) { return { erros: [e.message], avisos, info: {} }; }

  if (!roteiro.titulo && !roteiro.funcionalidade) erros.push('roteiro.json precisa de "titulo" ou "funcionalidade".');
  if (!Array.isArray(roteiro.cenas) || !roteiro.cenas.length) erros.push('roteiro.json precisa de "cenas" (lista nao vazia).');
  if (erros.length) return { erros, avisos, info: {} };

  const ids = new Set();
  roteiro.cenas.forEach((cena, i) => {
    const onde = `cena ${i + 1} (${cena.id || cena.tipo || '?'})`;
    if (!TIPOS.includes(cena.tipo)) erros.push(`${onde}: tipo "${cena.tipo}" invalido. Use: ${TIPOS.join(', ')}.`);
    if (cena.id) { if (ids.has(cena.id)) erros.push(`${onde}: id repetido.`); ids.add(cena.id); }
    if (!cena.fala && cena.tipo !== 'abertura') avisos.push(`${onde}: sem "fala" (a cena ficara muda por ${5}s).`);
    const textos = [cena.fala, cena.titulo, cena.subtitulo, cena.escolha, cena.motivo, cena.legenda, cena.chamada].filter(Boolean);
    for (const t of textos) {
      if (INFORMAL.test(t)) avisos.push(`${onde}: registro informal em "${(t.match(INFORMAL) || [])[0]}". Prefira tom tecnico e direto.`);
      if (/[—–]/.test(t)) avisos.push(`${onde}: travessao em "${t.slice(0, 40)}...". Troque por virgula, ponto ou dois-pontos.`);
      if (/·/.test(t)) avisos.push(`${onde}: ponto medio "·". Use hifen curto ou "|".`);
    }
    for (const f of dividirFrases(cena.fala)) {
      const n = palavras(f);
      if (n > 28) avisos.push(`${onde}: frase de ${n} palavras ("${f.slice(0, 50)}..."). Quebre em frases de ate ~22.`);
    }
    const total = palavras(cena.fala);
    if (total > 85) avisos.push(`${onde}: fala de ${total} palavras (~${Math.round(total / 2.6)}s). Divida em duas cenas.`);
  });
  if (roteiro.voz === false && roteiro.legendas === false) avisos.push('"voz": false com "legendas": false deixa o video sem nenhuma explicacao falada ou escrita. Mantenha as legendas.');
  if (roteiro.cenas[0]?.tipo !== 'abertura') avisos.push('A primeira cena deveria ser "abertura".');
  if (roteiro.cenas.at(-1)?.tipo !== 'encerramento') avisos.push('A ultima cena deveria ser "encerramento".');

  let info = {};
  if (!erros.length) {
    const plano = construirPlano(dir);
    plano.avisos.forEach((a) => avisos.push(a));
    const longas = plano.cenas.filter((x) => x.dur > 38);
    longas.forEach((x) => avisos.push(`cena ${x.indice + 1} (${x.id}): ${x.dur.toFixed(0)}s. Cenas acima de ~35s cansam; divida.`));
    if (plano.total > 240) avisos.push(`Duracao ${plano.total.toFixed(0)}s passa do teto de 240s. Corte cenas.`);
    else if (plano.total < 75 && !roteiro.cenas.some((x) => x.tipo === 'tela')) avisos.push(`Duracao ${plano.total.toFixed(0)}s e curta para arquitetura. Alvo: 120 a 180s.`);
    info = { total: plano.total, estimado: plano.estimado, cenas: plano.cenas.map((x) => ({ id: x.id, tipo: x.tipo, dur: x.dur })) };
  }
  return { erros, avisos, info };
}

// Tabela para aprovacao no chat: cena | tipo | duracao | fala.
export function tabelaDeRevisao(dir) {
  const c = caminhosVideo(dir);
  const roteiro = lerJson(c.roteiro);
  const plano = construirPlano(dir);
  const linhas = plano.cenas.map((x, i) => {
    const cena = roteiro.cenas[i];
    const fala = (cena.fala || '(sem fala)').replace(/\s+/g, ' ');
    return `| ${i + 1} | ${cena.tipo} | ${x.dur.toFixed(0)}s | ${fala} |`;
  });
  return ['| # | Cena | Duração | Fala |', '|---|---|---|---|', ...linhas, '', `Total: ${plano.total.toFixed(0)}s${plano.estimado ? ' (estimado, falta narrar)' : ''}`].join('\n');
}

export const existeMapa = (dir) => fs.existsSync(caminhosVideo(dir).mapa);
