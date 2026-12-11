import { h, realce, prog, aparecer, inicioItem } from '../render/cliente/util.js';

export function criar(d) {
  const el = h('div');
  const titulo = h('h2', 'titulo', realce(d.titulo || 'Uma **decisão** de projeto'));
  titulo.dataset.medir = '1';
  const grade = h('div', 'dc-grade');
  const escolha = h('div', 'dc-escolha cartao');
  escolha.innerHTML = `<span class="selo">Escolha</span><h3 data-medir="1">${realce(d.escolha)}</h3>${d.motivo ? `<p data-medir="1">${realce(d.motivo)}</p>` : ''}`;
  const alts = h('div', 'dc-alts');
  const cartoes = (d.alternativas || []).map((a) => {
    const c = h('div', 'dc-alt cartao');
    c.innerHTML = `<small>Descartada</small><span data-medir="1">${realce(a)}</span>`;
    alts.append(c);
    return c;
  });
  grade.append(escolha, alts);
  el.append(titulo, grade);
  return {
    el,
    atualizar(t, info) {
      aparecer(titulo, prog(t, 0.25, 0.7), 28);
      aparecer(escolha, prog(t, 0.9, 0.8), 34);
      cartoes.forEach((c, i) => aparecer(c, prog(t, inicioItem(info, i, cartoes.length, undefined, 2.6, 0.78), 0.7), 26));
    },
  };
}
