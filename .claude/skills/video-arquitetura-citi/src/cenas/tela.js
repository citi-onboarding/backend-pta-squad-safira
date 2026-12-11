import { h, realce, prog, aparecer, inicioItem, suave, saida, mistura, ultimoQue } from '../render/cliente/util.js';

// Area util da cena: 1728 x 764. Desktop: janela de navegador a direita; celular: aparelho a direita.
const ALTURA = 764;
const BARRA = 44;
const BORDA_CELULAR = 14;

export function criar(d) {
  const celular = d.dispositivo === 'celular';
  const el = h('div', `te-grade ${celular ? 'te-celular' : 'te-desktop'}`);
  const telaAlt = celular ? ALTURA - 2 * BORDA_CELULAR : ALTURA - BARRA;
  const telaLarg = Math.round((telaAlt * d.largura) / d.altura);
  const escala = telaLarg / d.largura;

  const lado = h('div', 'te-lado');
  const titulo = h('h2', 'titulo te-titulo', realce(d.titulo || 'Na **plataforma**'));
  titulo.dataset.medir = '1';
  const lista = h('div', 'te-notas');
  const notas = d.passos.map((p, i) => {
    if (!p.nota) return null;
    const n = h('div', 'te-nota', `<span class="te-num">${i + 1}</span><span class="te-txt" data-medir="1">${realce(p.nota)}</span>`);
    lista.append(n);
    return n;
  });
  lado.append(titulo, lista);

  const moldura = h('div', 'te-moldura');
  moldura.style.width = `${telaLarg + (celular ? 2 * BORDA_CELULAR : 0)}px`;
  let endereco = null;
  if (!celular) {
    const barra = h('div', 'te-barra', '<i></i><i></i><i></i>');
    endereco = h('div', 'te-endereco');
    barra.append(endereco);
    moldura.append(barra);
  }
  const tela = h('div', 'te-tela');
  tela.style.width = `${telaLarg}px`;
  tela.style.height = `${telaAlt}px`;
  moldura.append(tela);
  el.append(lado, moldura);

  if (!d.passos.length) {
    tela.append(h('div', 'te-vazia', 'Tela ainda não capturada'));
    return { el, atualizar(t) { aparecer(titulo, prog(t, 0.25, 0.7), 28); aparecer(moldura, prog(t, 0.4, 0.8), 30); } };
  }

  // uma imagem por troca de tela: o "antes" entra quando o cursor parte, o "depois" logo apos o clique
  const trocas = [];
  d.passos.forEach((p, i) => {
    if (p.antes) trocas.push({ passo: i, fase: 'antes', src: p.antes });
    trocas.push({ passo: i, fase: 'depois', src: p.depois });
  });
  trocas.forEach((x) => {
    x.img = h('img', 'te-print');
    x.img.src = x.src;
    x.img.style.opacity = 0;
    tela.append(x.img);
  });
  const destaque = h('div', 'te-destaque');
  const onda = h('div', 'te-onda');
  const cursor = h('div', celular ? 'te-toque' : 'te-cursor', celular ? '' : '<svg viewBox="0 0 24 24" width="34" height="34"><path d="M4 2l15 11.5-6.6.9 3.9 7.6-3 1.5-3.9-7.7L4 20z" fill="#fff" stroke="#0a0a0a" stroke-width="1.6" stroke-linejoin="round"/></svg>');
  tela.append(destaque, onda, cursor);

  const centro = (c) => (c ? { x: (c.x + c.w / 2) * escala, y: (c.y + c.h / 2) * escala } : null);

  return {
    el,
    atualizar(t, info) {
      aparecer(titulo, prog(t, 0.25, 0.7), 28);
      aparecer(moldura, prog(t, 0.4, 0.8), 30);
      const n = d.passos.length;
      const s = d.passos.map((p, i) => inicioItem(info, i, n, p.quando, 1.4, 0.8));
      const momento = (x) => (x.fase === 'antes' ? s[x.passo] - 0.95 : s[x.passo] + 0.05);

      // imagem atual por cima da anterior, com fusao curta
      const k = Math.max(0, ultimoQue(trocas.map(momento), t));
      trocas.forEach((x, j) => {
        x.img.style.zIndex = j === k ? 2 : 1;
        x.img.style.opacity = j === k ? (k === 0 ? 1 : saida(prog(t, momento(x), 0.25))) : j === k - 1 ? 1 : 0;
      });
      const atual = Math.max(0, ultimoQue(s.map((x) => x - 0.95), t));
      if (endereco) endereco.textContent = d.endereco || d.passos[atual].url || '';

      // cursor: parte do ultimo alvo e chega ao proximo pouco antes do clique
      let pos = { x: (d.largura * escala) / 2, y: (d.altura * escala) * 0.62 };
      let visivel = 0;
      d.passos.forEach((p, i) => {
        const alvo = centro(p.caixa);
        if (!alvo) return;
        const q = suave(prog(t, s[i] - 0.9, 0.65));
        if (q > 0) pos = { x: mistura(pos.x, alvo.x, q), y: mistura(pos.y, alvo.y, q) };
        if (celular) visivel = Math.max(visivel, saida(prog(t, s[i] - 0.6, 0.2)) * saida(prog(s[i] + 0.5 - t, 0, 0.25)));
        else if (t >= s[i] - 0.9) visivel = 1;
      });
      cursor.style.opacity = visivel;
      cursor.style.transform = `translate(${pos.x}px, ${pos.y}px)`;

      // clique: contorno verde no elemento e onda no ponto tocado
      const i = ultimoQue(s.map((x) => x - 0.6), t);
      const p = i >= 0 ? d.passos[i] : null;
      if (p && p.caixa) {
        const c = p.caixa;
        const a = saida(prog(t, s[i] - 0.6, 0.3)) * (1 - prog(t, s[i] + 0.05, 0.35));
        Object.assign(destaque.style, { left: `${c.x * escala - 6}px`, top: `${c.y * escala - 6}px`, width: `${c.w * escala + 12}px`, height: `${c.h * escala + 12}px`, opacity: a });
        const o = prog(t, s[i] - 0.2, 0.7);
        const ce = centro(c);
        Object.assign(onda.style, { left: `${ce.x}px`, top: `${ce.y}px`, opacity: o > 0 && o < 1 ? 1 - o : 0, transform: `translate(-50%,-50%) scale(${0.3 + o * 1.4})` });
      } else {
        destaque.style.opacity = 0;
        onda.style.opacity = 0;
      }

      notas.forEach((nota, j) => {
        if (!nota) return;
        aparecer(nota, prog(t, s[j] - 0.3, 0.5), 18);
        const ativa = j === ultimoQue(s.map((x, m) => (notas[m] ? x - 0.3 : Infinity)), t);
        nota.classList.toggle('te-ativa', ativa);
        if (!ativa && t >= s[j]) nota.style.opacity = Math.min(Number(nota.style.opacity), 0.5);
      });
    },
  };
}
