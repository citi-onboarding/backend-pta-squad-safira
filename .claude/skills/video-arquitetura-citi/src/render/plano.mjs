// Monta o plano final do video: roteiro + mapa + tempos da narracao + dados de cada cena.
import fs from 'node:fs';
import { caminhosVideo, gravarJson, lerJson } from '../util/base.mjs';
import { carregarTema } from '../tema/tema.mjs';
import { linhaDoTempo } from '../roteiro/tempo.mjs';
import { CAPITULO_PADRAO, prepararDados } from '../roteiro/dados-cena.mjs';

export function carregarVideo(dir) {
  const c = caminhosVideo(dir);
  if (!fs.existsSync(c.roteiro)) throw new Error(`roteiro.json nao encontrado em ${dir}`);
  const roteiro = lerJson(c.roteiro);
  const mapa = fs.existsSync(c.mapa) ? lerJson(c.mapa) : null;
  const tempos = fs.existsSync(c.tempos) ? lerJson(c.tempos) : null;
  const telas = fs.existsSync(c.telas) ? lerJson(c.telas) : null;
  return { c, roteiro, mapa, tempos, telas };
}

export function construirPlano(dir, { exigirVoz = false } = {}) {
  const { c, roteiro, mapa, tempos, telas } = carregarVideo(dir);
  if (exigirVoz && !tempos) throw new Error('Narracao ainda nao gerada. Rode: node bin/arq.mjs narrar');
  const tema = carregarTema(roteiro.tema);
  const avisos = [];
  const linha = linhaDoTempo(roteiro, tempos);
  const mapaVazio = { arquivos: {}, arestas: [], hubs: [], externas: {}, raiz: '' };
  const cenas = roteiro.cenas.map((cena, i) => {
    const t = linha.cenas[i];
    const dados = prepararDados(cena, mapa || mapaVazio, avisos, i, { telas });
    return {
      ...t,
      capitulo: cena.capitulo ?? CAPITULO_PADRAO[cena.tipo] ?? '',
      dados,
    };
  });
  if (!mapa && roteiro.cenas.some((c2) => ['mapa-pastas', 'camadas', 'dependencias', 'codigo'].includes(c2.tipo))) {
    avisos.push('mapa.json ausente: rode "mapear" antes (cenas de pastas, camadas, dependencias e codigo dependem dele).');
  }
  const plano = {
    titulo: roteiro.funcionalidade || roteiro.titulo || '',
    marca: tema.marca,
    tema,
    total: linha.total,
    estimado: linha.estimado,
    legendas: roteiro.legendas !== false,
    pastaSaida: c.saida,
    cenas,
    avisos,
  };
  fs.mkdirSync(c.saida, { recursive: true });
  gravarJson(c.plano, plano);
  return plano;
}
