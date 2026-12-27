// Testes de ponta a ponta. Precisam de um Postgres local e apagam as tabelas:
//   DATABASE_URL=postgres://usuario:senha@localhost:5432/amigo npm test
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import pg from 'pg';
import { servidor } from './servidor.mjs';

const endereco = process.env.DATABASE_URL;
if (!endereco || !['localhost', '127.0.0.1'].includes(new URL(endereco).hostname)) {
  throw new Error('Os testes apagam o banco. Aponte DATABASE_URL para um Postgres em localhost.');
}

const db = new pg.Client({ connectionString: endereco });
await db.connect();
const apagaTudo = () => db.query('drop table if exists regras, pessoas, config');
await apagaTudo();
await new Promise(pronto => servidor.listen(0, pronto));
const SITE = `http://localhost:${servidor.address().port}`;
const API = `${SITE}/api/sorteio`;
after(async () => { await db.end(); servidor.close(); });

class Pessoa {
  cookie = '';
  async pede(acao, dados = {}) {
    const r = await fetch(API, acao
      ? { method: 'POST', headers: { 'content-type': 'application/json', cookie: this.cookie }, body: JSON.stringify({ acao, ...dados }) }
      : { headers: { cookie: this.cookie } });
    const novo = r.headers.get('set-cookie');
    if (novo) this.cookie = novo.split(';')[0];
    const texto = await r.text();
    return { status: r.status, texto, set: novo, ...JSON.parse(texto) };
  }
}
const campos = r => Object.keys(r).filter(k => !['status', 'texto', 'set'].includes(k)).sort();

const CONVIDADOS = 'Ana, Bento; Clara\nDavi, Elisa ,  Fábio, Gabi, Hugo, Íris, Jonas, Karina, Ana   Lúcia, Zeca, ana, Otto';
const gente = { Otto: new Pessoa() };
const ids = {};
let lista;

test('primeira visita: site vazio pede para montar, sem quebrar com visitas ao mesmo tempo', async () => {
  const r = await Promise.all([1, 2, 3, 4].map(() => new Pessoa().pede()));
  for (const x of r) assert.deepEqual([x.status, x.montar, campos(x)], [200, true, ['montar']]);
  assert.equal((await new Pessoa().pede('criar', { id: 1, senha: 'segredo' })).status, 404);
});

test('montar: confere os dados, monta uma vez só e quem monta organiza', async () => {
  assert.equal((await gente.Otto.pede('montar', { nome: ' ', senha: 'otto-senha' })).status, 400);
  assert.equal((await gente.Otto.pede('montar', { nome: 'Otto', senha: '123' })).status, 400);
  assert.equal((await gente.Otto.pede()).montar, true);

  const r = await gente.Otto.pede('montar', { nome: ' Otto ', senha: 'otto-senha', nomes: CONVIDADOS });
  assert.equal(r.status, 200, r.texto);
  assert.deepEqual([r.eu.nome, r.eu.admin, r.organizador, r.total, r.entraram], ['Otto', true, 'Otto', 14, 1], 'repetidos entram uma vez');
  assert.match(r.set, /HttpOnly/);

  const outro = await new Pessoa().pede('montar', { nome: 'Penetra', senha: 'penetra', nomes: 'x' });
  assert.equal(outro.status, 409);
  const fora = await new Pessoa().pede();
  assert.deepEqual(campos(fora), ['organizador', 'pessoas']);
  lista = fora.pessoas;
  assert.equal(lista.length, 14);
  assert.deepEqual(Object.keys(lista[0]).sort(), ['entrou', 'id', 'nome', 'trancado']);
  assert.ok(lista.every(p => !p.trancado));
  assert.deepEqual(lista.map(p => p.nome), lista.map(p => p.nome).sort((a, b) => a.localeCompare(b, 'pt')));
  for (const p of lista) ids[p.nome] = p.id;
  assert.ok(ids['Ana Lúcia'] && ids['Íris']);
});

