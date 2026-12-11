// Localiza um navegador Chromium ja instalado (Chrome, Edge, Brave ou Chromium).
import fs from 'node:fs';
import { achar, configUsuario, ehWindows } from './base.mjs';

const CANDIDATOS = {
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  ],
  linux: [],
};

export function acharNavegador() {
  const manual = process.env.CITI_ARQ_NAVEGADOR || configUsuario().navegador;
  if (manual && fs.existsSync(manual)) return manual;
  for (const c of CANDIDATOS[process.platform] || []) if (fs.existsSync(c)) return c;
  if (!ehWindows) for (const n of ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) { const p = achar(n); if (p) return p; }
  return null;
}
