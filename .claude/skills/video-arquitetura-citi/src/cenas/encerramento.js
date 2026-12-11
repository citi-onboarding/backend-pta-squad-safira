import { h, realce, prog, saida, aparecer, mistura } from '../render/cliente/util.js';

export function criar(d, ctx) {
  const el = h('div');
  const centro = h('div', 'en-centro');
  const logo = h('img', 'en-logo');
  logo.src = `/${ctx.marca.logo}`;
  const titulo = h('h2', 'en-titulo', realce(d.titulo));
  titulo.dataset.medir = '1';
  const resumo = h('div', 'en-resumo');
  const etiquetas = (d.resumo || []).map((r) => {
    const p = h('span', 'etiqueta', realce(r));
    p.style.fontSize = '24px';
    p.style.padding = '10px 26px';
    resumo.append(p);
    return p;
  });
  const botao = d.chamada ? h('div', 'en-botao', realce(d.chamada)) : null;
  if (botao) botao.dataset.medir = '1';
  const repete = d.chamada && d.chamada.toLowerCase().includes(String(ctx.marca.site).toLowerCase());
  const assinatura = h('div', 'en-assinatura', repete ? realce(ctx.marca.assinatura) : `${realce(ctx.marca.assinatura)} &nbsp;|&nbsp; ${realce(ctx.marca.site)}`);
  centro.append(logo, titulo);
  if (etiquetas.length) centro.append(resumo);
  if (botao) centro.append(botao);
  centro.append(assinatura);
  el.append(centro);
  return {
    el,
    atualizar(t) {
      const e = saida(prog(t, 0.2, 1.1));
      logo.style.opacity = e;
      logo.style.transform = `scale(${mistura(0.8, 1, e)}) rotate(${mistura(-10, 0, e)}deg)`;
      aparecer(titulo, prog(t, 0.5, 0.9), 40);
      etiquetas.forEach((p, i) => aparecer(p, prog(t, 1.1 + i * 0.18, 0.6), 16));
      if (botao) aparecer(botao, prog(t, 1.6, 0.8), 20);
      aparecer(assinatura, prog(t, 2.0, 0.8), 10);
    },
  };
}
