// Auxiliares de animacao e DOM. Tudo e funcao do tempo: nada depende do relogio real.
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const prog = (t, ini, dur) => clamp((t - ini) / dur);
export const suave = (p) => p * p * (3 - 2 * p);
export const saida = (p) => 1 - Math.pow(1 - p, 3);
export const mistura = (a, b, p) => a + (b - a) * p;

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// "**palavra**" vira trecho em verde; "\n" vira quebra de linha.
export const realce = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<em>$1</em>').replace(/\n/g, '<br>');

export function h(tag, cls = '', html = '') {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export const svg = (tag, attrs = {}) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

// Aparece subindo: p de 0 a 1.
export function aparecer(el, p, dy = 28) {
  const q = saida(clamp(p));
  el.style.opacity = q;
  el.style.transform = `translateY(${(1 - q) * dy}px)`;
}

// Quando o item i (de n) entra: na frase indicada ou distribuido ao longo da cena.
export function inicioItem(info, i, n, quando, comeco = 0.9, ate = 0.62) {
  if (Number.isInteger(quando) && info.frases[quando]) return Math.max(0.3, info.frases[quando].ini - 0.15);
  const faixa = Math.max(info.dur * ate - comeco, 0.6);
  return comeco + (n > 1 ? (faixa * i) / (n - 1) : 0);
}

export const ultimoQue = (lista, t) => {
  let r = -1;
  lista.forEach((v, i) => { if (v <= t) r = i; });
  return r;
};
