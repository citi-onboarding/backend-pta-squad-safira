// Deteccao e redacao de segredos e dados pessoais. Todo trecho de codigo que
// aparece no video passa por redigir(); o valor original nunca sai daqui.
export const MARCADOR = '[oculto]';

const NOME_SECRETO = '(?:password|passwd|pwd|senha|secret|segredo|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|client[_-]?secret|auth(?:orization)?|credential|bearer)';

const PADROES = [
  { tipo: 'chave privada', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
  { tipo: 'chave AWS', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { tipo: 'token GitHub', re: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g },
  { tipo: 'token Slack', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { tipo: 'JWT', re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { tipo: 'chave de API', re: /\b(?:sk|pk|rk)[-_](?:live|test)?[-_]?[A-Za-z0-9]{20,}\b/g },
  { tipo: 'chave Google', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { tipo: 'credencial em URL', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/'"]+:[^\s@/'"]+@[^\s'"`<>]+/gi },
  {
    tipo: 'atribuicao de segredo',
    re: new RegExp(`(\\b[A-Za-z0-9_.-]*${NOME_SECRETO}[A-Za-z0-9_.-]*["']?\\s*[:=]\\s*)(["'\`])([^"'\`\\n]{4,})\\2`, 'gi'),
    valor: true,
  },
  { tipo: 'e-mail', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g },
  { tipo: 'CPF', re: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g },
];

const ARQUIVO_SENSIVEL = /(^|[\\/])(\.env(\..*)?|.*\.(pem|key|p12|pfx|jks|keystore)|id_(rsa|dsa|ed25519|ecdsa)(\.pub)?|credentials?(\..*)?|.*secrets?\.(json|ya?ml|toml)|\.npmrc|\.pypirc|\.netrc)$/i;

export const arquivoSensivel = (caminho) => ARQUIVO_SENSIVEL.test(caminho) && !/\.(example|sample|template|dist)$/i.test(caminho);

const linhaDe = (texto, indice) => {
  let n = 1;
  for (let i = 0; i < indice && i < texto.length; i++) if (texto.charCodeAt(i) === 10) n++;
  return n;
};

// Devolve o texto sem segredos e a lista de achados (tipo e linha, sem o valor).
export function redigir(texto) {
  const achados = [];
  let saida = texto;
  for (const p of PADROES) {
    const base = saida;
    saida = saida.replace(p.re, (...a) => {
      const inteiro = a[0];
      const indice = a[a.length - 2];
      achados.push({ tipo: p.tipo, linha: linhaDe(base, indice) });
      if (p.valor) return `${a[1]}${a[2]}${MARCADOR}${a[2]}`;
      return MARCADOR;
    });
  }
  return { texto: saida, achados };
}

export function varrer(texto) {
  return redigir(texto).achados;
}
