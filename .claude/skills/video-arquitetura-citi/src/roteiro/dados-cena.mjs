// Converte cada cena do roteiro nos dados que o navegador desenha.
// O codigo exibido vem sempre do arquivo real (nunca de texto copiado a mao) e passa por redacao.
import fs from 'node:fs';
import path from 'node:path';
import { redigir } from '../analise/segredos.mjs';
import { ORDEM_CAMADAS } from '../analise/linguagens.mjs';

export const TIPOS = ['abertura', 'problema', 'mapa-pastas', 'camadas', 'dependencias', 'fluxo', 'codigo', 'decisao', 'onde-mexer', 'tela', 'encerramento'];

export const CAPITULO_PADRAO = {
  abertura: '', problema: 'Contexto', 'mapa-pastas': 'Organização', camadas: 'Camadas', dependencias: 'Dependências',
  fluxo: 'Fluxo', codigo: 'Código', decisao: 'Decisão', 'onde-mexer': 'Onde mexer', tela: 'Na plataforma', encerramento: '',
};

const MAX_LINHAS_CODIGO = 20;

const nomeCurto = (caminho) => path.posix.basename(caminho);

function nomePrincipal(mapa, caminho) {
  const reg = mapa.arquivos[caminho];
  const tipos = reg?.declaracoes?.filter((d) => ['classe', 'interface', 'struct', 'enum'].includes(d.tipo) && !d.pai) || [];
  if (!tipos.length) return nomeCurto(caminho);
  const base = nomeCurto(caminho).toLowerCase().replace(/.[^.]+$/, '').replace(/[^a-z0-9]/g, '');
  const pontos = (d) => {
    const n = d.nome.toLowerCase().replace(/[^a-z0-9]/g, '');
    const casa = base === n ? 3 : base.includes(n) || n.includes(base) ? 2 : base.startsWith(n.slice(0, 5)) ? 1 : 0;
    return casa * 1000 + (d.linhas[1] - d.linhas[0]);
  };
  return tipos.sort((a, b) => pontos(b) - pontos(a))[0].nome;
}

