import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { RAIZ } from '../src/util/base.mjs';
import { mapear } from '../src/analise/mapear.mjs';
import { redigir, varrer, arquivoSensivel, MARCADOR } from '../src/analise/segredos.mjs';
import { declaracoes, extrairImportacoes, papelDe } from '../src/analise/linguagens.mjs';

const EXEMPLO = path.join(RAIZ, 'exemplos', 'mini-funcionalidade');

test('mapear reconhece arquivos, papeis e camadas do exemplo', () => {
  const m = mapear(EXEMPLO);
  assert.equal(m.arquivos['pedidos/services/pedido.service.ts'].papel, 'serviço');
  assert.equal(m.arquivos['pedidos/data/pedido.repository.ts'].camada, 'Dados');
  assert.equal(m.arquivos['api/pedidos/models.py'].papel, 'modelo');
  assert.equal(m.arquivos['pedidos/pedido.service.spec.ts'].camada, 'Testes');
});

test('mapear resolve importacoes relativas (TS) e de pacote (Python)', () => {
  const m = mapear(EXEMPLO);
  const tem = (de, para) => m.arestas.some(([a, b]) => a === de && b === para);
  assert.ok(tem('pedidos/services/pedido.service.ts', 'pedidos/data/pedido.repository.ts'));
  assert.ok(tem('pedidos/components/pedido-form.component.ts', 'pedidos/services/pedido.service.ts'));
  assert.ok(tem('api/pedidos/service.py', 'api/pedidos/repository.py'));
  assert.ok(m.externas['@angular/core'] > 0);
  assert.ok(m.raizes.includes('pedidos/pedidos.module.ts'));
});

test('mapear nao le arquivos sensiveis e nao guarda valores de segredos', () => {
  const m = mapear(EXEMPLO);
  assert.equal(m.arquivos['pedidos/.env'].sensivel, true);
  assert.equal(m.arquivos['pedidos/.env'].linhas, 0);
  const json = JSON.stringify(m);
  for (const valor of ['ghp_EXEMPLO', 'ficticio-chave', 'suporte.interno@', 'ficticio-nao-use', 'abc123']) {
    assert.ok(!json.includes(valor), `o mapa nao deve conter "${valor}"`);
  }
  assert.ok(m.alertas.some((a) => a.arquivo === 'pedidos/config/api.config.ts'));
});

test('declaracoes extrai classe e metodos com faixa de linhas', () => {
  const m = mapear(EXEMPLO);
  const d = m.arquivos['pedidos/services/pedido.service.ts'].declaracoes;
  const criar = d.find((x) => x.nome === 'criar');
  assert.equal(criar.pai, 'PedidoService');
  assert.equal(criar.linhas[0], 18);
  assert.equal(criar.linhas[1], 24);
});

test('redigir oculta segredos de varios formatos sem tocar no codigo comum', () => {
  const { texto, achados } = redigir([
    "const token = 'ghp_EXEMPLOEXEMPLOEXEMPLOEXEMPLOEXEMPLO12';",
    "password: 'minha-senha-123',",
    "const url = 'postgres://admin:segredo@db.local/app';",
    "const contato = 'dev@empresa.com.br';",
    'const total = soma(a, b);',
  ].join('\n'));
  assert.ok(!/ghp_|minha-senha|admin:segredo|dev@empresa/.test(texto));
  assert.ok(texto.includes(MARCADOR));
  assert.ok(texto.includes('const total = soma(a, b);'));
  assert.ok(achados.length >= 4);
});

test('varrer nao acusa decoradores e pacotes com arroba', () => {
  assert.equal(varrer("import { Injectable } from '@angular/core';\n@Component({})").length, 0);
});

test('arquivoSensivel pega .env mas libera modelos de exemplo', () => {
  assert.ok(arquivoSensivel('app/.env'));
  assert.ok(arquivoSensivel('chaves/servidor.pem'));
  assert.ok(!arquivoSensivel('app/.env.example'));
  assert.ok(!arquivoSensivel('src/environment.ts'));
});

test('importacoes de Java, C# e Go', () => {
  assert.deepEqual(extrairImportacoes('java', 'import com.acme.pedido.PedidoService;\nimport static org.junit.Assert.*;').map((i) => i.espec), ['com.acme.pedido.PedidoService', 'org.junit.Assert']);
  assert.deepEqual(extrairImportacoes('cs', 'using System;\nusing Acme.Pedidos;').map((i) => i.espec), ['System', 'Acme.Pedidos']);
  assert.deepEqual(extrairImportacoes('go', 'import (\n  "fmt"\n  "acme/pedidos/repo"\n)').map((i) => i.espec), ['fmt', 'acme/pedidos/repo']);
});

test('papelDe usa convencoes de nome', () => {
  assert.equal(papelDe('src/app/pedido.controller.ts', 'ts'), 'controlador');
  assert.equal(papelDe('src/main/java/PedidoRepository.java', 'java'), 'repositório');
  assert.equal(papelDe('src/hooks/usePedidos.ts', 'ts'), 'hook');
  assert.equal(declaracoes('py', 'class A:\n    def f(self):\n        pass\n').length, 2);
});

test('declaracoes reconhece export async function, inclusive com parametros desestruturados', () => {
  const fonte = [
    'export async function a(x) {',
    '  return x;',
    '}',
    '',
    'export async function b(dir, { fps = 30, escala } = {}) {',
    '  const n = { um: 1 };',
    '  return n;',
    '}',
    '',
  ].join('\n');
  const d = declaracoes('js', fonte);
  assert.deepEqual(d.map((x) => [x.nome, x.linhas[0], x.linhas[1]]), [['a', 1, 3], ['b', 5, 8]]);
});
