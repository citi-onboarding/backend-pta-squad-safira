import { h, realce, prog, saida, aparecer, mistura } from '../render/cliente/util.js';

export function criar(d, ctx) {
  const el = h('div');
  const texto = h('div', 'ab-texto');
  const selo = h('span', 'selo', realce(d.selo));
  const titulo = h('h1', 'ab-titulo', realce(d.titulo));
  titulo.dataset.medir = '1';
  const sub = h('p', 'ab-sub', realce(d.subtitulo));
  texto.append(selo, titulo);
  if (d.subtitulo) texto.append(sub);

  const caixa = h('div', 'ab-logo');
  const aneis = [760, 1000, 1260].map((tam) => {
    const a = h('div', 'ab-anel');
    a.style.width = a.style.height = `${tam}px`;
    caixa.append(a);
    return a;
  });
  const logo = h('img');
  logo.src = `/${ctx.marca.logo}`;
  caixa.append(logo);
  const rodape = h('div', 'ab-rodape', `${realce(ctx.marca.assinatura)} &nbsp;|&nbsp; ${realce(ctx.marca.site)}`);
  el.append(texto, caixa, rodape);

  return {
    el,
    atualizar(t) {
      aparecer(selo, prog(t, 0.25, 0.6), 18);
      aparecer(titulo, prog(t, 0.5, 0.9), 44);
      aparecer(sub, prog(t, 1.0, 0.9), 26);
      aparecer(rodape, prog(t, 1.4, 0.8), 10);
      const e = saida(prog(t, 0.2, 1.4));
      logo.style.opacity = e;
      logo.style.transform = `translateY(${Math.sin(t * 0.8) * 10}px) rotate(${mistura(-14, 0, e) + Math.sin(t * 0.5) * 1.2}deg) scale(${mistura(0.82, 1, e)})`;
      aneis.forEach((a, i) => {
        const p = saida(prog(t, 0.4 + i * 0.25, 1.2));
        a.style.opacity = p * (0.9 - i * 0.2);
        a.style.transform = `translate(-50%, -50%) scale(${mistura(0.85, 1, p) + Math.sin(t * 0.6 + i) * 0.012})`;
      });
    },
  };
}
