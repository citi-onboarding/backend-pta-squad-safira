// Gera o mapa.json de uma pasta de codigo: arquivos, papeis, camadas, grafo de importacoes.
import fs from 'node:fs';
import path from 'node:path';
import { barras, hash } from '../util/base.mjs';
import { arquivoSensivel, varrer } from './segredos.mjs';
import {
  COM_CODIGO, camadaDe, declaracoes, extrairImportacoes, linguagemDe, namespaceDe, papelDe, ORDEM_CAMADAS,
} from './linguagens.mjs';

const IGNORAR_PASTAS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'target', 'bin', 'obj', '.next', '.nuxt', '.angular',
  '.gradle', '.idea', '.vscode', '__pycache__', '.venv', 'venv', 'env', '.tox', '.mypy_cache', '.pytest_cache',
  'coverage', '.cache', 'vendor', 'bower_components', '.turbo', '.svelte-kit', 'site-packages',
]);
const IGNORAR_ARQUIVOS = /(^|[\\/])(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|.*\.min\.(js|css)|.*\.map|.*\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|pdf|zip|gz|mp4|mp3|lock))$/i;
const MAX_ARQUIVOS = 6000;
const MAX_BYTES = 600 * 1024;
const EXT_TS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.json'];

function percorrer(raiz) {
  const achados = [];
  const pilha = [''];
  let truncado = false;
  while (pilha.length) {
    const rel = pilha.pop();
    let itens;
    try { itens = fs.readdirSync(path.join(raiz, rel), { withFileTypes: true }); } catch { continue; }
    itens.sort((a, b) => a.name.localeCompare(b.name));
    for (const it of itens) {
      const r = rel ? `${rel}/${it.name}` : it.name;
      if (it.isDirectory()) {
        if (!IGNORAR_PASTAS.has(it.name) && !it.isSymbolicLink()) pilha.push(r);
      } else if (it.isFile() && !IGNORAR_ARQUIVOS.test(r)) {
        if (achados.length >= MAX_ARQUIVOS) { truncado = true; continue; }
        achados.push(r);
      }
    }
  }
  return { achados: achados.sort(), truncado };
}

function lerTsconfig(raiz) {
  let dir = raiz;
  for (let i = 0; i < 4; i++) {
    for (const nome of ['tsconfig.json', 'tsconfig.app.json', 'jsconfig.json']) {
      const f = path.join(dir, nome);
      if (!fs.existsSync(f)) continue;
      try {
        const txt = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'])\/\/[^\n]*/g, '$1').replace(/,(\s*[}\]])/g, '$1');
        const co = JSON.parse(txt).compilerOptions || {};
        return { base: path.resolve(dir, co.baseUrl || '.'), paths: co.paths || {}, usaBase: !!co.baseUrl, dir };
      } catch { /* tsconfig com extensoes: ignora */ }
    }
    const pai = path.dirname(dir);
    if (pai === dir) break;
    dir = pai;
  }
  return null;
}

