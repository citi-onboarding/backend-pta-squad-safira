// Carrega o tema CITi, aplica ajustes do roteiro e gera as variaveis CSS.
import path from 'node:path';
import { RAIZ, lerJson } from '../util/base.mjs';

const mesclar = (a, b) => {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return b === undefined ? a : b;
  const saida = { ...a };
  for (const [k, v] of Object.entries(b)) saida[k] = k in a && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? mesclar(a[k], v) : v;
  return saida;
};

export function carregarTema(ajustes) {
  const base = lerJson(path.join(RAIZ, 'src', 'tema', 'tema.json'));
  return mesclar(base, ajustes || {});
}

const pilha = (lista) => lista.map((f) => (/\s/.test(f) && !/^(system-ui|ui-monospace)$/.test(f) ? `"${f}"` : f)).join(', ');

export function variaveisCss(tema) {
  const c = tema.cores;
  return `:root{
  --fundo:${c.fundo};--superficie:${c.superficie};--superficie2:${c.superficie2};
  --destaque:${c.destaque};--destaque-suave:${c.destaqueSuave};
  --texto:${c.texto};--texto-suave:${c.textoSuave};--texto-fraco:${c.textoFraco};
  --linha:${c.linha};--linha-forte:${c.linhaForte};--aviso:${c.aviso};
  --fonte:${pilha(tema.fontes.texto)};--fonte-codigo:${pilha(tema.fontes.codigo)};
}
@font-face{font-family:"Inter";src:url("/ativos/fontes/Inter.ttf") format("truetype");font-weight:100 900;}
@font-face{font-family:"JetBrains Mono";src:url("/ativos/fontes/JetBrainsMono.ttf") format("truetype");font-weight:100 800;}`;
}
