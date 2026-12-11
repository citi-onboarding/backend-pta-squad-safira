import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RAIZ, gravarJson } from '../src/util/base.mjs';
import { mapear } from '../src/analise/mapear.mjs';
import { dividirFrases, textoFalado } from '../src/roteiro/frases.mjs';
import { formatarSrt, linhaDoTempo } from '../src/roteiro/tempo.mjs';
import { prepararDados } from '../src/roteiro/dados-cena.mjs';
import { validarRoteiro } from '../src/roteiro/validar.mjs';
import { narrar } from '../src/voz/narrar.mjs';
import { construirPlano } from '../src/render/plano.mjs';

const EXEMPLO = path.join(RAIZ, 'exemplos', 'mini-funcionalidade');
const roteiro = JSON.parse(fs.readFileSync(path.join(RAIZ, 'exemplos', 'roteiro-exemplo.json'), 'utf8'));

function pastaTemporaria(rot = roteiro) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arq-teste-'));
  gravarJson(path.join(dir, 'mapa.json'), mapear(EXEMPLO));
  gravarJson(path.join(dir, 'roteiro.json'), rot);
  return dir;
}

test('dividirFrases separa por pontuacao e preserva abreviacoes', () => {
  assert.deepEqual(dividirFrases('Primeira frase. Segunda frase! Terceira?'), ['Primeira frase.', 'Segunda frase!', 'Terceira?']);
  assert.equal(dividirFrases('O Dr. Silva revisou o codigo. Tudo certo.').length, 2);
  assert.deepEqual(dividirFrases(''), []);
});

test('textoFalado aplica glossario e pronuncia propria sem alterar outras palavras', () => {
  assert.equal(textoFalado('A API usa DTO.'), 'A á pê í usa dê tê ó.');
  assert.equal(textoFalado('O Observable emite.', { Observable: 'obzérvabol' }), 'O obzérvabol emite.');
  assert.equal(textoFalado('APIs e capital'), 'á pê ís e capital');
});

test('linhaDoTempo soma entrada, frases, pausas e saida; SRT e monotono', () => {
  const r = { cenas: [{ tipo: 'abertura', fala: 'Uma frase. Outra frase aqui.' }, { tipo: 'encerramento', fala: 'Fim de tudo.' }] };
  const tempos = { cenas: [{ frases: [{ duracao: 2, arquivo: 'a' }, { duracao: 3, arquivo: 'b' }] }, { frases: [{ duracao: 1.5, arquivo: 'c' }] }] };
  const l = linhaDoTempo(r, tempos);
  assert.equal(l.estimado, false);
  assert.equal(l.cenas[0].inicio, 0);
  assert.equal(l.cenas[1].inicio, l.cenas[0].fim);
  assert.ok(l.cenas[0].frases[1].ini > l.cenas[0].frases[0].fim);
  const srt = formatarSrt(l).split('\n\n').filter(Boolean);
  assert.equal(srt.length, 3);
  assert.match(srt[0], /^1\n00:00:01,000 --> /);
  assert.equal(linhaDoTempo(r, null).estimado, true);
});

test('cena de codigo exibe o texto real do arquivo e oculta segredos', () => {
  const mapa = mapear(EXEMPLO);
  const avisos = [];
  const d = prepararDados({ tipo: 'codigo', arquivo: 'pedidos/config/api.config.ts', linhas: [1, 7] }, mapa, avisos, 0);
  const texto = d.linhasTexto.join('\n');
  assert.ok(texto.includes('export const API'));
  assert.ok(texto.includes('[oculto]'));
  for (const v of ['ghp_EXEMPLO', 'ficticio-chave', 'suporte.interno@']) assert.ok(!texto.includes(v), v);
  assert.ok(d.redigidas >= 3);
});

test('cena de codigo por simbolo resolve a faixa e remove a indentacao comum', () => {
  const mapa = mapear(EXEMPLO);
  const avisos = [];
  const d = prepararDados({ tipo: 'codigo', arquivo: 'pedidos/services/pedido.service.ts', simbolo: 'PedidoService.criar' }, mapa, avisos, 0);
  assert.equal(d.inicio, 18);
  assert.ok(d.linhasTexto[0].startsWith('criar('));
  assert.deepEqual(avisos, []);
});