export function mapear(pastaCodigo) {
  const raiz = path.resolve(pastaCodigo);
  if (!fs.existsSync(raiz) || !fs.statSync(raiz).isDirectory()) throw new Error(`Pasta nao encontrada: ${raiz}`);
  const { achados, truncado } = percorrer(raiz);
  const conjunto = new Set(achados);
  const tsconfig = lerTsconfig(raiz);

  const arquivos = {};
  const alertas = [];
  const namespaces = new Map(); // namespace -> [arquivos]
  const textos = new Map();

  for (const rel of achados) {
    const lang = linguagemDe(rel);
    const sensivel = arquivoSensivel(rel);
    const papel = papelDe(rel, lang);
    const reg = { lang, papel, camada: camadaDe(papel), linhas: 0, bytes: 0 };
    if (sensivel) {
      reg.sensivel = true;
      reg.papel = 'configuração';
      reg.camada = camadaDe('configuração');
      alertas.push({ tipo: 'arquivo sensivel', arquivo: rel, detalhe: 'Conteudo nunca sera lido nem exibido.' });
      arquivos[rel] = reg;
      continue;
    }
    let st;
    try { st = fs.statSync(path.join(raiz, rel)); } catch { continue; }
    reg.bytes = st.size;
    if (lang && st.size <= MAX_BYTES) {
      let txt = '';
      try { txt = fs.readFileSync(path.join(raiz, rel), 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n'); } catch { /* ignora */ }
      reg.linhas = txt ? txt.split('\n').length : 0;
      reg.hash = hash(txt);
      if (COM_CODIGO.has(lang)) {
        textos.set(rel, txt);
        reg.declaracoes = declaracoes(lang, txt);
        reg.importacoes = extrairImportacoes(lang, txt);
        const ns = namespaceDe(lang, txt);
        if (ns) { reg.namespace = ns; (namespaces.get(ns) || namespaces.set(ns, []).get(ns)).push(rel); }
      }
      const seg = varrer(txt);
      if (seg.length) {
        reg.segredos = seg;
        const tipos = [...new Set(seg.map((s) => s.tipo))].join(', ');
        alertas.push({ tipo: 'segredo ou dado pessoal', arquivo: rel, detalhe: `${seg.length} ocorrencia(s): ${tipos}. Serao redigidas na tela.` });
      }
    }
    arquivos[rel] = reg;
  }

  // Resolucao das importacoes para arquivos do projeto.
  const arestas = [];
  const externas = {};
  const vistos = new Set();
  const aresta = (de, para) => {
    if (de === para) return;
    const k = `${de}\u0000${para}`;
    if (vistos.has(k)) return;
    vistos.add(k);
    arestas.push([de, para]);
  };
  const externa = (nome) => { externas[nome] = (externas[nome] || 0) + 1; };

  const acharArquivo = (base) => {
    const b = barras(path.normalize(base));
    if (conjunto.has(b)) return b;
    for (const e of EXT_TS) if (conjunto.has(b + e)) return b + e;
    const semJs = b.replace(/\.(m|c)?jsx?$/, '');
    if (semJs !== b) for (const e of EXT_TS) if (conjunto.has(semJs + e)) return semJs + e;
    for (const e of EXT_TS) if (conjunto.has(`${b}/index${e}`)) return `${b}/index${e}`;
    return null;
  };

  const porSufixo = (sufixo) => achados.filter((f) => f === sufixo || f.endsWith('/' + sufixo));
  const relativoAoProjeto = (abs) => {
    const r = barras(path.relative(raiz, abs));
    return r.startsWith('..') ? null : r;
  };

  for (const [rel, txt] of textos) {
    const reg = arquivos[rel];
    const dir = path.posix.dirname(rel);
    for (const imp of reg.importacoes || []) {
      let destino = null;
      if (reg.lang === 'ts' || reg.lang === 'js') {
        const e = imp.espec;
        if (e.startsWith('.')) destino = acharArquivo(path.posix.join(dir, e));
        else {
          if (tsconfig) {
            for (const [padrao, alvos] of Object.entries(tsconfig.paths)) {
              const pre = padrao.replace(/\*$/, '');
              if (padrao.endsWith('*') ? e.startsWith(pre) : e === padrao) {
                const resto = padrao.endsWith('*') ? e.slice(pre.length) : '';
                for (const alvo of alvos) {
                  const abs = path.resolve(tsconfig.base, alvo.replace(/\*$/, '') + resto);
                  const r = relativoAoProjeto(abs);
                  if (r !== null && (destino = acharArquivo(r))) break;
                }
              }
              if (destino) break;
            }
            if (!destino && tsconfig.usaBase) {
              const r = relativoAoProjeto(path.resolve(tsconfig.base, e));
              if (r !== null) destino = acharArquivo(r);
            }
          }
          if (!destino) { const nome = e.startsWith('@') ? e.split('/').slice(0, 2).join('/') : e.split('/')[0]; if (!e.startsWith('node:')) externa(nome); else externa(e); }
        }
      } else if (reg.lang === 'py') {
        const e = imp.espec;
        const pontos = (e.match(/^\.*/) || [''])[0].length;
        const resto = e.slice(pontos);
        const candidatos = [];
        const base = pontos ? path.posix.join(dir, ...Array(Math.max(pontos - 1, 0)).fill('..'), ...(resto ? resto.split('.') : [])) : resto.split('.').join('/');
        candidatos.push(base);
        for (const n of imp.nomes || []) candidatos.push(`${base}/${n}`);
        for (const c of candidatos) {
          const achado = [`${c}.py`, `${c}/__init__.py`].map((s) => (pontos ? (conjunto.has(s) ? s : null) : porSufixo(s)[0] || null)).find(Boolean);
          if (achado) aresta(rel, achado);
        }
        if (!pontos && !candidatos.some((c) => porSufixo(`${c}.py`)[0] || porSufixo(`${c}/__init__.py`)[0])) externa(e.split('.')[0]);
        continue;
      } else if (reg.lang === 'java' || reg.lang === 'kt') {
        if (imp.curinga) continue;
        const ext = reg.lang === 'java' ? ['.java'] : ['.kt', '.java'];
        for (const x of ext) { const a = porSufixo(imp.espec.split('.').join('/') + x)[0]; if (a) { destino = a; break; } }
        if (!destino) externa(imp.espec.split('.').slice(0, 2).join('.'));
      } else if (reg.lang === 'cs') {
        const lista = namespaces.get(imp.espec);
        if (lista) { for (const f of lista.slice(0, 30)) aresta(rel, f); continue; }
        externa(imp.espec.split('.').slice(0, 2).join('.'));
      } else if (reg.lang === 'go') {
        const seg = imp.espec.split('/').slice(-2).join('/');
        const dest = achados.filter((f) => f.endsWith('.go') && path.posix.dirname(f).endsWith(seg));
        if (dest.length) { for (const f of dest.slice(0, 20)) aresta(rel, f); continue; }
        externa(imp.espec.split('/').slice(0, 3).join('/'));
      }
      if (destino) aresta(rel, destino);
    }
  }

  // Metricas de grafo
  const entra = {}; const sai = {};
  for (const [d, p] of arestas) { sai[d] = (sai[d] || 0) + 1; entra[p] = (entra[p] || 0) + 1; }
  for (const [rel, reg] of Object.entries(arquivos)) { reg.usadoPor = entra[rel] || 0; reg.usa = sai[rel] || 0; }
  const hubs = Object.entries(entra).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([arquivo, n]) => ({ arquivo, usadoPor: n }));

  const entradas = achados.filter((f) => {
    const nome = path.posix.basename(f).toLowerCase();
    const reg = arquivos[f];
    if (!reg || reg.camada === 'Testes') return false;
    if (/^(main|index|app|server|program|startup|manage|wsgi|asgi|__main__)\.(ts|tsx|js|jsx|mjs|py|cs|go|java|kt)$/.test(nome)) return true;
    if (/^app\.(module|routes?|config)\.ts$/.test(nome) || /application\.(java|kt)$/i.test(nome)) return true;
    return false;
  }).slice(0, 12);

  // Raizes do grafo: codigo que ninguem importa (candidatos a ponto de entrada da funcionalidade).
  const raizes = Object.entries(arquivos)
    .filter(([, r]) => COM_CODIGO.has(r.lang) && r.camada !== 'Testes' && !r.usadoPor && r.usa)
    .sort((a, b) => b[1].usa - a[1].usa)
    .slice(0, 10)
    .map(([arquivo]) => arquivo);

  // Resumo
  const camadas = {};
  const linguagens = {};
  let totalLinhas = 0;
  for (const reg of Object.values(arquivos)) {
    if (reg.lang && COM_CODIGO.has(reg.lang)) {
      linguagens[reg.lang] = (linguagens[reg.lang] || 0) + 1;
      totalLinhas += reg.linhas;
      (camadas[reg.camada] ||= []).push(reg);
    }
  }
  const resumoCamadas = ORDEM_CAMADAS.filter((c) => camadas[c]).map((c) => ({ camada: c, arquivos: camadas[c].length, linhas: camadas[c].reduce((s, r) => s + r.linhas, 0) }));

  if (truncado) alertas.push({ tipo: 'pasta grande', detalhe: `Leitura limitada a ${MAX_ARQUIVOS} arquivos. Aponte a pasta da funcionalidade, nao a do repositorio inteiro.` });
  if (!Object.keys(linguagens).length) alertas.push({ tipo: 'linguagem sem suporte', detalhe: 'Nenhum arquivo de TS/JS, Python, Java, Kotlin, C# ou Go. O mapa traz so a arvore de pastas; leia o codigo manualmente.' });

  return {
    versao: 1,
    raiz,
    nome: path.basename(raiz),
    geradoEm: new Date().toISOString(),
    resumo: { arquivos: achados.length, arquivosDeCodigo: Object.values(linguagens).reduce((a, b) => a + b, 0), linhas: totalLinhas, linguagens, camadas: resumoCamadas },
    entradas,
    raizes,
    hubs,
    externas: Object.fromEntries(Object.entries(externas).sort((a, b) => b[1] - a[1]).slice(0, 25)),
    arestas,
    alertas,
    arquivos,
  };
}
