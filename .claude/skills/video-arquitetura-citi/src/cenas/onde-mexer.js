import { h, realce, prog, aparecer, inicioItem } from '../render/cliente/util.js';

export function criar(d) {
  const el = h('div');
  const titulo = h('h2', 'titulo', realce(d.titulo || 'Onde **mexer** em cada mudança'));
  titulo.dataset.medir = '1';
  const lista = h('div', 'om-lista');
  const linhas = d.itens.map((it) => {
    const l = h('div', 'om-linha');
    l.innerHTML = `<span class="om-tarefa" data-medir="1">${realce(it.tarefa)}</span><span class="om-seta">&rarr;</span><span class="om-arquivo" data-medir="1">${it.arquivo}</span>`;
    lista.append(l);
    return { l, quando: it.quando };
  });
  el.append(titulo, lista);
  return {
    el,
    atualizar(t, info) {
      aparecer(titulo, prog(t, 0.25, 0.7), 28);
      linhas.forEach((x, i) => aparecer(x.l, prog(t, inicioItem(info, i, linhas.length, x.quando, 1.2, 0.72), 0.65), 22));
    },
  };
}
