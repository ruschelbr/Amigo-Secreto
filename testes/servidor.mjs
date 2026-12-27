// Servidor local: entrega public/ com os cabeçalhos do vercel.json e chama a mesma função
// que a Vercel chama em /api/sorteio.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GET, POST } from '../api/sorteio.js';

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
const { headers: regras } = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url)));

export const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  for (const { source, headers } of regras) {
    if (new RegExp(`^${source}$`).test(url.pathname)) for (const { key, value } of headers) res.setHeader(key, value);
  }
  if (url.pathname !== '/api/sorteio') {
    const caminho = url.pathname === '/' ? '/index.html' : url.pathname;
    try {
      const corpo = await readFile(new URL(`../public${caminho}`, import.meta.url)); // URL já resolve os ".."
      res.writeHead(200, { 'content-type': TIPOS[extname(caminho)] ?? 'application/octet-stream' });
      return res.end(corpo);
    } catch {
      return res.writeHead(404).end();
    }
  }
  const partes = [];
  for await (const parte of req) partes.push(parte);
  const pedido = new Request(url, {
    method: req.method,
    headers: req.headers,
    body: partes.length ? Buffer.concat(partes) : undefined,
  });
  const resposta = await (req.method === 'POST' ? POST : GET)(pedido);
  res.writeHead(resposta.status, Object.fromEntries(resposta.headers));
  res.end(await resposta.text());
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const porta = process.env.PORT ?? 3000;
  servidor.listen(porta, () => console.log(`No ar em http://localhost:${porta}`));
}
