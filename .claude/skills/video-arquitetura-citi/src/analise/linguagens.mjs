// Leitura superficial por linguagem: importacoes, declaracoes e papel do arquivo.
import path from 'node:path';

export const LINGUAGENS = {
  '.ts': 'ts', '.tsx': 'ts', '.mts': 'ts', '.cts': 'ts',
  '.js': 'js', '.jsx': 'js', '.mjs': 'js', '.cjs': 'js', '.vue': 'js', '.svelte': 'js',
  '.py': 'py',
  '.java': 'java', '.kt': 'kt', '.kts': 'kt',
  '.cs': 'cs',
  '.go': 'go',
  '.html': 'html', '.css': 'css', '.scss': 'css', '.sass': 'css', '.less': 'css',
  '.json': 'json', '.yml': 'yaml', '.yaml': 'yaml', '.xml': 'xml', '.sql': 'sql', '.md': 'md',
  '.sh': 'sh', '.ps1': 'sh', '.rb': 'rb', '.php': 'php', '.rs': 'rs', '.swift': 'swift', '.dart': 'dart',
};

export const COM_CODIGO = new Set(['ts', 'js', 'py', 'java', 'kt', 'cs', 'go']);

export const linguagemDe = (arquivo) => LINGUAGENS[path.extname(arquivo).toLowerCase()] || null;

export function extrairImportacoes(lang, texto) {
  const saida = [];
  const add = (espec, extra) => espec && saida.push({ espec, ...extra });
  let m;
  if (lang === 'ts' || lang === 'js') {
    const semComentario = texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    const res = [
      /\bimport\s+(?:type\s+)?(?:[\w*${}\s,]+?\s+from\s+)?['"]([^'"\n]+)['"]/g,
      /\bexport\s+(?:type\s+)?(?:\*|\{[^}]*\})(?:\s+as\s+\w+)?\s+from\s+['"]([^'"\n]+)['"]/g,
      /\brequire\(\s*['"]([^'"\n]+)['"]\s*\)/g,
      /\bimport\(\s*['"]([^'"\n]+)['"]\s*\)/g,
    ];
    for (const re of res) while ((m = re.exec(semComentario))) add(m[1]);
  } else if (lang === 'py') {
    const re = /^[ \t]*(?:from\s+(\.*[\w.]*)\s+import\s+([\w*, \t()]+)|import\s+([\w., \t]+))/gm;
    while ((m = re.exec(texto))) {
      if (m[1] !== undefined) {
        const nomes = m[2].replace(/[()]/g, '').split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean);
        add(m[1], { nomes });
      } else {
        for (const mod of m[3].split(',')) add(mod.trim().split(/\s+as\s+/)[0]);
      }
    }
  } else if (lang === 'java' || lang === 'kt') {
    const re = /^\s*import\s+(?:static\s+)?([\w.]*\w)(\.\*)?\s*;?/gm;
    while ((m = re.exec(texto))) add(m[1], { curinga: !!m[2] });
  } else if (lang === 'cs') {
    const re = /^\s*using\s+(?:static\s+)?([\w.]+)\s*;/gm;
    while ((m = re.exec(texto))) add(m[1]);
  } else if (lang === 'go') {
    const re = /^\s*(?:import\s+)?(?:\w+\s+)?"([^"\n]+\/[^"\n]+|[a-z]+)"\s*$/gm;
    const bloco = texto.match(/import\s*\(([\s\S]*?)\)/);
    const alvo = bloco ? bloco[1] : (texto.match(/^\s*import\s+"[^"]+"/gm) || []).join('\n');
    while ((m = re.exec(alvo))) add(m[1]);
  }
  return saida;
}

export function namespaceDe(lang, texto) {
  if (lang === 'cs') return (texto.match(/^\s*namespace\s+([\w.]+)/m) || [])[1] || null;
  if (lang === 'java' || lang === 'kt') return (texto.match(/^\s*package\s+([\w.]+)/m) || [])[1] || null;
  return null;
}

