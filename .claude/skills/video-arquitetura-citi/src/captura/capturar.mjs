// Captura a aplicacao real para as cenas "tela": executa os passos do roteiro num Chromium sem janela
// e guarda um print antes e depois de cada passo, com a caixa do elemento tocado (para o cursor animado).
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { caminhosVideo, gravarJson, lerJson, log } from '../util/base.mjs';
import { acharNavegador } from '../util/navegador.mjs';

export const ACOES = ['abrir', 'clicar', 'digitar', 'selecionar', 'tecla', 'rolar', 'esperar', 'passar'];
const PEDEM_ALVO = ['clicar', 'digitar', 'selecionar', 'passar'];

export const DISPOSITIVOS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 },
  celular: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};

export const telasDoRoteiro = (roteiro) => roteiro.cenas.map((c, i) => ({ c, i })).filter((x) => x.c.tipo === 'tela');

// "$NOME" vira o valor da variavel de ambiente NOME: senhas e logins nunca ficam no roteiro.
function resolverValor(valor, onde) {
  const v = String(valor ?? '');
  const m = v.match(/^\$([A-Z0-9_]+)$/i);
  if (!m) return { texto: v, secreto: false };
  if (process.env[m[1]] === undefined) throw new Error(`${onde}: variavel de ambiente ${m[1]} nao definida.`);
  return { texto: process.env[m[1]], secreto: true };
}

const local = (url) => /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i.test(url);

export async function capturar(dir) {
  const c = caminhosVideo(dir);
  const roteiro = lerJson(c.roteiro);
  const telas = telasDoRoteiro(roteiro);
  if (!telas.length) { log.info('Nenhuma cena "tela" no roteiro: nada a capturar.'); return null; }
  const caminho = acharNavegador();
  if (!caminho) throw new Error('Nenhum navegador Chromium encontrado (Chrome, Edge ou Brave). Defina CITI_ARQ_NAVEGADOR.');

  const base = roteiro.app?.url || '';
  const ocultarGeral = roteiro.app?.ocultar || [];
  const pasta = path.join(c.saida, 'telas');
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta, { recursive: true });

  const navegador = await chromium.launch({ executablePath: caminho, headless: true, args: ['--hide-scrollbars', '--force-color-profile=srgb', '--no-first-run'] });
  const contextos = {}; // um por dispositivo: o login feito numa cena vale para as seguintes
  const saida = { cenas: {} };
  try {
    for (const { c: cena, i } of telas) {
      const onde = `cena ${i + 1} (${cena.id || 'tela'})`;
      const disp = cena.dispositivo === 'celular' ? 'celular' : 'desktop';
      if (!contextos[disp]) {
        const ctx = await navegador.newContext({ ...DISPOSITIVOS[disp], locale: 'pt-BR', timezoneId: 'America/Recife', colorScheme: roteiro.app?.tema === 'escuro' ? 'dark' : 'light' });
        contextos[disp] = { ctx, pagina: await ctx.newPage() };
      }
      const { pagina } = contextos[disp];
      const secretos = [];
      const mascaras = () => [pagina.locator('input[type=password]'), ...[...ocultarGeral, ...(cena.ocultar || [])].map((s) => pagina.locator(s)), ...secretos];
      const foto = async (nome) => {
        const arq = path.join(pasta, nome);
        await pagina.screenshot({ path: arq, animations: 'disabled', caret: 'hide', mask: mascaras(), maskColor: '#2a2a2a' });
        return `telas/${nome}`;
      };
      const registro = { dispositivo: disp, largura: DISPOSITIVOS[disp].viewport.width, altura: DISPOSITIVOS[disp].viewport.height, passos: [] };
      process.stdout.write(`  ${onde}: `);

      for (const [j, passo] of (cena.passos || []).entries()) {
        const ondeP = `${onde} passo ${j + 1}`;
        if (!ACOES.includes(passo.acao)) throw new Error(`${ondeP}: acao "${passo.acao}" invalida. Use: ${ACOES.join(', ')}.`);
        let alvo = null;
        let caixa = null;
        let antes = null;
        if (passo.alvo) {
          alvo = pagina.locator(passo.alvo).first();
          try { await alvo.waitFor({ state: 'visible', timeout: passo.timeout || 15000 }); } catch { throw new Error(`${ondeP}: elemento "${passo.alvo}" nao apareceu em ${pagina.url()}.`); }
          await alvo.scrollIntoViewIfNeeded().catch(() => {});
          const b = await alvo.boundingBox();
          if (b) caixa = { x: b.x, y: b.y, w: b.width, h: b.height };
          if (passo.print !== false) antes = await foto(`${i + 1}-${j + 1}-antes.png`);
        }
        switch (passo.acao) {
          case 'abrir': {
            const url = new URL(passo.url || cena.url || '/', base || undefined).toString();
            if (!local(url) && (cena.passos || []).some((p) => ['clicar', 'digitar', 'selecionar'].includes(p.acao))) log.aviso(`${ondeP}: ${url} nao e local. Cliques e formularios criam dados reais: prefira o ambiente local ou de homologacao.`);
            await pagina.goto(url, { waitUntil: 'load', timeout: passo.timeout || 30000 });
            break;
          }
          case 'clicar': await alvo.click(); break;
          case 'passar': await alvo.hover(); break;
          case 'digitar': {
            const v = resolverValor(passo.valor, ondeP);
            if (v.secreto) secretos.push(alvo);
            await alvo.fill(v.texto);
            break;
          }
          case 'selecionar': await alvo.selectOption(resolverValor(passo.valor, ondeP).texto); break;
          case 'tecla': await (alvo || pagina.keyboard).press(String(passo.valor || 'Enter')); break;
          case 'rolar': if (!alvo) await pagina.mouse.wheel(0, Number(passo.y ?? 600)); break;
          case 'esperar': if (passo.texto) await pagina.getByText(passo.texto).first().waitFor({ timeout: passo.timeout || 15000 }); break;
        }
        await pagina.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        await pagina.waitForTimeout(passo.espera ?? 700);
        if (passo.print === false) { process.stdout.write('-'); continue; }
        const depois = await foto(`${i + 1}-${j + 1}-depois.png`);
        registro.passos.push({ acao: passo.acao, nota: passo.nota || '', quando: passo.quando, antes, depois, caixa, url: new URL(pagina.url()).pathname });
        process.stdout.write('.');
      }
      process.stdout.write(` ${registro.passos.length} print(s)\n`);
      saida.cenas[i] = registro;
    }
  } finally {
    await navegador.close().catch(() => {});
  }
  gravarJson(path.join(pasta, 'telas.json'), saida);
  log.ok(`capturas em ${pasta}`);
  return saida;
}