test('montar ao mesmo tempo em dois aparelhos: só um consegue', async () => {
  await apagaTudo();
  const r = await Promise.all(['Um', 'Dois', 'Três', 'Quatro'].map(nome => new Pessoa().pede('montar', { nome, senha: 'senha', nomes: 'A, B' })));
  assert.deepEqual(r.map(x => x.status).sort(), [200, 409, 409, 409]);
  await apagaTudo();
  gente.Otto = new Pessoa();
  await gente.Otto.pede('montar', { nome: 'Otto', senha: 'otto-senha', nomes: CONVIDADOS });
  lista = (await new Pessoa().pede()).pessoas;
  for (const p of lista) ids[p.nome] = p.id;
});

test('cada um cria a senha uma vez só', async () => {
  for (const { id, nome, entrou } of lista) {
    if (entrou) continue;
    gente[nome] = new Pessoa();
    assert.equal((await gente[nome].pede('criar', { id, senha: '123' })).status, 400);
    const r = await gente[nome].pede('criar', { id, senha: `senha-${id}` });
    assert.equal(r.status, 200, r.texto);
    assert.deepEqual([r.eu.nome, r.sorteio, r.tirei, r.painel], [nome, 'nao', null, undefined]);
  }
  assert.equal((await new Pessoa().pede('criar', { id: ids.Clara, senha: 'intruso' })).status, 409);
});

test('só quem organiza mexe na lista, nas regras e no sorteio', async () => {
  for (const acao of ['sortear', 'adicionar', 'remover', 'zerar', 'renomear', 'combinar', 'separar', 'juntar']) {
    const dados = { id: ids.Clara, nome: 'X', a: ids.Clara, b: ids.Davi };
    assert.equal((await gente.Bento.pede(acao, dados)).status, 403, acao);
    assert.equal((await new Pessoa().pede(acao, dados)).status, 401, acao);
  }
  for (const acao of ['abrir', 'perguntar', 'sugestao']) assert.equal((await new Pessoa().pede(acao)).status, 401, acao);
  assert.equal((await gente.Otto.pede()).painel.pessoas.length, 14);
  assert.equal((await gente.Bento.pede('constructor')).status, 400);
});

test('sugestão é salva e o painel só diz se ela existe', async () => {
  for (const nome in gente) await gente[nome].pede('sugestao', { texto: `presente secreto de ${nome}` });
  const r = await gente.Otto.pede();
  assert.ok(r.painel.pessoas.every(p => p.sugeriu));
  assert.equal((r.texto.match(/presente secreto/g) ?? []).length, 1, 'só a própria sugestão');
});

test('dia, lugar e valor aparecem para quem entrou, e só para quem entrou', async () => {
  const certo = { dia: '2026-12-31', hora: '20:30', lugar: ' Casa   da vó ', valor: 'até R$ 80' };
  assert.equal((await gente.Otto.pede('combinar', certo)).status, 200);
  assert.deepEqual((await gente.Bento.pede()).combinados, { dia: '2026-12-31', hora: '20:30', lugar: 'Casa da vó', valor: 'até R$ 80' });
  assert.doesNotMatch((await new Pessoa().pede()).texto, /vó/);
  for (const errado of [{ dia: '2026-02-31' }, { dia: '31/12' }, { dia: '2026-12-31', hora: '25:00' }, { hora: '20:00' }]) {
    assert.equal((await gente.Otto.pede('combinar', errado)).status, 400, JSON.stringify(errado));
  }
  assert.equal((await gente.Bento.pede()).combinados.hora, '20:30');
});

// Abre o papelzinho de todo mundo e confere que os pares formam uma roda só.
async function confereRoda() {
  const tirou = {};
  await Promise.all(Object.keys(gente).map(async nome => {
    const r = await gente[nome].pede('abrir');
    assert.equal(r.status, 200, r.texto);
    assert.equal(r.sorteio, 'sim');
    assert.notEqual(r.tirei.nome, nome);
    tirou[nome] = r.tirei.nome;
    // só o próprio nome e o de quem tirou podem aparecer na resposta de quem não organiza
    if (nome !== 'Otto') {
      for (const outro in gente) {
        if (![nome, r.tirei.nome, r.organizador].includes(outro)) assert.ok(!r.texto.includes(`"${outro}"`), `${nome} viu ${outro}`);
      }
    }
  }));
  assert.equal(new Set(Object.values(tirou)).size, Object.keys(gente).length, 'todo mundo é tirado uma vez');
  let atual = 'Otto', passos = 0;
  do { atual = tirou[atual]; passos++; } while (atual !== 'Otto' && passos < 100);
  assert.equal(passos, Object.keys(gente).length, 'uma roda só');
  return tirou;
}

