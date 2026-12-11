import { h, realce, prog, aparecer, inicioItem } from '../render/cliente/util.js';

export function criar(d) {
  const el = h('div', 'pr-grade');
  const esq = h('div');
  const titulo = h('h2', 'titulo', realce(d.titulo));
  titulo.dataset.medir = '1';
  esq.append(titulo);
  const lista = h('div', 'pr-lista');
  const itens = (d.itens || []).map((it, i) => {
    const linha = h('div', 'pr-item cartao');
    const num = h('div', 'pr-num', String(i + 1));
    const txt = h('div', 'pr-txt', realce(it.texto));
    txt.dataset.medir = '1';
    linha.append(num, txt);
    lista.append(linha);
    return { linha, quando: it.quando };
  });
  el.append(esq, lista);
  return {
    el,
    atualizar(t, info) {
      aparecer(titulo, prog(t, 0.3, 0.8), 36);
      itens.forEach((it, i) => aparecer(it.linha, prog(t, inicioItem(info, i, itens.length, it.quando, 1.0, 0.7), 0.7), 30));
    },
  };
}
