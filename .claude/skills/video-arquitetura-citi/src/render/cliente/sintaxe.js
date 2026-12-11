// Realce de sintaxe proprio e minimo (sem bibliotecas): comentarios, textos, numeros,
// decoradores, palavras-chave, tipos e chamadas. Devolve HTML por linha.
import { esc } from './util.js';

const PALAVRAS = {
  ts: 'import export from default class interface enum type extends implements const let var function return if else for while switch case break continue new this super async await try catch finally throw typeof instanceof void null undefined true false public private protected readonly static abstract constructor get set of in as declare namespace module keyof',
  py: 'import from as class def return if elif else for while try except finally raise with lambda pass break continue yield None True False and or not in is async await global nonlocal assert del self',
  java: 'package import class interface enum extends implements public private protected static final abstract void return if else for while switch case break continue new this super try catch finally throw throws null true false int long double boolean char byte short var record sealed override',
  cs: 'using namespace class interface enum struct record public private protected internal static readonly abstract virtual override async await void return if else for foreach while switch case break continue new this base try catch finally throw null true false int long double bool string var get set',
  go: 'package import func return if else for range switch case break continue go defer chan select struct interface type var const map nil true false make new error string int bool byte',
};
PALAVRAS.js = PALAVRAS.ts;
PALAVRAS.kt = `${PALAVRAS.java} fun val when object data companion suspend inline`;

const COMENTARIO_HASH = new Set(['py', 'sh', 'yaml']);

export function realcar(lang, texto) {
  const palavras = new Set((PALAVRAS[lang] || PALAVRAS.ts).split(' '));
  const hash = COMENTARIO_HASH.has(lang);
  const re = new RegExp(
    [
      String.raw`(\/\*[\s\S]*?\*\/|\/\/[^\n]*${hash ? String.raw`|#[^\n]*` : ''}${lang === 'py' ? String.raw`|"""[\s\S]*?"""` : ''})`,
      String.raw`("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\x60(?:\\.|[^\x60\\])*\x60)`,
      String.raw`(@[A-Za-z_][\w.]*|\[[A-Z]\w*(?:\([^\n]*?\))?\])`,
      String.raw`(\b\d[\d_.]*\b)`,
      String.raw`([A-Za-z_$][\w$]*)`,
      String.raw`([\s\S])`,
    ].join('|'),
    'g',
  );
  const tokens = [];
  let m;
  while ((m = re.exec(texto))) {
    if (m[1] !== undefined) tokens.push(['c', m[1]]);
    else if (m[2] !== undefined) tokens.push(['s', m[2]]);
    else if (m[3] !== undefined) tokens.push(['d', m[3]]);
    else if (m[4] !== undefined) tokens.push(['n', m[4]]);
    else if (m[5] !== undefined) {
      const resto = texto.slice(re.lastIndex);
      let cls = '';
      if (palavras.has(m[5])) cls = 'k';
      else if (/^[A-Z]/.test(m[5])) cls = 't';
      else if (/^\s*\(/.test(resto)) cls = 'f';
      tokens.push([cls, m[5]]);
    } else tokens.push(['', m[6]]);
  }
  // agrupa por linha
  const linhas = [''];
  for (const [cls, txt] of tokens) {
    const partes = txt.split('\n');
    partes.forEach((p, i) => {
      if (i > 0) linhas.push('');
      if (p) linhas[linhas.length - 1] += cls ? `<span class="${cls}">${esc(p)}</span>` : esc(p);
    });
  }
  return linhas;
}
