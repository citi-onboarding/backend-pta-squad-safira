import { h, realce, prog, aparecer, inicioItem, saida, mistura } from '../render/cliente/util.js';

const ICONE_PASTA = '<svg class="mp-icone" viewBox="0 0 24 24"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 8.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
const ICONE_ARQUIVO = '<svg class="mp-icone" viewBox="0 0 24 24"><path d="M6.5 3.5h7l4 4v13h-11z M13.5 3.5v4h4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';

export function criar(d) {
  const el = h('div', 'mp-grade');
  const arvore = h('div', 'mp-arvore cartao');
  const raiz = h('div', 'mp-raiz', `${d.raiz}/`);
  arvore.append(raiz);
  const linhas = d.linhas.map((l) => {
    const e = h('div', `mp-linha ${l.tipo}${l.foco ? ' foco-previsto' : ''}`);
    e.style.paddingLeft = `${l.nivel * 34}px`;
    const icone = l.tipo === 'dir' ? ICONE_PASTA : l.tipo === 'file' ? ICONE_ARQUIVO : '<span class="mp-icone"></span>';
    e.innerHTML = `${icone}<span class="mp-nome" data-medir="1">${l.nome}${l.tipo === 'dir' ? '/' : ''}</span>`;
    if (l.resumo) e.insertAdjacentHTML('beforeend', `<span class="mp-resumo">${l.resumo}</span>`);
    if (l.papel && l.tipo === 'file') e.insertAdjacentHTML('beforeend', `<span class="mp-papel">${l.papel}</span>`);
    arvore.append(e);
    return { e, l };
  });

  const lateral = h('div', 'mp-lateral');
  const titulo = d.titulo ? h('h2', 'titulo', realce(d.titulo)) : null;
  if (titulo) { titulo.dataset.medir = '1'; titulo.style.fontSize = '54px'; lateral.append(titulo); }
  const notas = (d.notas || []).map((n) => {
    const c = h('div', 'mp-nota cartao');
    c.innerHTML = `<b>${n.caminho}</b><span data-medir="1">${realce(n.texto)}</span>`;
    lateral.append(c);
    return { c, n };
  });
  el.append(arvore, lateral);

  const alvoDaNota = (n) => linhas.findIndex(({ l }) => l.caminho === n.caminho || l.caminho.endsWith('/' + n.caminho));

  return {
    el,
    atualizar(t, info) {
      aparecer(arvore, prog(t, 0.2, 0.6), 24);
      if (titulo) aparecer(titulo, prog(t, 0.5, 0.8), 30);
      const inicioNotas = notas.map((x, i) => inicioItem(info, i, notas.length, x.n.quando, 1.8, 0.65));
      let focoAgora = -1;
      inicioNotas.forEach((ti, i) => { if (t >= ti) focoAgora = alvoDaNota(notas[i].n); });
      linhas.forEach(({ e, l }, i) => {
        const ini = 0.7 + i * 0.07;
        aparecer(e, prog(t, ini, 0.45), 10);
        const prev = l.foco && !notas.length ? prog(t, info.dur * 0.45, 0.6) : 0;
        const viva = i === focoAgora ? saida(prog(t, inicioNotas[notas.findIndex((x) => alvoDaNota(x.n) === i)] ?? 0, 0.45)) : 0;
        const p = Math.max(prev, viva);
        e.classList.toggle('foco', p > 0.5);
        e.style.background = p > 0 ? `rgba(0,219,88,${mistura(0, 0.14, p)})` : '';
      });
      notas.forEach((x, i) => aparecer(x.c, prog(t, inicioNotas[i], 0.7), 24));
    },
  };
}