// Fim de um bloco com chaves a partir da linha `ini` (indice 0). Ignora textos e comentarios simples.
function fimPorChaves(linhas, ini) {
  let nivel = 0;
  let viu = false;
  let aspas = null;
  for (let i = ini; i < linhas.length; i++) {
    const l = linhas[i];
    // assinatura que abre o corpo no fim da linha: ignora chaves de parametros desestruturados
    const inicio = i === ini && /{s*$/.test(l) ? l.lastIndexOf('{') : 0;
    for (let c = inicio; c < l.length; c++) {
      const ch = l[c];
      if (aspas) {
        if (ch === '\\') c++;
        else if (ch === aspas) aspas = null;
        continue;
      }
      if (ch === '/' && l[c + 1] === '/') break;
      if (ch === '"' || ch === "'" || ch === '`') { aspas = ch; continue; }
      if (ch === '{') { nivel++; viu = true; }
      else if (ch === '}') { nivel--; if (viu && nivel <= 0) return i; }
    }
    if (aspas && aspas !== '`') aspas = null;
    if (!viu && /;\s*$/.test(l)) return i;
    if (i - ini > 400) return Math.min(ini + 400, linhas.length - 1);
  }
  return linhas.length - 1;
}

function fimPorIndentacao(linhas, ini, indent) {
  let fim = ini;
  for (let i = ini + 1; i < linhas.length; i++) {
    const l = linhas[i];
    if (!l.trim()) continue;
    const ind = l.match(/^\s*/)[0].replace(/\t/g, '    ').length;
    if (ind <= indent) break;
    fim = i;
  }
  return fim;
}

const PALAVRAS_CONTROLE = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'else', 'function', 'constructor', 'super', 'new', 'await', 'using', 'lock', 'foreach']);

