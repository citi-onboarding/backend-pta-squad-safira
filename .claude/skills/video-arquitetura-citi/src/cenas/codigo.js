import { h, realce, prog, aparecer, inicioItem, ultimoQue, mistura, saida } from '../render/cliente/util.js';
import { realcar } from '../render/cliente/sintaxe.js';

const ROTULO_LANG = { ts: 'TypeScript', js: 'JavaScript', py: 'Python', java: 'Java', kt: 'Kotlin', cs: 'C#', go: 'Go' };

export function criar(d) {
  const el = h('div', 'co-grade');
  const janela = h('div', 'co-janela cartao');
  const barra = h('div', 'co-barra');
  barra.innerHTML = `<span class="co-arquivo">${d.arquivo}</span><span class="co-lang">${ROTULO_LANG[d.lang] || d.lang || ''}</span>`;
  const corpo = h('div', 'co-corpo');
  const n = d.linhasTexto.length;
  const maior = Math.max(...d.linhasTexto.map((l) => l.length), 1);
  const porLinhas = n <= 10 ? 32 : n <= 14 ? 28 : n <= 17 ? 25 : n <= 18 ? 23 : 21;
  const porLargura = Math.floor(1090 / (maior * 0.6));
  const fonte = Math.max(19, Math.min(porLinhas, porLargura));
  corpo.style.fontSize = `${fonte}px`;
  corpo.style.lineHeight = `${Math.round(fonte * (n >= 19 ? 1.5 : 1.58))}px`;

  const html = realcar(d.lang || 'ts', d.linhasTexto.join('\n'));
  const linhas = d.linhasTexto.map((_, i) => {
    const l = h('div', 'co-linha');
    l.innerHTML = `<span class="co-n">${d.inicio + i}</span><span class="co-t" data-medir="1">${html[i] || ' '}</span>`;
    corpo.append(l);
    return l;
  });
  janela.append(barra, corpo);

  const lateral = h('div', 'co-lateral');
  const legenda = d.legenda ? h('div', 'co-legenda', realce(d.legenda)) : null;
  if (legenda) { legenda.dataset.medir = '1'; lateral.append(legenda); }
  const cartaoNota = h('div', 'co-nota cartao');
  const textoNota = h('span');
  textoNota.dataset.medir = '1';
  cartaoNota.append(textoNota);
  lateral.append(cartaoNota);
  el.append(janela, lateral);

  const dest = d.destaque.map((x) => ({ ...x, de: x.linhas[0], ate: x.linhas[1] }));
  const dentro = (no, i) => no >= dest[i].de && no <= dest[i].ate;
  const estado = (no, atual) => {
    if (atual < 0) return { op: 1, faixa: 0 };
    if (dentro(no, atual)) return { op: 1, faixa: 1 };
    for (let i = 0; i < atual; i++) if (dentro(no, i)) return { op: 0.92, faixa: 0 };
    return { op: 0.3, faixa: 0 };
  };

  let notaAtual = -2;
  return {
    el,
    atualizar(t, info) {
      aparecer(janela, prog(t, 0.2, 0.7), 28);
      if (legenda) aparecer(legenda, prog(t, 0.6, 0.7), 18);
      const inicios = dest.map((x, i) => inicioItem(info, i, dest.length, x.quando, 1.6, 0.7));
      const atual = ultimoQue(inicios, t);
      linhas.forEach((l, i) => {
        aparecer(l, prog(t, 0.55 + i * 0.045, 0.4), 6);
        l.style.transform = '';
        const no = d.inicio + i;
        const a = estado(no, atual - 1);
        const b = estado(no, atual);
        const p = atual >= 0 ? saida(prog(t, inicios[atual], 0.55)) : 1;
        const op = mistura(a.op, b.op, p);
        const faixa = mistura(a.faixa, b.faixa, p);
        l.style.opacity = Math.min(op, saida(prog(t, 0.55 + i * 0.045, 0.4)));
        l.style.background = faixa ? `rgba(0,219,88,${0.13 * faixa})` : '';
        l.style.boxShadow = faixa ? `inset 5px 0 0 rgba(0,219,88,${faixa})` : '';
      });
      const nota = atual >= 0 ? dest[atual].nota : null;
      if (atual !== notaAtual) { notaAtual = atual; textoNota.innerHTML = nota ? realce(nota) : ''; }
      const temNota = !!nota;
      cartaoNota.style.display = temNota ? 'block' : 'none';
      if (temNota) aparecer(cartaoNota, prog(t, inicios[atual] + 0.1, 0.6), 20);
    },
  };
}
