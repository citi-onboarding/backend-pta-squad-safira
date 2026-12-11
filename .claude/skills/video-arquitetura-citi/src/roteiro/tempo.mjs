// Linha do tempo do video: quando cada cena e cada frase comeca e termina.
import { dividirFrases } from './frases.mjs';

export const PAUSA_ENTRE_FRASES = 0.32;
export const ENTRADA_CENA = 0.7;
export const SAIDA_CENA = 0.9;
export const DURACAO_SEM_FALA = 5;
const CARACTERES_POR_SEGUNDO = 14.5; // estimativa quando ainda nao ha audio

export const estimarDuracao = (texto) => Math.max(1.2, texto.length / CARACTERES_POR_SEGUNDO);

// tempos: saida de narrar() ou null. Devolve { total, estimado, cenas }.
export function linhaDoTempo(roteiro, tempos) {
  let cursor = 0;
  let estimado = false;
  const cenas = [];
  roteiro.cenas.forEach((cena, i) => {
    const frasesTexto = dividirFrases(cena.fala);
    const medidas = tempos?.cenas?.[i];
    const entrada = i === 0 ? 1.0 : ENTRADA_CENA;
    const saida = i === roteiro.cenas.length - 1 ? 1.6 : SAIDA_CENA;
    let t = entrada;
    const frases = frasesTexto.map((texto, j) => {
      let dur = medidas?.frases?.[j]?.duracao;
      if (dur === undefined) { dur = estimarDuracao(texto); estimado = true; }
      const f = { texto, ini: t, fim: t + dur, arquivo: medidas?.frases?.[j]?.arquivo };
      t += dur + (j < frasesTexto.length - 1 ? PAUSA_ENTRE_FRASES : 0);
      return f;
    });
    const dur = frasesTexto.length ? t + saida : Math.max(cena.duracao || DURACAO_SEM_FALA, entrada + saida);
    cenas.push({ indice: i, id: cena.id || `cena-${i + 1}`, tipo: cena.tipo, inicio: cursor, fim: cursor + dur, dur, frases });
    cursor += dur;
  });
  return { total: cursor, estimado, cenas };
}

export function formatarSrt(linha) {
  const hhmmss = (s) => {
    const ms = Math.round(s * 1000);
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const seg = Math.floor((ms % 60000) / 1000);
    const r = ms % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(seg).padStart(2, '0')},${String(r).padStart(3, '0')}`;
  };
  let n = 1;
  const blocos = [];
  for (const c of linha.cenas) {
    for (const f of c.frases) {
      blocos.push(`${n++}\n${hhmmss(c.inicio + f.ini)} --> ${hhmmss(c.inicio + f.fim + 0.15)}\n${f.texto.replace(/\*\*/g, '')}\n`);
    }
  }
  return blocos.join('\n');
}
