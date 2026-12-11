// Narracao local com Piper: uma frase por arquivo, cache por conteudo, audio unico no fim.
import fs from 'node:fs';
import path from 'node:path';
import { CASA, MODELO_VOZ_PADRAO, RAIZ, caminhosVideo, ehWindows, gravarJson, hash, iniciar, log, lerJson } from '../util/base.mjs';
import { dividirFrases, textoFalado } from '../roteiro/frases.mjs';
import { estimarDuracao, linhaDoTempo, PAUSA_ENTRE_FRASES } from '../roteiro/tempo.mjs';
import { gravarWav, lerWav, silencio } from './wav.mjs';

export const pythonDaVoz = () => path.join(CASA, 'venv-voz', ehWindows ? 'Scripts/python.exe' : 'bin/python');
export const modeloDaVoz = (nome = MODELO_VOZ_PADRAO) => path.join(CASA, 'vozes', `${nome}.onnx`);

// "voz": false no roteiro: video sem narracao, guiado pelas legendas.
export const semVoz = (roteiro) => roteiro.voz === false;

export function vozInstalada(nome) {
  return fs.existsSync(pythonDaVoz()) && fs.existsSync(modeloDaVoz(nome));
}

function sintetizarLote(modelo, itens, voz) {
  return new Promise((resolve, reject) => {
    const proc = iniciar(pythonDaVoz(), ['-W', 'ignore', path.join(RAIZ, 'src', 'voz', 'sintetizar.py')], { stdio: ['pipe', 'pipe', 'pipe'] });
    let feitos = 0;
    let erro = '';
    let buffer = '';
    proc.stdout.on('data', (d) => {
      buffer += d.toString();
      const linhas = buffer.split('\n');
      buffer = linhas.pop();
      for (const l of linhas) if (l.trim()) { feitos++; process.stdout.write(`\r  voz: ${feitos}/${itens.length} frases`); }
    });
    proc.stderr.on('data', (d) => { erro += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (codigo) => {
      process.stdout.write('\n');
      if (codigo !== 0) reject(new Error(`Piper falhou (codigo ${codigo}): ${erro.split('\n').filter(Boolean).slice(-4).join(' | ')}`));
      else resolve();
    });
    proc.stdin.end(JSON.stringify({ modelo, escala: voz.escala, ruido: voz.ruido, ruido_largura: voz.ruidoLargura, itens }));
  });
}

export async function narrar(dir, { forcar = false } = {}) {
  const c = caminhosVideo(dir);
  const roteiro = lerJson(c.roteiro);
  if (semVoz(roteiro)) return temposSemVoz(dir, roteiro);
  const voz = {
    modelo: roteiro.voz?.modelo || MODELO_VOZ_PADRAO,
    // ritmo > 1 fala mais rapido; o Piper usa o inverso (length_scale)
    escala: 1 / (roteiro.voz?.ritmo || 1),
    ruido: roteiro.voz?.ruido ?? 0.55,
    ruidoLargura: roteiro.voz?.ruidoLargura ?? 0.4,
  };
  if (!vozInstalada(voz.modelo)) throw new Error('Voz nao instalada. Rode: node bin/arq.mjs preparar');
  fs.mkdirSync(c.audio, { recursive: true });

  const pendentes = [];
  const planos = roteiro.cenas.map((cena) =>
    dividirFrases(cena.fala).map((texto) => {
      const falado = textoFalado(texto, roteiro.pronuncia);
      const chave = hash(`${voz.modelo}|${voz.escala}|${voz.ruido}|${voz.ruidoLargura}|${falado}`);
      const arquivo = path.join(c.audio, `${chave}.wav`);
      if (forcar || !fs.existsSync(arquivo)) pendentes.push({ texto: falado, saida: arquivo });
      return { texto, falado, arquivo };
    }),
  );

  const unicos = [...new Map(pendentes.map((p) => [p.saida, p])).values()];
  if (unicos.length) {
    log.info(`Sintetizando ${unicos.length} frase(s) (${planos.flat().length - unicos.length} em cache)...`);
    await sintetizarLote(modeloDaVoz(voz.modelo), unicos, voz);
  } else {
    log.info('Narracao toda em cache.');
  }

  const tempos = { modelo: voz.modelo, taxa: 0, cenas: [] };
  for (const frases of planos) {
    tempos.cenas.push({
      frases: frases.map((f) => {
        const w = lerWav(f.arquivo);
        tempos.taxa = w.taxa;
        return { texto: f.texto, falado: f.falado, arquivo: path.relative(dir, f.arquivo).split(path.sep).join('/'), duracao: Number(w.duracao.toFixed(3)) };
      }),
    });
  }
  gravarJson(c.tempos, tempos);
  montarNarracao(dir, roteiro, tempos);
  return tempos;
}

// Sem voz: cada frase fica na tela o tempo de leitura da legenda; nao gera audio.
function temposSemVoz(dir, roteiro) {
  const c = caminhosVideo(dir);
  const tempos = {
    modelo: null,
    semVoz: true,
    taxa: 0,
    cenas: roteiro.cenas.map((cena) => ({
      frases: dividirFrases(cena.fala).map((texto) => ({ texto, duracao: Number(estimarDuracao(texto).toFixed(3)) })),
    })),
  };
  gravarJson(c.tempos, tempos);
  fs.rmSync(c.narracao, { force: true });
  log.info('Video sem voz: tempos calculados pela leitura das legendas.');
  return tempos;
}

// Junta frases, pausas e silencios de cena num unico WAV alinhado a linha do tempo.
export function montarNarracao(dir, roteiro, tempos) {
  const c = caminhosVideo(dir);
  const linha = linhaDoTempo(roteiro, tempos);
  const taxa = tempos.taxa;
  const partes = [];
  let posicao = 0; // em segundos de audio ja escritos
  for (const cena of linha.cenas) {
    for (const f of cena.frases) {
      const alvo = cena.inicio + f.ini;
      if (alvo > posicao) partes.push(silencio(alvo - posicao, taxa));
      const w = lerWav(path.join(dir, f.arquivo));
      partes.push(w.pcm);
      posicao = Math.max(alvo, posicao) + w.pcm.length / (taxa * 2);
    }
  }
  const falta = linha.total - posicao;
  if (falta > 0) partes.push(silencio(falta, taxa));
  gravarWav(c.narracao, Buffer.concat(partes), taxa);
  return linha;
}

export { PAUSA_ENTRE_FRASES };
