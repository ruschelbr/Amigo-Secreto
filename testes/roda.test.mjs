import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sorteia } from '../lib/roda.js';

const ate = n => Array.from({ length: n }, (_, i) => i + 1);

function confere(pares, ids) {
  assert.deepEqual(pares.map(([de]) => de).sort((a, b) => a - b), ids, 'todo mundo tira alguém');
  assert.deepEqual(pares.map(([, para]) => para).sort((a, b) => a - b), ids, 'todo mundo é tirado uma vez');
  const tirou = new Map(pares);
  let atual = ids[0], passos = 0;
  do { atual = tirou.get(atual); passos++; } while (atual !== ids[0] && passos <= ids.length);
  assert.equal(passos, ids.length, 'uma roda só, sem ninguém tirar a si mesmo');
}

test('de 3 a 40 pessoas, sai sempre uma roda só', () => {
  for (let n = 3; n <= 40; n++) for (let i = 0; i < 25; i++) confere(sorteia(ate(n)), ate(n));
});

// 1 em 1000 sorteios honestos passaria do limite de cada teste de qui-quadrado.
function quiQuadrado(vezes, opcoes, tira) {
  const conta = new Map();
  for (let i = 0; i < vezes; i++) { const x = tira(); conta.set(x, (conta.get(x) ?? 0) + 1); }
  assert.equal(conta.size, opcoes, 'toda opção permitida aparece');
  const esperado = vezes / opcoes;
  return [...conta.values()].reduce((s, c) => s + (c - esperado) ** 2 / esperado, 0);
}

test('é equilibrado: a pessoa 5 tira cada uma das outras 13 com a mesma chance', () => {
  const chi2 = quiQuadrado(26000, 13, () => new Map(sorteia(ate(14))).get(5));
  assert.ok(chi2 < 32.9, `qui-quadrado ${chi2.toFixed(1)}`); // 12 graus
});

test('duplas separadas nunca se tiram, e as rodas permitidas continuam com a mesma chance', () => {
  const casais = [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12], [13, 14]];
  for (let i = 0; i < 2000; i++) {
    const pares = sorteia(ate(14), casais);
    confere(pares, ate(14));
    for (const [a, b] of pares) assert.notEqual(Math.ceil(a / 2), Math.ceil(b / 2), `${a} tirou ${b}`);
  }
  // com 5 pessoas e a dupla 1 e 2 separada, sobram 12 das 24 rodas
  const chi2 = quiQuadrado(12000, 12, () => {
    const tirou = new Map(sorteia(ate(5), [[1, 2]]));
    let roda = '', atual = 1;
    do { roda += atual; atual = tirou.get(atual); } while (atual !== 1);
    return roda;
  });
  assert.ok(chi2 < 31.3, `qui-quadrado ${chi2.toFixed(1)}`); // 11 graus
});

test('sem saída possível, devolve null em vez de travar ou quebrar a regra', () => {
  assert.equal(sorteia([1, 2, 3], [[1, 2]]), null);
  assert.equal(sorteia(ate(14), ate(13).map(n => [n, 14])), null);
});
