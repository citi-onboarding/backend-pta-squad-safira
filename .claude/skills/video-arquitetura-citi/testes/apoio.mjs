// Apoio dos testes: o .env do exemplo nasce numa copia temporaria, porque repositorios
// ignoram .env no git e ele nao chegaria ao clone.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RAIZ } from '../src/util/base.mjs';

export const EXEMPLO = path.join(RAIZ, 'exemplos', 'mini-funcionalidade');

export function exemploComEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arq-env-'));
  fs.cpSync(EXEMPLO, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'pedidos', '.env'), 'DB_PASSWORD=ficticio-nao-use\nSEGREDO=abc123\n');
  return dir;
}
