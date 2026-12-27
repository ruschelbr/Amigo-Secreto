// Roda na Vercel antes de publicar (npm run build). O WhatsApp só mostra a capa do link
// se o endereço da imagem estiver completo, e ele só é conhecido lá.
import { readFile, writeFile } from 'node:fs/promises';

const dominio = process.env.VERCEL_PROJECT_PRODUCTION_URL;
if (dominio) {
  const pagina = new URL('public/index.html', import.meta.url);
  const html = await readFile(pagina, 'utf8');
  await writeFile(pagina, html.replace('content="/capa.png"', `content="https://${dominio}/capa.png"`));
}