let primeiro;
test('lacre: antes de abrir, o nome não sai do servidor; depois, fica a hora da primeira vez', async () => {
  assert.equal((await gente.Clara.pede('abrir')).status, 409, 'ainda não teve sorteio');
  const s = await gente.Otto.pede('sortear');
  assert.equal(s.status, 200, s.texto);
  assert.deepEqual(Object.keys(s.painel.pessoas[0]).sort(), ['abriu', 'admin', 'convite', 'entrou', 'id', 'nome', 'sugeriu']);
  for (const nome in gente) {
    const r = await gente[nome].pede();
    assert.deepEqual([r.sorteio, r.tirei, r.abertoEm, r.outroSorteio], ['sim', null, null, false]);
    if (nome !== 'Otto') assert.equal((r.texto.match(/presente secreto/g) ?? []).length, 1);
  }
  const abriu = await gente.Clara.pede('abrir');
  assert.ok(Math.abs(new Date(abriu.abertoEm) - Date.now()) < 5000);
  assert.equal(abriu.tirei.sugestao, `presente secreto de ${abriu.tirei.nome}`);
  assert.equal((await gente.Clara.pede('abrir')).abertoEm, abriu.abertoEm, 'abrir de novo não muda a hora');
  assert.deepEqual((await gente.Clara.pede()).tirei, abriu.tirei);
  const painel = (await gente.Otto.pede()).painel;
  assert.deepEqual(painel.pessoas.filter(p => p.abriu).map(p => p.nome), ['Clara']);
  primeiro = await confereRoda();
  assert.equal(primeiro.Clara, abriu.tirei.nome);
});

test('no banco o par está cifrado', async () => {
  const { rows } = await db.query('select id, nome, tirou, senha from pessoas');
  for (const p of rows) {
    assert.match(p.tirou, /^[\w+/=]{40,}$/);
    assert.ok(!/senha-/.test(p.senha));
  }
  assert.equal(new Set(rows.map(p => p.tirou.length)).size, 1, 'o tamanho não dá pista');
  const c = JSON.parse((await db.query(`select valor from config where chave = 'sorteio'`)).rows[0].valor);
  assert.deepEqual(Object.keys(c).sort(), ['em', 'ids', 'vez']);
  assert.deepEqual(c.ids, [...c.ids].sort((a, b) => a - b));
});

test('cookie de outra pessoa, adulterado ou vencido não entra', async () => {
  const falso = new Pessoa();
  falso.cookie = gente.Bento.cookie.replace(/=\d+\./, `=${ids.Clara}.`);
  assert.equal((await falso.pede()).eu, undefined);
  falso.cookie = gente.Bento.cookie.replace(/\.\d{13}\./, '.9999999999999.');
  assert.equal((await falso.pede()).eu, undefined);
  falso.cookie = `sessao=${ids.Bento}.9999999999999.abc`;
  assert.equal((await falso.pede()).eu, undefined);
});

