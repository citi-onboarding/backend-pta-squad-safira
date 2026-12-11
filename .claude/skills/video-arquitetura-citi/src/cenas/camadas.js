import { h, realce, prog, aparecer, inicioItem, ultimoQue, mistura, saida } from '../render/cliente/util.js';

const SETA = '<svg viewBox="0 0 34 34"><path d="M17 5v22M8 19l9 9 9-9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function criar(d) {
  const el = h('div');
  const topo = h('div', 'ca-topo');
  const titulo = h('h2', 'titulo', realce(d.titulo || 'Como o código se divide em **camadas**'));
  titulo.dataset.medir = '1';
  topo.append(titulo);
  const pilha = h('div', 'ca-pilha');
  const n = d.camadas.length;
  const altura = Math.min(128, Math.floor((610 - (n - 1) * 36) / n));
  const faixas = [];
  const setas = [];
  d.camadas.forEach((c, i) => {
    const f = h('div', 'ca-faixa');
    f.style.height = `${altura}px`;
    const nome = h('div', 'ca-nome');
    nome.innerHTML = `<b data-medir="1">${c.nome}</b>${c.descricao ? `<span data-medir="1">${c.descricao}</span>` : ''}`;
    const itens = h('div', 'ca-itens');
    for (const it of c.itens) itens.append(h('span', 'ca-chip', it));
    f.append(nome, itens);
    pilha.append(f);
    faixas.push({ f, quando: c.quando });
    if (i < n - 1) {
      const s = h('div', 'ca-seta', SETA);
      pilha.append(s);
      setas.push(s);
    }
  });
  el.append(topo, pilha);

  return {
    el,
    atualizar(t, info) {
      aparecer(titulo, prog(t, 0.25, 0.7), 28);
      const inicios = faixas.map((x, i) => inicioItem(info, i, n, x.quando, 1.1, 0.68));
      const atual = ultimoQue(inicios, t);
      faixas.forEach((x, i) => {
        aparecer(x.f, prog(t, inicios[i] - 0.25, 0.6), 26);
        const acesa = i === atual ? saida(prog(t, inicios[i], 0.5)) : 0;
        const passada = i < atual ? 1 : 0;
        x.f.style.borderColor = acesa ? `rgba(0,219,88,${mistura(0.12, 0.9, acesa)})` : passada ? 'rgba(0,219,88,.22)' : '';
        x.f.style.background = acesa ? `rgba(0,219,88,${mistura(0, 0.12, acesa)})` : '';
        x.f.style.boxShadow = acesa ? `0 0 ${Math.round(50 * acesa)}px rgba(0,219,88,${0.2 * acesa})` : '';
      });
      setas.forEach((s, i) => {
        const p = prog(t, inicios[i + 1] - 0.3, 0.5);
        s.style.opacity = saida(prog(t, inicios[i] + 0.2, 0.5)) * 0.9;
        s.style.color = p > 0.3 ? 'var(--destaque)' : 'var(--texto-fraco)';
      });
    },
  };
}
