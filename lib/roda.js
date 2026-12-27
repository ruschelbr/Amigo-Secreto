import { randomInt } from 'node:crypto';

const TENTATIVAS = 20000;

function embaralha(lista) {
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Põe todo mundo numa roda embaralhada e cada um tira o seguinte. Assim ninguém tira a si mesmo
// e, na festa, a revelação passa por todos sem travar no meio.
// `separados` são as duplas que não podem se tirar. Se cair uma, embaralha tudo de novo, para que
// toda roda permitida continue com a mesma chance. Devolve null quando não acha nenhuma.
export function sorteia(ids, separados = []) {
  const proibido = new Set(separados.flatMap(([a, b]) => [`${a}>${b}`, `${b}>${a}`]));
  for (let i = 0; i < TENTATIVAS; i++) {
    const roda = embaralha(ids);
    const pares = roda.map((id, n) => [id, roda[(n + 1) % roda.length]]);
    if (!pares.some(([de, para]) => proibido.has(`${de}>${para}`))) return pares;
  }
  return null;
}
