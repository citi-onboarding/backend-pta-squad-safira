// Servidor HTTP local (so em 127.0.0.1) que entrega a pagina, o tema, o plano e os ativos da skill.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ } from '../util/base.mjs';
import { variaveisCss } from '../tema/tema.mjs';

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.png': 'image/png',
};
const PERMITIDAS = ['src', 'ativos'].map((p) => path.join(RAIZ, p) + path.sep);

// pastaSaida: prints da aplicacao (cenas "tela"), servidos em /video/.
export function servir({ tema, pastaSaida }) {
  const css = variaveisCss(tema);
  const servidor = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    const enviar = (corpo, tipo, status = 200) => { res.writeHead(status, { 'Content-Type': tipo, 'Cache-Control': 'no-store' }); res.end(corpo); };
    if (url === '/') return enviar(fs.readFileSync(path.join(RAIZ, 'src', 'render', 'cliente', 'pagina.html')), TIPOS['.html']);
    if (url === '/tema.css') return enviar(css, TIPOS['.css']);
    if (url === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (url.startsWith('/video/') && pastaSaida) {
      const arq = path.resolve(pastaSaida, '.' + url.slice('/video'.length));
      if (!arq.startsWith(path.join(pastaSaida, 'telas') + path.sep) || !fs.existsSync(arq)) return enviar('nao encontrado', 'text/plain', 404);
      return enviar(fs.readFileSync(arq), TIPOS[path.extname(arq).toLowerCase()] || 'application/octet-stream');
    }
    const alvo = path.resolve(RAIZ, '.' + url);
    if (!PERMITIDAS.some((p) => alvo.startsWith(p)) || !fs.existsSync(alvo) || !fs.statSync(alvo).isFile()) return enviar('nao encontrado', 'text/plain', 404);
    return enviar(fs.readFileSync(alvo), TIPOS[path.extname(alvo).toLowerCase()] || 'application/octet-stream');
  });
  return new Promise((resolve, reject) => {
    servidor.on('error', reject);
    servidor.listen(0, '127.0.0.1', () => {
      const { port } = servidor.address();
      resolve({ url: `http://127.0.0.1:${port}/`, fechar: () => new Promise((r) => servidor.close(() => r())) });
    });
  });
}