test('pergunta anônima chega a quem foi tirado e some quando a sugestão é salva', async () => {
  const alvo = primeiro.Clara;
  const r = await gente.Clara.pede('perguntar', { texto: ' Que número   você calça? ' });
  assert.equal(r.tirei.pergunta, 'Que número você calça?');
  const recebeu = await gente[alvo].pede();
  assert.equal(recebeu.eu.pergunta, 'Que número você calça?');
  assert.doesNotMatch(JSON.stringify(recebeu.eu), /Clara/);
  for (const nome in gente) if (![alvo, 'Clara'].includes(nome)) assert.doesNotMatch((await gente[nome].pede()).texto, /calça/, nome);

  // salvar sem ter visto a pergunta (página aberta de antes) não apaga
  assert.equal((await gente[alvo].pede('sugestao', { texto: 'livro', pergunta: '' })).eu.pergunta, 'Que número você calça?');
  assert.equal((await gente[alvo].pede('sugestao', { texto: 'tênis 38', pergunta: 'Que número você calça?' })).eu.pergunta, '');
  assert.deepEqual((await gente.Clara.pede()).tirei, { nome: alvo, sugestao: 'tênis 38', pergunta: '' });
  await gente.Clara.pede('perguntar', { texto: 'x'.repeat(900) });
  assert.equal((await gente[alvo].pede()).eu.pergunta.length, 200);
});

test('nome novo depois do sorteio: resultado antigo some e o novo sorteio inclui todos', async () => {
  const r = await gente.Otto.pede('adicionar', { nome: ' Bianca ,  Zé   Carlos' });
  assert.equal(r.status, 200, r.texto);
  assert.equal(r.painel.pessoas.length, 16);
  assert.ok(r.painel.pessoas.some(p => p.nome === 'Zé Carlos'));
  for (const nome in gente) {
    const e = await gente[nome].pede();
    assert.deepEqual([e.sorteio, e.tirei, e.eu.pergunta], ['refazer', null, '']);
    assert.equal((await gente[nome].pede('abrir')).status, 409);
    assert.equal((await gente[nome].pede('perguntar', { texto: 'oi' })).status, 409);
  }
  assert.equal((await gente.Otto.pede('adicionar', { nome: 'bianca' })).status, 409);
  for (const p of r.painel.pessoas) ids[p.nome] = p.id;
  // tirar os dois de volta devolve o sorteio que já valia
  for (const n of ['Bianca', 'Zé Carlos']) await gente.Otto.pede('remover', { id: ids[n] });
  assert.deepEqual(await confereRoda(), primeiro);
  // agora de verdade
  const s = await gente.Otto.pede('adicionar', { nome: 'Bianca' });
  ids.Bianca = s.painel.pessoas.find(p => p.nome === 'Bianca').id;
  gente.Bianca = new Pessoa();
  assert.equal((await gente.Bianca.pede('criar', { id: ids.Bianca, senha: 'bibi' })).status, 200, 'nome novo ainda não tem par para proteger');
  assert.equal((await gente.Otto.pede('sortear')).painel.repetido, true);
  const clara = await gente.Clara.pede();
  assert.deepEqual([clara.outroSorteio, clara.tirei, clara.abertoEm], [true, null, null], 'lacre novo, com aviso');
  assert.equal((await gente.Bianca.pede()).outroSorteio, false);
  await confereRoda();
  assert.equal((await gente.Clara.pede()).outroSorteio, false);
  for (const nome in gente) assert.equal((await gente[nome].pede()).eu.pergunta, '', 'pergunta do sorteio antigo não fica');
});

test('mudar o nome não desfaz o sorteio', async () => {
  const antes = await gente.Clara.pede();
  assert.equal((await gente.Otto.pede('renomear', { id: ids.Gabi, nome: 'Gabriela' })).status, 200);
  assert.equal((await gente.Otto.pede('renomear', { id: ids.Gabi, nome: 'otto' })).status, 409);
  assert.equal((await gente.Clara.pede()).sorteio, 'sim');
  await gente.Otto.pede('renomear', { id: ids.Gabi, nome: 'Gabi' });
  assert.deepEqual((await gente.Clara.pede()).tirei, antes.tirei);
});

const linkDe = async nome => (await gente.Otto.pede()).painel.pessoas.find(p => p.nome === nome).convite;

