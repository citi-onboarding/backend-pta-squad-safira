import { h, realce, prog, aparecer, inicioItem, suave, saida, mistura } from '../render/cliente/util.js';

const LARGURA = 1728;
const ESPACO = 54;
const ALTURA_CARTAO = 290;

export function criar(d) {
  const el = h('div');
  const titulo = h('h2', 'titulo fl-titulo', realce(d.titulo || 'O caminho de uma **requisição**'));
  titulo.dataset.medir = '1';
  const pista = h('div', 'fl-pista');
  const n = d.passos.length;
  const larg = (LARGURA - (n - 1) * ESPACO) / n;
    const linha = h('div', 'fl-linha');
    const viva = h('div', 'fl-linha-viva');
    const capsula = h('div', 'fl-capsula');
    pista.append(linha, viva);

  const cartoes = d.passos.map((p, i) => {
    const c = h('div', 'fl-passo');
    c.style.left = `${i * (larg + ESPACO)}px`;
    c.style.width = `${larg}px`;
    c.innerHTML = `<div class="fl-num">${i + 1}</div><div class="fl-rotulo" data-medir="1">${p.rotulo}</div>${p.detalhe ? `<div class="fl-detalhe" data-medir="1">${p.detalhe}</div>` : ''}${p.arquivo ? `<div class="fl-arquivo" data-medir="1">${p.arquivo}</div>` : ''}`;
    const haste = h('div', 'fl-haste');
    haste.style.left = `${i * (larg + ESPACO) + larg / 2}px`;
    pista.append(haste, c);
    return { c, haste, num: c.querySelector('.fl-num'), x: i * (larg + ESPACO) + larg / 2, quando: p.quando };
  });
  pista.append(capsula);
  let retorno = null;
  if (d.retorno) {
    retorno = h('div', 'fl-retorno', `<i></i><span data-medir="1">${realce(d.retorno)}</span><i></i>`);
    pista.append(retorno);
  }
  el.append(titulo, pista);

  return {
    el,
    atualizar(t, info) {
      aparecer(titulo, prog(t, 0.25, 0.7), 28);
      const chegada = cartoes.map((c, i) => inicioItem(info, i, n, c.quando, 1.6, 0.74));
      cartoes.forEach((c, i) => {
        aparecer(c.c, prog(t, chegada[i] - 0.9, 0.6), 26);
        const acesa = t >= chegada[i];
        c.c.style.borderColor = acesa ? 'rgba(0,219,88,.7)' : '';
        c.haste.style.background = acesa ? 'var(--destaque)' : '';
        c.haste.style.boxShadow = acesa ? '0 0 12px var(--destaque)' : '';
        c.c.style.background = acesa ? 'linear-gradient(170deg,rgba(0,219,88,.12),rgba(13,13,13,.92))' : '';
        c.num.style.background = acesa ? 'var(--destaque)' : 'transparent';
        c.num.style.color = acesa ? '#000' : 'var(--texto)';
        c.num.style.borderColor = acesa ? 'var(--destaque)' : '';
      });
      linha.style.left = `${cartoes[0].x}px`;
      linha.style.width = `${cartoes[n - 1].x - cartoes[0].x}px`;
      let x = cartoes[0].x;
      for (let i = 0; i < n - 1; i++) {
        const p = suave(prog(t, chegada[i + 1] - 0.85, 0.75));
        if (p > 0) x = mistura(cartoes[i].x, cartoes[i + 1].x, p);
      }
      viva.style.left = `${cartoes[0].x}px`;
      viva.style.width = `${Math.max(0, x - cartoes[0].x)}px`;
      capsula.style.left = `${x - 13}px`;
      capsula.style.opacity = saida(prog(t, chegada[0] - 0.9, 0.5));
      if (retorno) aparecer(retorno, prog(t, chegada[n - 1] + 1.0, 0.8), 12);
    },
  };
}
