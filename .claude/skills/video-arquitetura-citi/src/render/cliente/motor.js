// Motor de quadros: recebe o plano, monta as cenas e desenha qualquer instante t.
import { clamp, h, prog, saida, svg } from './util.js';

const cena_modulos = {};
let plano = null;
let palco;
let instancias = [];
let ref = {};

const rotuloCapitulo = (c) => (c.capitulo || '').trim();

async function carregarModulos(tipos) {
  for (const t of tipos) if (!cena_modulos[t]) cena_modulos[t] = await import(`/src/cenas/${t}.js`);
}

function construirFundo() {
  const f = h('div', 'fundo');
  ref.blobA = h('div', 'blob blob-a');
  ref.blobB = h('div', 'blob blob-b');
  ref.blobC = h('div', 'blob blob-c');
  f.append(ref.blobA, ref.blobB, ref.blobC, h('div', 'vinheta'));
  return f;
}

function construirTopo(marca) {
  const topo = h('div', 'topo');
  const esquerda = h('div', 'marca');
  const logo = h('img', 'marca-logo');
  logo.src = `/${marca.logo}`;
  esquerda.append(logo, h('span', 'marca-nome', marca.nome));
  ref.funcionalidade = h('span', 'marca-feature', '');
  esquerda.append(h('span', 'marca-sep'), ref.funcionalidade);
  ref.capitulo = h('div', 'capitulo');
  ref.capituloTxt = h('span');
  ref.capitulo.append(h('i', 'capitulo-ponto'), ref.capituloTxt);
  topo.append(esquerda, ref.capitulo);
  return topo;
}

async function iniciar(p) {
  plano = p;
  palco = document.getElementById('palco');
  palco.innerHTML = '';
  await carregarModulos([...new Set(p.cenas.map((c) => c.tipo))]);
  await document.fonts.load('700 40px "Inter"');
  await document.fonts.load('500 24px "JetBrains Mono"');
  await document.fonts.ready;

  palco.append(construirFundo());
  const camada = h('div', 'camada-cenas');
  palco.append(camada);
  instancias = p.cenas.map((c) => {
    const mod = cena_modulos[c.tipo];
    const inst = mod.criar(c.dados, { marca: p.marca, plano: p, cena: c });
    inst.el.classList.add('cena', `cena-${c.tipo}`);
    inst.el.style.display = 'none';
    inst.el.dataset.oculta = '1';
    camada.append(inst.el);
    return inst;
  });
  palco.append(construirTopo(p.marca));
  ref.funcionalidade.textContent = p.titulo || '';
  ref.legenda = h('div', 'legenda');
  ref.legendaTxt = h('span');
  ref.legenda.append(ref.legendaTxt);
  palco.append(ref.legenda);
  ref.barra = h('div', 'progresso');
  ref.barraPreenchida = h('i');
  ref.barra.append(ref.barraPreenchida);
  palco.append(ref.barra);
  ref.cortina = h('div', 'cortina');
  palco.append(ref.cortina);
  return true;
}

function cenaAtiva(t) {
  const cs = plano.cenas;
  for (let i = 0; i < cs.length; i++) if (t >= cs[i].inicio && t < cs[i].fim) return i;
  return t >= plano.total ? cs.length - 1 : 0;
}

function quadro(t) {
  const i = cenaAtiva(t);
  const c = plano.cenas[i];
  const tl = clamp(t - c.inicio, 0, c.dur);

  // fundo vivo: manchas verdes que derivam devagar
  const s = t * 0.35;
  ref.blobA.style.transform = `translate(${Math.sin(s) * 70}px, ${Math.cos(s * 0.8) * 50}px) scale(${1 + Math.sin(s * 0.6) * 0.06})`;
  ref.blobB.style.transform = `translate(${Math.cos(s * 0.7) * 80}px, ${Math.sin(s * 0.9) * 40}px)`;
  ref.blobC.style.transform = `translate(${Math.sin(s * 0.5 + 2) * 60}px, ${Math.cos(s * 0.4) * 60}px)`;

  instancias.forEach((inst, j) => { inst.el.style.display = j === i ? '' : 'none'; });
  const entrada = saida(prog(tl, 0, 0.5));
  const fim = saida(prog(c.dur - tl, 0, 0.42));
  const opac = Math.min(entrada, fim);
  const el = instancias[i].el;
  el.style.opacity = opac;
  instancias[i].atualizar(tl, { dur: c.dur, frases: c.frases, tl });

  // capitulo e legenda
  const cap = rotuloCapitulo(c);
  ref.capitulo.style.opacity = cap ? opac : 0;
  ref.capituloTxt.textContent = cap;
  const f = c.frases.find((x) => tl >= x.ini - 0.05 && tl <= x.fim + 0.3);
  if (f && plano.legendas !== false) {
    const a = saida(prog(tl, f.ini - 0.05, 0.22)) * saida(prog(f.fim + 0.3 - tl, 0, 0.22));
    ref.legendaTxt.textContent = f.texto.replace(/\*\*/g, '');
    ref.legenda.style.opacity = a;
    ref.legenda.style.transform = `translate(-50%, ${(1 - a) * 12}px)`;
  } else {
    ref.legenda.style.opacity = 0;
  }
  ref.barraPreenchida.style.width = `${(t / plano.total) * 100}%`;
  // entrada e saida do video inteiro
  ref.cortina.style.opacity = Math.max(1 - saida(prog(t, 0, 0.6)), saida(prog(t, plano.total - 0.9, 0.9)));
  return i;
}

// Problemas de layout na cena i no instante tl (texto estourando a caixa, elementos fora do quadro).
function medir(i, tl) {
  const c = plano.cenas[i];
  quadro(c.inicio + tl);
  const problemas = [];
  const raiz = instancias[i].el;
  const L = 1920, A = 1080;
  raiz.querySelectorAll('*').forEach((e) => {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || Number(cs.opacity) === 0 || e.closest('[data-ignorar-medida]')) return;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nome = (e.className && e.className.baseVal === undefined ? e.className : e.tagName).toString().split(' ')[0];
    if (e.hasAttribute('data-medir') && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + Math.max(10, e.clientHeight * 0.14))) {
      problemas.push(`texto estourando a caixa em .${nome} ("${(e.textContent || '').slice(0, 40)}")`);
    }
    if (e.hasAttribute('data-medir') && (r.right > L - 40 || r.bottom > A - 150 || r.left < 40)) {
      problemas.push(`elemento fora da area segura em .${nome} (${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)})`);
    }
  });
  return [...new Set(problemas)];
}

window.__iniciar = iniciar;
window.__quadro = quadro;
window.__medir = medir;
window.__capa = async (p) => {
  await iniciar({ ...p, legendas: false });
  const i = p.cenas.findIndex((c) => c.tipo === 'abertura');
  const alvo = i < 0 ? 0 : i;
  const c = plano.cenas[alvo];
  document.body.classList.add('modo-capa');
  quadro(c.inicio + Math.min(c.dur - 1.2, 5));
  ref.cortina.style.opacity = 0;
  ref.barra.style.display = 'none';
  return true;
};