test('esqueceu a senha: sessão velha cai, só o link pessoal cria outra, e o par continua o mesmo', async () => {
  const antes = await gente.Jonas.pede();
  const id = ids.Jonas;
  assert.equal((await gente.Otto.pede('zerar', { id })).status, 200);
  assert.equal((await gente.Jonas.pede()).eu, undefined);
  assert.equal((await gente.Jonas.pede('entrar', { id, senha: 'x' })).status, 409);
  assert.deepEqual((await new Pessoa().pede()).pessoas.filter(p => p.trancado).map(p => p.nome), ['Jonas']);

  const chave = await linkDe('Jonas');
  assert.match(chave, /^[0-9a-f]{32}$/);
  for (const convite of [undefined, '', 'x', await linkDe('Clara'), chave.replace(/.$/, c => (c === '0' ? '1' : '0'))]) {
    const intruso = new Pessoa();
    assert.equal((await intruso.pede('criar', { id, senha: 'intruso', convite })).status, 403, String(convite));
    assert.equal((await intruso.pede()).eu, undefined);
  }
  const r = await gente.Jonas.pede('criar', { id, senha: 'nova senha', convite: chave });
  assert.equal(r.status, 200, r.texto);
  assert.deepEqual([r.tirei, r.abertoEm], [antes.tirei, antes.abertoEm]);
  assert.equal((await new Pessoa().pede('criar', { id, senha: 'intruso', convite: chave })).status, 409, 'o link não troca uma senha que existe');
});

test('quem organiza não tem link pessoal, não se remove nem zera a própria senha por engano', async () => {
  assert.equal(await linkDe('Otto'), null);
  await gente.Otto.pede('remover', { id: ids.Otto });
  await gente.Otto.pede('zerar', { id: ids.Otto });
  assert.equal((await gente.Otto.pede()).eu.nome, 'Otto');
  // o README ensina a zerar pelo banco: aí a senha nova se cria pelo próprio site, mesmo depois do sorteio
  await db.query('update pessoas set senha = null where admin');
  assert.equal((await new Pessoa().pede()).pessoas.find(p => p.nome === 'Otto').trancado, false);
  assert.equal((await gente.Otto.pede('criar', { id: ids.Otto, senha: 'outra-senha' })).status, 200);
});

test('duplas separadas: o sorteio respeita e não conta nada sobre o resultado de agora', async () => {
  assert.equal((await gente.Otto.pede('separar', { a: ids.Clara, b: ids.Clara })).status, 400);
  assert.equal((await gente.Otto.pede('separar', { a: '', b: ids.Clara })).status, 400);
  const antes = await gente.Otto.pede();
  const duplas = [['Clara', 'Davi'], ['Elisa', 'Bento'], ['Otto', 'Ana']];
  let r;
  for (const [a, b] of duplas) r = await gente.Otto.pede('separar', { a: ids[b], b: ids[a] });
  assert.equal((await gente.Otto.pede('separar', { a: ids.Davi, b: ids.Clara })).painel.regras.length, 3, 'repetida não entra');
  assert.equal(r.sorteio, 'sim');
  assert.deepEqual({ ...r.painel, regras: [] }, { ...antes.painel, regras: [] });
  for (let i = 0; i < 12; i++) {
    await gente.Otto.pede('sortear');
    const tirou = await confereRoda();
    for (const [a, b] of duplas) assert.ok(tirou[a] !== b && tirou[b] !== a, `${a} e ${b}`);
  }
  // Clara separada de todo mundo: avisa e mantém o sorteio que já valia
  const valia = await gente.Davi.pede();
  for (const nome in gente) if (nome !== 'Clara') await gente.Otto.pede('separar', { a: ids.Clara, b: ids[nome] });
  const impossivel = await gente.Otto.pede('sortear');
  assert.equal(impossivel.status, 400);
  assert.match(impossivel.erro, /duplas separadas/);
  assert.deepEqual((await gente.Davi.pede()).tirei, valia.tirei);
  for (const nome in gente) if (nome !== 'Clara') await gente.Otto.pede('juntar', { a: ids.Clara, b: ids[nome] });
  assert.equal((await gente.Otto.pede()).painel.regras.length, 2);
});