function resolverArquivo(mapa, ref, avisos, onde) {
  if (!ref) return null;
  const limpo = String(ref).replace(/\\/g, '/').replace(/^\.\//, '');
  if (mapa.arquivos[limpo]) return limpo;
  const achados = Object.keys(mapa.arquivos).filter((f) => f === limpo || f.endsWith('/' + limpo));
  if (achados.length === 1) return achados[0];
  avisos.push(`${onde}: arquivo "${ref}" ${achados.length ? 'e ambiguo (' + achados.slice(0, 3).join(', ') + ')' : 'nao existe no mapa'}.`);
  return null;
}

// ---------- mapa de pastas ----------
function montarArvore(arquivos, raizRel) {
  const prefixo = raizRel ? raizRel.replace(/\/$/, '') + '/' : '';
  const raiz = { nome: raizRel ? path.posix.basename(raizRel) : '.', tipo: 'dir', caminho: raizRel || '', filhos: new Map() };
  for (const [caminho, reg] of Object.entries(arquivos)) {
    if (prefixo && !caminho.startsWith(prefixo)) continue;
    if (reg.sensivel) continue;
    const partes = caminho.slice(prefixo.length).split('/');
    let no = raiz;
    partes.forEach((p, i) => {
      const ultimo = i === partes.length - 1;
      if (!no.filhos.has(p)) {
        no.filhos.set(p, { nome: p, tipo: ultimo ? 'file' : 'dir', caminho: prefixo + partes.slice(0, i + 1).join('/'), papel: ultimo ? reg.papel : undefined, filhos: new Map() });
      }
      no = no.filhos.get(p);
    });
  }
  return raiz;
}

function achatar(no, nivel, profundidade, saida, limiteFilhos) {
  const filhos = [...no.filhos.values()].sort((a, b) => (a.tipo === b.tipo ? a.nome.localeCompare(b.nome) : a.tipo === 'dir' ? -1 : 1));
  const mostrar = filhos.slice(0, limiteFilhos);
  for (const f of mostrar) {
    saida.push({ nivel, nome: f.nome, tipo: f.tipo, papel: f.papel, caminho: f.caminho });
    if (f.tipo === 'dir' && nivel < profundidade) achatar(f, nivel + 1, profundidade, saida, limiteFilhos);
    else if (f.tipo === 'dir' && f.filhos.size) saida[saida.length - 1].resumo = `${contarArquivos(f)} ${contarArquivos(f) === 1 ? 'arquivo' : 'arquivos'}`;
  }
  if (filhos.length > mostrar.length) saida.push({ nivel, nome: `+${filhos.length - mostrar.length} itens`, tipo: 'mais', caminho: '' });
}

const contarArquivos = (no) => [...no.filhos.values()].reduce((s, f) => s + (f.tipo === 'file' ? 1 : contarArquivos(f)), 0);

function dadosMapaPastas(cena, mapa, avisos, onde) {
  const raizRel = (cena.raiz || '').replace(/\\/g, '/').replace(/\/$/, '');
  if (raizRel && !Object.keys(mapa.arquivos).some((f) => f.startsWith(raizRel + '/'))) avisos.push(`${onde}: pasta "${cena.raiz}" nao existe no mapa.`);
  const arvore = montarArvore(mapa.arquivos, raizRel);
  const max = cena.maxLinhas || 14;
  let prof = cena.profundidade || 3;
  let linhas = [];
  for (; prof >= 1; prof--) {
    linhas = [];
    achatar(arvore, 0, prof - 1, linhas, cena.maxFilhos || 7);
    if (linhas.length <= max) break;
  }
  if (linhas.length > max) { avisos.push(`${onde}: arvore com ${linhas.length} linhas; reduzida para ${max}. Aponte uma subpasta em "raiz".`); linhas = linhas.slice(0, max); }
  const foco = new Set((cena.foco || []).map((f) => String(f).replace(/\\/g, '/').replace(/\/$/, '')));
  linhas.forEach((l) => { l.foco = [...foco].some((f) => l.caminho === f || l.caminho.endsWith('/' + f)); });
  for (const f of foco) if (!linhas.some((l) => l.caminho === f || l.caminho.endsWith('/' + f))) avisos.push(`${onde}: foco "${f}" nao aparece na arvore exibida.`);
  const notas = (cena.notas || []).map((n) => ({ ...n, caminho: (n.caminho || '').replace(/\\/g, '/') }));
  return { raiz: arvore.nome, linhas, notas, titulo: cena.titulo };
}

// ---------- camadas ----------
function dadosCamadas(cena, mapa, avisos, onde) {
  let camadas = cena.camadas;
  if (!camadas?.length) {
    const grupos = {};
    for (const [f, r] of Object.entries(mapa.arquivos)) {
      if (!r.lang || !['ts', 'js', 'py', 'java', 'kt', 'cs', 'go'].includes(r.lang)) continue;
      if (['Testes', 'Outros'].includes(r.camada)) continue;
      (grupos[r.camada] ||= []).push(f);
    }
    camadas = ORDEM_CAMADAS.filter((c) => grupos[c]).map((c) => ({ nome: c, arquivos: grupos[c].slice(0, 4) }));
  }
  const saida = camadas.map((c) => {
    const arquivos = (c.arquivos || []).map((a) => resolverArquivo(mapa, a, avisos, `${onde} camada "${c.nome}"`)).filter(Boolean);
    const itens = c.itens?.length ? c.itens : arquivos.map((a) => nomePrincipal(mapa, a));
    return { nome: c.nome, descricao: c.descricao || '', itens: itens.slice(0, 5), quando: c.quando };
  });
  if (saida.length > 5) avisos.push(`${onde}: ${saida.length} camadas; o quadro comporta 5.`);
  return { titulo: cena.titulo, camadas: saida.slice(0, 5) };
}

// ---------- dependencias ----------
function dadosDependencias(cena, mapa, avisos, onde) {
  let centro = resolverArquivo(mapa, cena.centro, avisos, onde) || mapa.hubs?.[0]?.arquivo || Object.keys(mapa.arquivos)[0];
  const maxLado = cena.maxPorLado || 5;
  const quem = mapa.arestas.filter(([, p]) => p === centro).map(([d]) => d);
  const oque = mapa.arestas.filter(([d]) => d === centro).map(([, p]) => p);
  const no = (f) => ({ caminho: f, nome: nomePrincipal(mapa, f), papel: mapa.arquivos[f]?.papel || '', arquivo: nomeCurto(f) });
  const ordenar = (lista) => lista.sort((a, b) => (mapa.arquivos[b].usadoPor || 0) - (mapa.arquivos[a].usadoPor || 0));
  const e = ordenar(quem.filter((f) => mapa.arquivos[f]?.camada !== 'Testes'));
  const s = ordenar(oque);
  if (e.length > maxLado) avisos.push(`${onde}: ${e.length} dependentes; exibindo ${maxLado}.`);
  if (s.length > maxLado) avisos.push(`${onde}: ${s.length} dependencias; exibindo ${maxLado}.`);
  return { titulo: cena.titulo, centro: no(centro), entradas: e.slice(0, maxLado).map(no), saidas: s.slice(0, maxLado).map(no), externas: Object.keys(mapa.externas || {}).slice(0, 0) };
}

// ---------- codigo ----------
function resolverSimbolo(mapa, arquivo, simbolo, avisos, onde) {
  const [paiOuNome, nome] = String(simbolo).split('.');
  const decls = mapa.arquivos[arquivo]?.declaracoes || [];
  const d = decls.find((x) => (nome ? x.nome === nome && x.pai === paiOuNome : x.nome === paiOuNome));
  if (!d) { avisos.push(`${onde}: simbolo "${simbolo}" nao encontrado em ${arquivo}.`); return null; }
  return d.linhas;
}

function dadosCodigo(cena, mapa, avisos, onde) {
  const arquivo = resolverArquivo(mapa, cena.arquivo, avisos, onde);
  if (!arquivo) return { arquivo: cena.arquivo || '?', linhasTexto: [], inicio: 1, destaque: [], erro: true };
  const reg = mapa.arquivos[arquivo];
  if (reg.sensivel) { avisos.push(`${onde}: ${arquivo} e arquivo sensivel e nao pode aparecer.`); return { arquivo, linhasTexto: [], inicio: 1, destaque: [], erro: true }; }
  const bruto = fs.readFileSync(path.join(mapa.raiz, arquivo), 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const todas = bruto.split('\n');
  let faixa = cena.linhas;
  if (!faixa && cena.simbolo) faixa = resolverSimbolo(mapa, arquivo, cena.simbolo, avisos, onde);
  if (!faixa) faixa = [1, Math.min(todas.length, MAX_LINHAS_CODIGO)];
  let [a, b] = faixa;
  a = Math.max(1, a); b = Math.min(todas.length, b);
  if (a > b) { avisos.push(`${onde}: faixa de linhas invalida (${faixa.join('-')}) em ${arquivo} (${todas.length} linhas).`); b = Math.min(todas.length, a + 10); }
  if (b - a + 1 > MAX_LINHAS_CODIGO) { avisos.push(`${onde}: trecho de ${b - a + 1} linhas; limite legivel e ${MAX_LINHAS_CODIGO}. Cortado.`); b = a + MAX_LINHAS_CODIGO - 1; }
  let trecho = todas.slice(a - 1, b);
  // redacao do bloco inteiro, para pegar segredos que cruzam linhas
  const { texto, achados } = redigir(trecho.join('\n'));
  trecho = texto.split('\n');
  const minimo = Math.min(...trecho.filter((l) => l.trim()).map((l) => l.match(/^[ \t]*/)[0].replace(/\t/g, '  ').length), 99);
  trecho = trecho.map((l) => l.replace(/\t/g, '  ').slice(Math.min(minimo, l.length - l.trimStart().length)));
  const longa = Math.max(...trecho.map((l) => l.length));
  if (longa > 78) avisos.push(`${onde}: linha de ${longa} colunas em ${arquivo}; o quadro mostra ~78. Escolha outro trecho.`);
  const destaque = (cena.destaque || []).map((d) => {
    const faixaD = d.linhas || (d.simbolo && resolverSimbolo(mapa, arquivo, d.simbolo, avisos, onde));
    if (!faixaD) return null;
    if (faixaD[0] < a || faixaD[1] > b) avisos.push(`${onde}: destaque ${faixaD.join('-')} fora do trecho ${a}-${b}.`);
    return { linhas: faixaD, quando: d.quando, nota: d.nota };
  }).filter(Boolean);
  return { arquivo, lang: reg.lang, inicio: a, linhasTexto: trecho, destaque, legenda: cena.legenda, redigidas: achados.length };
}

// ---------- demais ----------
function dadosFluxo(cena, mapa, avisos, onde) {
  const passos = (cena.passos || []).map((p, i) => {
    const arq = p.arquivo ? resolverArquivo(mapa, p.arquivo, avisos, `${onde} passo ${i + 1}`) : null;
    return { rotulo: p.rotulo, detalhe: p.detalhe || '', arquivo: arq ? nomeCurto(arq) : '', quando: p.quando };
  });
  if (passos.length < 2 || passos.length > 6) avisos.push(`${onde}: fluxo com ${passos.length} passos; use de 2 a 6.`);
  return { titulo: cena.titulo, passos: passos.slice(0, 6), retorno: cena.retorno || '' };
}

function dadosOndeMexer(cena, mapa, avisos, onde) {
  const itens = (cena.itens || []).map((it, i) => {
    const ehPasta = it.arquivo && Object.keys(mapa.arquivos).some((f) => f.startsWith(String(it.arquivo).replace(/\/$/, '') + '/'));
    const arq = it.arquivo && !ehPasta ? resolverArquivo(mapa, it.arquivo, avisos, `${onde} item ${i + 1}`) : null;
    return { tarefa: it.tarefa, arquivo: arq || it.arquivo || '', quando: it.quando };
  });
  if (itens.length > 6) avisos.push(`${onde}: ${itens.length} itens; o quadro comporta 6.`);
  return { titulo: cena.titulo, itens: itens.slice(0, 6) };
}

// ---------- tela da aplicacao ----------
function dadosTela(cena, telas, avisos, onde, indice) {
  const n = (cena.passos || []).filter((p) => p.print !== false).length;
  if (!cena.passos?.length) avisos.push(`${onde}: cena "tela" sem "passos".`);
  for (const [j, p] of (cena.passos || []).entries()) {
    if (['clicar', 'digitar', 'selecionar', 'passar'].includes(p.acao) && !p.alvo) avisos.push(`${onde} passo ${j + 1}: "${p.acao}" precisa de "alvo".`);
    if (p.acao === 'digitar' && /senha|password|token/i.test(`${p.alvo} ${p.nota || ''}`) && !/^\$[A-Z0-9_]+$/i.test(String(p.valor || ''))) {
      avisos.push(`${onde} passo ${j + 1}: senha escrita no roteiro. Use "valor": "$NOME_DA_VARIAVEL" e defina a variavel de ambiente.`);
    }
  }
  if (n > 6) avisos.push(`${onde}: ${n} passos com print; o quadro comporta 6 notas. Divida em duas cenas.`);
  const cap = telas?.cenas?.[indice];
  if (!cap) { avisos.push(`${onde}: tela ainda nao capturada. Rode: node bin/arq.mjs capturar`); return { titulo: cena.titulo, dispositivo: cena.dispositivo === 'celular' ? 'celular' : 'desktop', largura: 1440, altura: 900, passos: [] }; }
  return { titulo: cena.titulo, endereco: cena.endereco ?? '', ...cap, passos: cap.passos.map((p) => ({ ...p, antes: p.antes && `/video/${p.antes}`, depois: `/video/${p.depois}` })) };
}

export function prepararDados(cena, mapa, avisos, indice, { telas } = {}) {
  const onde = `cena ${indice + 1} (${cena.id || cena.tipo})`;
  switch (cena.tipo) {
    case 'abertura': return { selo: cena.selo || 'Arquitetura', titulo: cena.titulo, subtitulo: cena.subtitulo || '' };
    case 'problema': return { titulo: cena.titulo, itens: (cena.itens || []).slice(0, 4).map((i) => (typeof i === 'string' ? { texto: i } : i)) };
    case 'mapa-pastas': return dadosMapaPastas(cena, mapa, avisos, onde);
    case 'camadas': return dadosCamadas(cena, mapa, avisos, onde);
    case 'dependencias': return dadosDependencias(cena, mapa, avisos, onde);
    case 'fluxo': return dadosFluxo(cena, mapa, avisos, onde);
    case 'codigo': return dadosCodigo(cena, mapa, avisos, onde);
    case 'decisao': return { titulo: cena.titulo, escolha: cena.escolha, motivo: cena.motivo || '', alternativas: (cena.alternativas || []).slice(0, 3) };
    case 'onde-mexer': return dadosOndeMexer(cena, mapa, avisos, onde);
    case 'tela': return dadosTela(cena, telas, avisos, onde, indice);
    case 'encerramento': return { titulo: cena.titulo, chamada: cena.chamada || '', resumo: (cena.resumo || []).slice(0, 4) };
    default: avisos.push(`${onde}: tipo "${cena.tipo}" desconhecido (use ${TIPOS.join(', ')}).`); return {};
  }
}
