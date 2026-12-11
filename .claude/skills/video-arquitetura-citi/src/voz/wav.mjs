// Leitura e escrita de WAV PCM 16 bits mono, o suficiente para a narracao.
import fs from 'node:fs';

export function lerWav(arquivo) {
  const b = fs.readFileSync(arquivo);
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') throw new Error(`WAV invalido: ${arquivo}`);
  let pos = 12;
  let fmt = null;
  while (pos + 8 <= b.length) {
    const id = b.toString('latin1', pos, pos + 4);
    const tam = b.readUInt32LE(pos + 4);
    if (id === 'fmt ') fmt = { canais: b.readUInt16LE(pos + 10), taxa: b.readUInt32LE(pos + 12), bits: b.readUInt16LE(pos + 22) };
    if (id === 'data') {
      if (!fmt) throw new Error(`WAV sem fmt: ${arquivo}`);
      const fim = Math.min(pos + 8 + tam, b.length);
      const pcm = b.subarray(pos + 8, fim);
      return { ...fmt, pcm, duracao: pcm.length / (fmt.taxa * fmt.canais * (fmt.bits / 8)) };
    }
    pos += 8 + tam + (tam % 2);
  }
  throw new Error(`WAV sem dados: ${arquivo}`);
}

export const silencio = (seg, taxa) => Buffer.alloc(Math.round(seg * taxa) * 2);

export function gravarWav(arquivo, pcm, taxa) {
  const cab = Buffer.alloc(44);
  cab.write('RIFF', 0, 'latin1');
  cab.writeUInt32LE(36 + pcm.length, 4);
  cab.write('WAVE', 8, 'latin1');
  cab.write('fmt ', 12, 'latin1');
  cab.writeUInt32LE(16, 16);
  cab.writeUInt16LE(1, 20);
  cab.writeUInt16LE(1, 22);
  cab.writeUInt32LE(taxa, 24);
  cab.writeUInt32LE(taxa * 2, 28);
  cab.writeUInt16LE(2, 32);
  cab.writeUInt16LE(16, 34);
  cab.write('data', 36, 'latin1');
  cab.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(arquivo, Buffer.concat([cab, pcm]));
}