test('tirar alguém da lista leva junto as duplas dessa pessoa', async () => {
  const s = await gente.Otto.pede('adicionar', { nome: 'Passageiro' });
  const id = s.painel.pessoas.find(p => p.nome === 'Passageiro').id;
  assert.equal((await gente.Otto.pede('separar', { a: id, b: ids.Clara })).painel.regras.length, 3);
  const r = await gente.Otto.pede('remover', { id });
  assert.deepEqual([r.painel.regras.length, r.sorteio], [2, 'sim']);
});

test('chutar senha trava, mesmo com 60 tentativas ao mesmo tempo', async () => {
  const r = await Promise.all(Array.from({ length: 60 }, (_, i) => new Pessoa().pede('entrar', { id: ids.Hugo, senha: `chute${i}` })));
  assert.equal(r.filter(x => x.status === 401).length, 5);
  assert.equal(r.filter(x => x.status === 429).length, 55);
  const certa = await new Pessoa().pede('entrar', { id: ids.Hugo, senha: `senha-${ids.Hugo}` });
  assert.equal(certa.status, 429);
  assert.match(certa.erro, /Espere [12] min/);
  await db.query(`update pessoas set bloqueada_ate = now() - interval '1 second' where id = $1`, [ids.Hugo]);
  assert.equal((await new Pessoa().pede('entrar', { id: ids.Hugo, senha: `senha-${ids.Hugo}` })).status, 200);
  assert.equal((await db.query('select erros from pessoas where id = $1', [ids.Hugo])).rows[0].erros, 0);
});

test('entradas estranhas não quebram', async () => {
  const p = new Pessoa();
  assert.equal((await p.pede('entrar', { id: '1; drop table pessoas', senha: 'x' })).status, 400);
  assert.equal((await p.pede('entrar', { id: 999999, senha: 'x' })).status, 404);
  assert.equal((await p.pede('entrar', {})).status, 400);
  assert.equal((await fetch(API, { method: 'POST', body: 'nada disso é json' })).status, 401);
  const s = await gente.Clara.pede('sugestao', { texto: `  <img src=x onerror=alert(1)> ${'a'.repeat(5000)}` });
  assert.equal(s.eu.sugestao.length, 600);
  assert.equal((await gente.Otto.pede('adicionar', { nome: 'x'.repeat(41) })).status, 400);
  assert.equal((await gente.Otto.pede('adicionar', { nome: ' , ' })).status, 400);
});

test('sair encerra neste aparelho e a senha volta a valer', async () => {
  assert.equal((await gente.Clara.pede('sair')).eu, undefined);
  assert.equal((await gente.Clara.pede()).eu, undefined);
  assert.equal((await gente.Clara.pede('entrar', { id: ids.Clara, senha: `senha-${ids.Clara}` })).eu.nome, 'Clara');
});

test('banco feito pela primeira versão do site ganha as colunas novas sem perder nada', async () => {
  await db.query(`
    drop table regras;
    alter table pessoas drop column pergunta, drop column aberto_vez, drop column aberto_em;
    delete from config where chave in ('versao', 'combinados');
    update config set valor = (valor::jsonb - 'vez')::text where chave = 'sorteio'`);
  const r = await gente.Clara.pede();
  assert.deepEqual([r.status, r.eu.nome, r.sorteio, r.tirei, r.combinados], [200, 'Clara', 'sim', null, null]);
  await confereRoda();
  await gente.Otto.pede('sortear');
  assert.equal((await gente.Clara.pede()).outroSorteio, true);
  await confereRoda();
});

test('banco apagado volta para o começo, e as sessões antigas não valem', async () => {
  await apagaTudo();
  assert.deepEqual([(await new Pessoa().pede()).montar, (await gente.Otto.pede()).eu], [true, undefined]);
});

test('a página só carrega coisa do próprio site', async () => {
  const r = await fetch(SITE);
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'.*script-src 'self';/);
  const html = await r.text();
  assert.doesNotMatch(html, /(?:src|href)="(?:https?:)?\/\//);
  assert.doesNotMatch(html, / style="| on\w+="|<style|<script>/);
  for (const [, caminho] of html.matchAll(/(?:src|href|content)="(\/[^"]+)"/g)) assert.equal((await fetch(SITE + caminho)).status, 200, caminho);
});
