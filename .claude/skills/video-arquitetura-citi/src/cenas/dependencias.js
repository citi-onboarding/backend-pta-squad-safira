import { h, svg, realce, prog, aparecer, inicioItem, saida, mistura } from '../render/cliente/util.js';

const LARGURA = 1728;
const ALTURA = 764;
const X_ESQ = 0;
const X_CENTRO = 624;
const X_DIR = 1298;
const LARG_NO = 430;
const LARG_CENTRO = 480;
const ALT_CENTRO = 150;
const ALT_NO = 108;

export function criar(d) {
  const el = h('div');
  const caixa = h('div', 'de-box');
  el.append(caixa);
  const arestas = svg('svg', { class: 'arestas', viewBox: `0 0 ${LARGURA} ${ALTURA}` });
  arestas.setAttribute('width', LARGURA);
  arestas.setAttribute('height', ALTURA);
  arestas.innerHTML = '<defs><marker id="ponta" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1 L9 5 L1 9 z" fill="#00db58"/></marker></defs>';
  caixa.append(arestas);

  const cy = 400;
  const titulo = h('h2', 'titulo', realce(d.titulo || ''));
  titulo.style.cssText = 'position:absolute;left:0;top:0;font-size:54px';
  titulo.dataset.medir = '1';
  if (d.titulo) caixa.append(titulo);

  const rotuloEsq = h('div', 'de-col-titulo', 'Quem usa');
  rotuloEsq.style.cssText = `left:${X_ESQ}px;top:${d.titulo ? 120 : 20}px`;
  const rotuloDir = h('div', 'de-col-titulo', 'O que usa');
  rotuloDir.style.cssText = `left:${X_DIR}px;top:${d.titulo ? 120 : 20}px`;
  caixa.append(rotuloEsq, rotuloDir);

  const centro = h('div', 'de-no de-centro');
  centro.innerHTML = `${d.centro.papel ? `<small>${d.centro.papel}</small>` : ''}<b data-medir="1">${d.centro.nome}</b><span data-medir="1">${d.centro.arquivo}</span>`;
  centro.style.cssText += `left:${X_CENTRO}px;top:${cy - ALT_CENTRO / 2}px`;
  caixa.append(centro);

  const posicionar = (lista, x) => {
    const passo = Math.min(128, 520 / Math.max(lista.length, 1));
    return lista.map((n, i) => {
      const y = cy + (i - (lista.length - 1) / 2) * passo - ALT_NO / 2 + 24;
      const e = h('div', 'de-no');
      e.innerHTML = `${n.papel ? `<small>${n.papel}</small>` : ''}<b data-medir="1">${n.nome}</b><span data-medir="1">${n.arquivo}</span>`;
      e.style.cssText += `left:${x}px;top:${y}px`;
      caixa.append(e);
      return { e, y: y + ALT_NO / 2 };
    });
  };
  const esq = posicionar(d.entradas, X_ESQ);
  const dir = posicionar(d.saidas, X_DIR);
  if (!esq.length) { const v = h('div', 'de-col-titulo', 'Nenhum dependente na pasta'); v.style.cssText = `left:${X_ESQ}px;top:${cy}px;font-size:20px`; caixa.append(v); }
  if (!dir.length) { const v = h('div', 'de-col-titulo', 'Sem dependências internas'); v.style.cssText = `left:${X_DIR}px;top:${cy}px;font-size:20px`; caixa.append(v); }

  const curva = (x1, y1, x2, y2) => {
    const m = (x1 + x2) / 2;
    return `M${x1} ${y1} C${m} ${y1}, ${m} ${y2}, ${x2} ${y2}`;
  };
  const cyCentro = cy;
  const caminhos = [
    ...esq.map((n) => ({ no: n.e, d: curva(X_ESQ + LARG_NO, n.y, X_CENTRO - 4, cyCentro), lado: 'esq' })),
    ...dir.map((n) => ({ no: n.e, d: curva(X_CENTRO + LARG_CENTRO, cyCentro, X_DIR - 4, n.y), lado: 'dir' })),
  ].map((c, i) => {
    const p = svg('path', { d: c.d, fill: 'none', stroke: '#00db58', 'stroke-width': 3, 'stroke-linecap': 'round', 'marker-end': 'url(#ponta)', pathLength: 1, 'stroke-dasharray': 1, 'stroke-dashoffset': 1 });
    arestas.append(p);
    return { ...c, p, i };
  });

  return {
    el,
    atualizar(t, info) {
      aparecer(titulo, prog(t, 0.25, 0.7), 28);
      aparecer(rotuloEsq, prog(t, 0.8, 0.6), 10);
      aparecer(rotuloDir, prog(t, 0.8, 0.6), 10);
      const pc = prog(t, 0.6, 0.8);
      aparecer(centro, pc, 20);
      centro.style.boxShadow = `0 0 ${Math.round(mistura(30, 80, (Math.sin(t * 1.6) + 1) / 2))}px rgba(0,219,88,.22)`;
      const total = caminhos.length;
      caminhos.forEach((c, i) => {
        const ti = inicioItem(info, i, total, undefined, 1.5, 0.7);
        const pn = prog(t, ti - 0.3, 0.5);
        const base = c.lado === 'esq' ? '' : '';
        aparecer(c.no, pn, 18);
        c.p.setAttribute('stroke-dashoffset', String(1 - saida(prog(t, ti + 0.1, 0.8))));
        c.p.setAttribute('opacity', '0.85');
        c.no.style.borderColor = prog(t, ti + 0.7, 0.4) > 0 ? 'rgba(0,219,88,.55)' : '';
        void base;
      });
    },
  };
}