export function declaracoes(lang, texto) {
  const linhas = texto.split('\n');
  const saida = [];
  const ponto = (nome, tipo, a, b, pai) => saida.length < 60 && saida.push({ nome, tipo, linhas: [a + 1, b + 1], ...(pai ? { pai } : {}) });

  if (lang === 'py') {
    let paiAtual = null;
    for (let i = 0; i < linhas.length; i++) {
      const m = linhas[i].match(/^(\s*)(?:async\s+)?(class|def)\s+(\w+)/);
      if (!m) continue;
      const indent = m[1].replace(/\t/g, '    ').length;
      if (indent > 4) continue;
      let ini = i;
      while (ini > 0 && /^\s*@/.test(linhas[ini - 1]) && linhas[ini - 1].match(/^\s*/)[0].length === m[1].length) ini--;
      const fim = fimPorIndentacao(linhas, i, indent);
      if (indent === 0) paiAtual = m[2] === 'class' ? m[3] : null;
      ponto(m[3], m[2] === 'class' ? 'classe' : indent === 0 ? 'funcao' : 'metodo', ini, fim, indent > 0 ? paiAtual : null);
    }
    return saida;
  }

  if (lang === 'ts' || lang === 'js') {
    let paiAtual = null;
    for (let i = 0; i < linhas.length; i++) {
      const l = linhas[i];
      let m = l.match(/^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(class|interface|enum|function\*?|type)\s+([A-Za-z_$][\w$]*)/);
      if (!m) m = l.match(/^(?:export\s+)?(?:default\s+)?(const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/);
      if (m) {
        let ini = i;
        while (ini > 0 && /^\s*@\w+/.test(linhas[ini - 1])) ini--;
        const fim = fimPorChaves(linhas, i);
        const tipo = { class: 'classe', interface: 'interface', enum: 'enum', type: 'tipo', const: 'funcao', let: 'funcao' }[m[1]] || 'funcao';
        paiAtual = m[1] === 'class' ? m[2] : null;
        ponto(m[2], tipo, ini, fim);
        continue;
      }
      if (paiAtual) {
        const mm = l.match(/^\s{2,4}(?:(?:public|private|protected|static|async|override|readonly|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\([^;]*\)\s*(?::\s*[^={;]+)?\s*\{\s*$/);
        if (mm && !PALAVRAS_CONTROLE.has(mm[1])) {
          let ini = i;
          while (ini > 0 && /^\s*@\w+/.test(linhas[ini - 1])) ini--;
          ponto(mm[1], 'metodo', ini, fimPorChaves(linhas, i), paiAtual);
        }
      }
    }
    return saida;
  }

  if (lang === 'java' || lang === 'kt' || lang === 'cs' || lang === 'go') {
    let paiAtual = null;
    for (let i = 0; i < linhas.length; i++) {
      const l = linhas[i];
      let m;
      if (lang === 'go') {
        if ((m = l.match(/^type\s+(\w+)\s+(struct|interface)/))) { ponto(m[1], m[2] === 'struct' ? 'struct' : 'interface', i, fimPorChaves(linhas, i)); continue; }
        if ((m = l.match(/^func\s+(?:\((?:\w+\s+)?\*?(\w+)\)\s+)?(\w+)\s*\(/))) { ponto(m[2], m[1] ? 'metodo' : 'funcao', i, fimPorChaves(linhas, i), m[1]); continue; }
        continue;
      }
      if ((m = l.match(/^\s{0,4}(?:(?:public|private|protected|internal|static|abstract|final|sealed|open|data|partial|record)\s+)*(class|interface|enum|object|record|struct)\s+(\w+)/))) {
        let ini = i;
        while (ini > 0 && /^\s*(@|\[)\w+/.test(linhas[ini - 1])) ini--;
        paiAtual = m[2];
        ponto(m[2], m[1] === 'object' ? 'classe' : m[1], ini, fimPorChaves(linhas, i));
        continue;
      }
      if (paiAtual && (m = l.match(/^\s{2,8}(?:(?:public|private|protected|internal|static|async|override|virtual|abstract|final|suspend|fun|open)\s+)+(?:[\w<>\[\],.?\s]+?\s+)?(\w+)\s*\([^;]*\)?\s*(?::\s*[\w<>?,.\s]+)?\s*\{?\s*$/))) {
        if (!PALAVRAS_CONTROLE.has(m[1])) {
          let ini = i;
          while (ini > 0 && /^\s*(@|\[)\w+/.test(linhas[ini - 1])) ini--;
          ponto(m[1], 'metodo', ini, fimPorChaves(linhas, i), paiAtual);
        }
      }
    }
  }
  return saida;
}

// Papel e camada de um arquivo, por convencao de nome e pasta.
const REGRAS = [
  ['teste', /(^|[\\/])(tests?|__tests__|spec|e2e)([\\/]|$)|\.(test|spec)\.\w+$|_test\.(go|py)$|Tests?\.(java|kt|cs)$|(^|[\\/])test_\w+\.py$/i],
  ['migração', /(^|[\\/])(migrations?|migrate)([\\/]|$)/i],
  ['componente', /\.component\.(ts|html|tsx|js)$|(^|[\\/])components?([\\/]|$)|\.(vue|svelte)$/i],
  ['página', /(^|[\\/])(pages?|views?|screens?|templates?)([\\/]|$)|\.page\.\w+$|\.html$/i],
  ['hook', /(^|[\\/])hooks?([\\/]|$)|(^|[\\/])use[A-Z]\w*\.(ts|tsx|js)$/],
  ['rota', /(routes?|routers?|routing|urls)\.(ts|js|py|go)$|\.routes?\.\w+$|(^|[\\/])(routes?|routers?)([\\/]|$)|-routing\./i],
  ['controlador', /controllers?|(^|[\\/])handlers?([\\/]|$)|resources?\.(java|kt|cs)$|(^|[\\/])views\.py$|\.resource\./i],
  ['repositório', /repositor(y|ies)|(^|[\\/])daos?([\\/]|$)|Dao\.\w+$|(^|[\\/])(db|database|persistence)([\\/]|$)/i],
  ['serviço', /services?|(^|[\\/])(usecases?|use-cases?|application)([\\/]|$)|UseCase\.\w+$|facade/i],
  ['modelo', /(^|[\\/])(models?|entit(y|ies)|dtos?|domain|schemas?|types?|interfaces?|contracts?)([\\/]|$)|(^|[\\/])(models?|schemas?|entities|types)\.(py|ts|js|go)$|\.(model|entity|dto|schema|types?)\.\w+$|(Dto|Entity|Model)\.(java|kt|cs)$/i],
  ['estado', /(^|[\\/])(store|stores|state|reducers?|redux|ngrx|signals)([\\/]|$)|\.(store|reducer|effects?|actions?)\.\w+$/i],
  ['guarda', /(guards?|interceptors?|middlewares?|filters?|pipes?)(\.|[\\/])|\.(guard|interceptor|middleware|pipe)\.\w+$/i],
  ['módulo', /\.module\.\w+$|(^|[\\/])modules?\.\w+$|__init__\.py$/i],
  ['configuração', /(^|[\\/])(config|configs|settings|env)([\\/]|$)|(config|settings|application)\.(ts|js|json|ya?ml|py|properties)$|\.config\.\w+$/i],
  ['utilitário', /(^|[\\/])(utils?|helpers?|lib|shared|common|core)([\\/]|$)|\.(util|helper)s?\.\w+$/i],
  ['estilo', /\.(css|scss|sass|less)$/i],
];

const CAMADA_POR_PAPEL = {
  componente: 'Apresentação', página: 'Apresentação', hook: 'Apresentação', estilo: 'Apresentação',
  rota: 'Aplicação', controlador: 'Aplicação', serviço: 'Aplicação', estado: 'Aplicação', guarda: 'Aplicação', módulo: 'Aplicação',
  modelo: 'Domínio',
  repositório: 'Dados', migração: 'Dados',
  configuração: 'Infraestrutura', utilitário: 'Infraestrutura',
  teste: 'Testes',
};

export function papelDe(caminhoRel, lang) {
  for (const [papel, re] of REGRAS) if (re.test(caminhoRel)) return papel;
  if (lang === 'json' || lang === 'yaml' || lang === 'xml') return 'configuração';
  if (lang === 'md') return 'documentação';
  if (lang === 'sql') return 'migração';
  return 'código';
}

export const camadaDe = (papel) => CAMADA_POR_PAPEL[papel] || 'Outros';

export const ORDEM_CAMADAS = ['Apresentação', 'Aplicação', 'Domínio', 'Dados', 'Infraestrutura', 'Testes', 'Outros'];