test('arquivo sensivel nunca vira cena de codigo', () => {
  const mapa = mapear(EXEMPLO);
  const avisos = [];
  const d = prepararDados({ tipo: 'codigo', arquivo: 'pedidos/.env' }, mapa, avisos, 0);
  assert.ok(d.erro);
  assert.equal(d.linhasTexto.length, 0);
  assert.ok(avisos.some((a) => /sensivel/.test(a)));
});

test('mapa-pastas nao exibe arquivos sensiveis', () => {
  const mapa = mapear(EXEMPLO);
  const d = prepararDados({ tipo: 'mapa-pastas', raiz: 'pedidos', profundidade: 2, maxLinhas: 20 }, mapa, [], 0);
  assert.ok(!d.linhas.some((l) => l.nome === '.env'));
});

test('validarRoteiro aceita o exemplo e acusa tipo invalido, informalidade e travessao', () => {
  const dir = pastaTemporaria();
  const ok = validarRoteiro(dir);
  assert.deepEqual(ok.erros, []);
  const ruim = structuredClone(roteiro);
  ruim.cenas[1].tipo = 'inexistente';
  ruim.cenas[0].fala = 'A gente vai ver o código — rapidinho. Pra começar, olhe a pasta.';
  const r = validarRoteiro(pastaTemporaria(ruim));
  assert.ok(r.erros.some((e) => /tipo "inexistente"/.test(e)));
  assert.ok(r.avisos.some((a) => /informal/.test(a)));
  assert.ok(r.avisos.some((a) => /travessao/.test(a)));
});

test('arquivo inexistente no roteiro gera aviso', () => {
  const rot = structuredClone(roteiro);
  rot.cenas.find((c) => c.tipo === 'codigo').arquivo = 'pedidos/nao-existe.ts';
  const r = validarRoteiro(pastaTemporaria(rot));
  assert.ok(r.avisos.some((a) => /nao existe no mapa/.test(a)));
});

test('sem voz: narrar calcula os tempos sem Piper e o plano deixa de ser estimado', async () => {
  const dir = pastaTemporaria({ ...structuredClone(roteiro), voz: false });
  const t = await narrar(dir);
  assert.equal(t.semVoz, true);
  assert.equal(t.cenas.length, roteiro.cenas.length);
  assert.ok(t.cenas.flatMap((c) => c.frases).every((f) => f.duracao > 0 && !f.arquivo));
  assert.equal(fs.existsSync(path.join(dir, 'saida', 'narracao.wav')), false);
  assert.equal(construirPlano(dir).estimado, false);
});

test('sem voz e sem legendas gera aviso', () => {
  const r = validarRoteiro(pastaTemporaria({ ...structuredClone(roteiro), voz: false, legendas: false }));
  assert.ok(r.avisos.some((a) => /sem nenhuma explicacao/.test(a)));
});

test('cena tela: avisa captura pendente, alvo ausente e senha escrita no roteiro', () => {
  const avisos = [];
  const cena = { tipo: 'tela', passos: [{ acao: 'abrir', url: '/' }, { acao: 'clicar' }, { acao: 'digitar', alvo: '#senha', valor: '123456' }] };
  const d = prepararDados(cena, { arquivos: {} }, avisos, 1);
  assert.deepEqual(d.passos, []);
  assert.ok(avisos.some((a) => /nao capturada/.test(a)));
  assert.ok(avisos.some((a) => /precisa de "alvo"/.test(a)));
  assert.ok(avisos.some((a) => /senha escrita no roteiro/.test(a)));
  const ok = [];
  prepararDados({ ...cena, passos: [{ acao: 'digitar', alvo: '#senha', valor: '$SENHA' }] }, { arquivos: {} }, ok, 1);
  assert.ok(!ok.some((a) => /senha escrita/.test(a)));
});

test('cena tela: usa os prints capturados servidos em /video/', () => {
  const telas = { cenas: { 1: { dispositivo: 'celular', largura: 390, altura: 844, passos: [{ acao: 'clicar', antes: 'telas/2-1-antes.png', depois: 'telas/2-1-depois.png', caixa: { x: 1, y: 2, w: 3, h: 4 } }] } } };
  const d = prepararDados({ tipo: 'tela', passos: [{ acao: 'clicar', alvo: 'button' }] }, { arquivos: {} }, [], 1, { telas });
  assert.equal(d.dispositivo, 'celular');
  assert.equal(d.passos[0].antes, '/video/telas/2-1-antes.png');
});
