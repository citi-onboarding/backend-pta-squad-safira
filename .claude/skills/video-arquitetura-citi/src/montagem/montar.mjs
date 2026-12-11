// Montagem final: junta imagem e narracao, gera legendas .srt, capa e a folha de conferencia.
import fs from 'node:fs';
import path from 'node:path';
import { caminhosVideo, executar, ffmpeg, lerJson, log } from '../util/base.mjs';
import { construirPlano } from '../render/plano.mjs';
import { abrirSessao, renderizarCapa, verificarLayout } from '../render/renderizar.mjs';
import { formatarSrt, linhaDoTempo } from '../roteiro/tempo.mjs';
import { semVoz } from '../voz/narrar.mjs';

const slug = (s) => String(s || 'video').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'video';

export function nomeDeSaida(dir) {
  const c = caminhosVideo(dir);
  const r = lerJson(c.roteiro);
  return slug(r.nome || r.funcionalidade || r.titulo || path.basename(dir));
}

function duracaoDe(arquivo) {
  const r = executar(ffmpeg(), ['-i', arquivo]);
  const m = (r.erro || '').match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

export async function montar(dir) {
  const c = caminhosVideo(dir);
  const ff = ffmpeg();
  if (!ff) throw new Error('ffmpeg nao encontrado.');
  if (!fs.existsSync(c.mudo)) throw new Error('video-mudo.mp4 nao existe. Rode "renderizar" antes.');
  const roteiro = lerJson(c.roteiro);
  const mudo = semVoz(roteiro);
  if (!mudo && !fs.existsSync(c.narracao)) throw new Error('narracao.wav nao existe. Rode "narrar" antes.');
  if (mudo && !fs.existsSync(c.tempos)) throw new Error('tempos.json nao existe. Rode "narrar" antes (sem voz ele so calcula os tempos).');
  const tempos = lerJson(c.tempos);
  const nome = nomeDeSaida(dir);
  const mp4 = path.join(c.saida, `${nome}.mp4`);
  const srt = path.join(c.saida, `${nome}.srt`);

  const musica = roteiro.musica && roteiro.musica.arquivo ? roteiro.musica : null;
  if (musica && !fs.existsSync(musica.arquivo)) throw new Error(`Arquivo de musica nao existe: ${musica.arquivo}`);
  const args = ['-y', '-loglevel', 'error', '-i', c.mudo];
  let filtro;
  if (mudo) {
    // sem narracao: so a musica, ou uma faixa silenciosa para manter o MP4 compativel com qualquer player
    if (musica) {
      args.push('-stream_loop', '-1', '-i', musica.arquivo);
      filtro = `[1:a]volume=${musica.volume ?? 0.28}[voz]`;
    } else {
      args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
      filtro = '[1:a]anull[voz]';
    }
  } else {
    args.push('-i', c.narracao);
    filtro = '[1:a]loudnorm=I=-16:TP=-1.5:LRA=11[voz]';
    if (musica) {
      args.push('-stream_loop', '-1', '-i', musica.arquivo);
      const vol = musica.volume ?? 0.28;
      filtro = `[1:a]loudnorm=I=-16:TP=-1.5:LRA=11,asplit=2[voz][chave];[2:a]volume=${vol}[m];[m][chave]sidechaincompress=threshold=0.04:ratio=9:attack=25:release=450[md];[voz][md]amix=inputs=2:duration=first:normalize=0[voz]`;
    }
  }
  const total = lerJson(c.plano).total;
  filtro += `;[voz]afade=t=out:st=${Math.max(0, total - 1.2).toFixed(2)}:d=1.2[a]`;
  args.push('-filter_complex', filtro, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-ar', '48000', '-b:a', '192k', '-shortest', '-movflags', '+faststart', mp4);
  const r = executar(ff, args);
  if (r.codigo !== 0 || !fs.existsSync(mp4)) throw new Error(`ffmpeg falhou na montagem: ${r.erro.slice(-500)}`);

  const roteiroTempo = linhaDoTempo(roteiro, tempos);
  fs.writeFileSync(srt, formatarSrt(roteiroTempo), 'utf8');

  // capa
  const png = await renderizarCapa(dir);
  const capaPng = path.join(c.saida, `${nome}-capa.png`);
  const capaJpg = path.join(c.saida, `${nome}-capa.jpg`);
  fs.copyFileSync(png, capaPng);
  executar(ff, ['-y', '-loglevel', 'error', '-i', capaPng, '-vf', 'scale=1280:720:flags=lanczos', '-q:v', '3', capaJpg]);
  fs.rmSync(png, { force: true });

  log.ok(`${path.basename(mp4)} (${(duracaoDe(mp4) || 0).toFixed(1)}s), ${path.basename(srt)}, capas PNG e JPG`);
  return { mp4, srt, capaPng, capaJpg };
}

// Folha de contatos (12 quadros) e checagens objetivas do resultado.
export async function conferir(dir) {
  const c = caminhosVideo(dir);
  const ff = ffmpeg();
  const nome = nomeDeSaida(dir);
  const mp4 = path.join(c.saida, `${nome}.mp4`);
  const alvo = fs.existsSync(mp4) ? mp4 : c.mudo;
  if (!fs.existsSync(alvo)) throw new Error('Nenhum video para conferir. Rode "renderizar" e "montar".');
  fs.mkdirSync(c.verificacao, { recursive: true });
  const dur = duracaoDe(alvo) || 60;
  const folha = path.join(c.verificacao, 'folha.png');
  const r = executar(ff, ['-y', '-loglevel', 'error', '-i', alvo, '-vf', `fps=${(12 / dur).toFixed(5)},scale=640:360,tile=4x3:padding=8:color=0x0a0a0a`, '-frames:v', '1', folha]);
  if (r.codigo !== 0) throw new Error(`folha de contatos falhou: ${r.erro.slice(-300)}`);

  const plano = construirPlano(dir);
  const problemas = [];
  const sessao = await abrirSessao(plano, { escala: 0.5 });
  try { problemas.push(...(await verificarLayout(sessao, plano))); } finally { await sessao.fechar(); }

  const esperado = plano.total;
  const diferenca = Math.abs(dur - esperado);
  if (diferenca > 1.0) problemas.push(`duracao do arquivo (${dur.toFixed(1)}s) difere do plano (${esperado.toFixed(1)}s) em ${diferenca.toFixed(1)}s`);
  if (plano.estimado) problemas.push('a linha do tempo usa duracoes estimadas: rode "narrar" antes de renderizar o video final');
  for (const a of plano.avisos) problemas.push(a);

  log.ok(`folha de contatos: ${folha}`);
  if (problemas.length) { log.aviso(`${problemas.length} ponto(s) para revisar:`); problemas.forEach((p) => console.log(`    - ${p}`)); } else log.ok('nenhum problema de layout ou duracao');
  return { folha, problemas, duracao: dur };
}
