// Amigo secreto: todo o servidor está aqui, menos a roda do sorteio (lib/roda.js).
// Quem organiza também participa: nunca mostre quem tirou quem, nem em log, nem "só para conferir".
// Antes de mudar qualquer coisa, leia NOTAS.md.
import {
  createCipheriv, createDecipheriv, createHmac, randomBytes, scrypt, timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import pg from 'pg';
import { sorteia } from '../lib/roda.js';

const DIAS_LOGADO = 90;
const SENHA_MINIMA = 4;
const TAMANHO_SUGESTAO = 600;
const TAMANHO_PERGUNTA = 200;
const TRAVA = 20261227; // número qualquer: impede dois sorteios ao mesmo tempo

class Erro extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

/* ---------- banco ---------- */

// O Neon cria DATABASE_URL. Se a conexão ganhar um prefixo na Vercel, o nome ainda termina assim.
function enderecoDoBanco() {
  const nomes = Object.keys(process.env);
  for (const fim of ['DATABASE_URL', 'POSTGRES_URL']) {
    const nome = nomes.find(n => n === fim) ?? nomes.find(n => n.endsWith(`_${fim}`));
    if (nome && process.env[nome]) return process.env[nome];
  }
}

async function conecta() {
  const endereco = enderecoDoBanco();
  if (!endereco) throw new Erro(503, 'sem-banco');
  const url = new URL(endereco);
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  url.searchParams.delete('sslmode'); // quem decide o TLS é a linha de baixo
  const db = new pg.Client({ connectionString: url.href, ssl: !local, connectionTimeoutMillis: 10000 });
  db.on('error', () => {}); // conexão que cai no fim do pedido não derruba a função
  await db.connect();
  return db;
}

async function transacao(db, fn) {
  await db.query('begin');
  try {
    await db.query('select pg_advisory_xact_lock($1)', [TRAVA]);
    const r = await fn();
    await db.query('commit');
    return r;
  } catch (e) {
    await db.query('rollback').catch(() => {});
    throw e;
  }
}

// Mudou alguma tabela? Acrescente aqui um comando que possa rodar de novo sem estragar nada e aumente VERSAO.
const VERSAO = '2';
const TABELAS = `
  create table if not exists config (chave text primary key, valor text not null);
  create table if not exists pessoas (
    id serial primary key,
    nome text not null,
    admin boolean not null default false,
    senha text,
    sugestao text not null default '',
    tirou text,
    erros int not null default 0,
    bloqueada_ate timestamptz
  );
  create unique index if not exists pessoas_nome on pessoas (lower(nome));
  alter table pessoas
    add column if not exists pergunta text not null default '',
    add column if not exists aberto_vez int,
    add column if not exists aberto_em timestamptz;
  create table if not exists regras (
    a int not null references pessoas on delete cascade,
    b int not null references pessoas on delete cascade,
    primary key (a, b),
    check (a < b)
  );
`;

const guarda = (db, chave, valor) => db.query(
  'insert into config values ($1, $2) on conflict (chave) do update set valor = excluded.valor', [chave, valor]);

// Garante as tabelas e devolve a chave usada para cifrar e assinar.
async function prepara(db) {
  const le = async () => {
    const { rows } = await db.query(`select chave, valor from config where chave in ('segredo', 'versao')`);
    return Object.fromEntries(rows.map(r => [r.chave, r.valor]));
  };
  let config = await le().catch(e => {
    if (e.code === '42P01') return {}; // banco novo, ou alguém apagou as tabelas
    throw e;
  });
  if (config.versao !== VERSAO) {
    await transacao(db, async () => {
      await db.query(TABELAS);
      await db.query(`insert into config values ('segredo', $1) on conflict do nothing`, [randomBytes(32).toString('hex')]);
      await guarda(db, 'versao', VERSAO);
    });
    config = await le();
  }
  return Buffer.from(config.segredo, 'hex');
}

/* ---------- senha, sessão, link pessoal e cifra ---------- */

const derruba = promisify(scrypt);

async function guardaSenha(senha) {
  const sal = randomBytes(16);
  return `${sal.toString('hex')}:${(await derruba(senha, sal, 32)).toString('hex')}`;
}

async function confereSenha(senha, guardada) {
  const [sal, hash] = guardada.split(':').map(x => Buffer.from(x, 'hex'));
  return timingSafeEqual(hash, await derruba(senha, sal, 32));
}

function iguais(a, b) {
  const [x, y] = [Buffer.from(String(a)), Buffer.from(String(b))];
  return x.length === y.length && timingSafeEqual(x, y);
}

// A assinatura inclui a senha guardada: zerar a senha derruba as sessões antigas.
const assina = (segredo, id, ate, senha) =>
  createHmac('sha256', segredo).update(`${id}.${ate}.${senha}`).digest('base64url');

function cookie(req, valor, segundos) {
  const https = req.headers.get('x-forwarded-proto') === 'https';
  return `sessao=${valor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${segundos}${https ? '; Secure' : ''}`;
}

function iniciaSessao({ req, segredo, cabecalhos }, pessoa) {
  const ate = Date.now() + DIAS_LOGADO * 864e5;
  const valor = `${pessoa.id}.${ate}.${assina(segredo, pessoa.id, ate, pessoa.senha)}`;
  cabecalhos.set('set-cookie', cookie(req, valor, DIAS_LOGADO * 86400));
}

async function quemEsta({ req, db, segredo }) {
  const [, id, ate, assinatura] =
    /(?:^|;\s*)sessao=(\d{1,9})\.(\d+)\.([\w-]+)/.exec(req.headers.get('cookie') ?? '') ?? [];
  if (!id || Number(ate) < Date.now()) return null;
  const { rows: [pessoa] } = await db.query('select id, senha, admin from pessoas where id = $1', [id]);
  if (!pessoa?.senha) return null;
  return iguais(assinatura, assina(segredo, pessoa.id, ate, pessoa.senha)) ? pessoa : null;
}

// Depois do sorteio, um nome sem senha já tem um par para proteger. A partir daí, só cria a senha dele
// quem chegar com o link pessoal, que quem organiza manda. Em hexadecimal para o WhatsApp não cortar o link.
const convite = (segredo, id) => createHmac('sha256', segredo).update(`convite.${id}`).digest('hex').slice(0, 32);
const trancado = p => !p.entrou && !p.admin && p.tirou !== null;

// Quem cada pessoa tirou fica cifrado: abrir a tabela no painel do banco não mostra nada.
function cifra(segredo, dono, tirado) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', segredo, iv).setAAD(Buffer.from(String(dono)));
  const texto = Buffer.concat([c.update(String(tirado).padStart(10, '0')), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), texto]).toString('base64');
}

function decifra(segredo, dono, guardado) {
  const b = Buffer.from(guardado, 'base64');
  const d = createDecipheriv('aes-256-gcm', segredo, b.subarray(0, 12)).setAAD(Buffer.from(String(dono)));
  d.setAuthTag(b.subarray(12, 28));
  return Number(Buffer.concat([d.update(b.subarray(28)), d.final()]));
}

/* ---------- o que cada pessoa enxerga ---------- */

const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt');

// O sorteio guarda os ids que participaram. Se a lista de agora é outra, ele não vale mais.
async function sorteioDeAgora(db) {
  const { rows: [r] } = await db.query(`
    select (select valor from config where chave = 'sorteio') as guardado,
           (select coalesce(json_agg(id order by id), '[]') from pessoas) as ids`);
  const ultimo = r.guardado && JSON.parse(r.guardado);
  const situacao = !ultimo ? 'nao' : JSON.stringify(ultimo.ids) === JSON.stringify(r.ids) ? 'sim' : 'refazer';
  return { situacao, vez: ultimo?.vez ?? 0, em: ultimo?.em ?? null };
}

async function estado({ db, segredo }, eu) {
  const { rows } = await db.query(`
    select id, nome, admin, senha is not null as entrou, sugestao, pergunta, tirou, aberto_vez, aberto_em from pessoas`);
  const pessoas = rows.sort(porNome);
  const organizador = pessoas.find(p => p.admin)?.nome;
  if (!organizador) return { montar: true };

  const minha = eu && pessoas.find(p => p.id === eu.id);
  if (!minha) {
    return {
      organizador,
      pessoas: pessoas.map(p => ({ id: p.id, nome: p.nome, entrou: p.entrou, trancado: trancado(p) })),
    };
  }

  const { situacao, vez, em } = await sorteioDeAgora(db);
  const { rows: [combinados] } = await db.query(`select valor from config where chave = 'combinados'`);
  const vale = situacao === 'sim';
  const abriu = p => vale && p.aberto_vez === vez;

  let tirei = null;
  if (abriu(minha)) {
    const id = decifra(segredo, minha.id, minha.tirou);
    const { nome, sugestao, pergunta } = pessoas.find(p => p.id === id);
    tirei = { nome, sugestao, pergunta };
  }

  const resposta = {
    organizador,
    sorteio: situacao,
    abertoEm: abriu(minha) ? minha.aberto_em : null,
    outroSorteio: vale && minha.aberto_vez !== null && minha.aberto_vez !== vez,
    tirei,
    combinados: combinados ? JSON.parse(combinados.valor) : null,
    total: pessoas.length,
    entraram: pessoas.filter(p => p.entrou).length,
    eu: {
      id: minha.id, nome: minha.nome, admin: minha.admin,
      sugestao: minha.sugestao, pergunta: vale ? minha.pergunta : '',
    },
  };
  if (minha.admin) {
    const dominio = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const { rows: regras } = await db.query('select a, b from regras order by a, b');
    resposta.painel = {
      link: dominio ? `https://${dominio}` : null,
      sorteadoEm: em,
      repetido: pessoas.some(p => p.aberto_vez !== null && p.aberto_vez < vez),
      regras: regras.map(r => [r.a, r.b]),
      pessoas: pessoas.map(p => ({
        id: p.id, nome: p.nome, admin: p.admin, entrou: p.entrou, sugeriu: p.sugestao !== '', abriu: abriu(p),
        convite: p.admin ? null : convite(segredo, p.id),
      })),
    };
  }
  return resposta;
}

/* ---------- conferência do que chega ---------- */

const limpaTexto = (valor, tamanho) => String(valor ?? '').normalize('NFC').trim().slice(0, tamanho);
const umaLinha = (valor, tamanho) => limpaTexto(String(valor ?? '').replace(/\s+/g, ' '), tamanho);

function limpaNome(valor) {
  const nome = umaLinha(valor);
  if (!nome) throw new Erro(400, 'Escreva um nome.');
  if (nome.length > 40) throw new Erro(400, 'Esse nome é comprido demais.');
  return nome;
}

function limpaNomes(valor) {
  const nomes = String(valor ?? '').split(/[,;\n]/).filter(n => n.trim()).map(limpaNome);
  if (nomes.length > 60) throw new Erro(400, 'São muitos nomes de uma vez.');
  return nomes;
}

function limpaSenha(valor) {
  const senha = String(valor ?? '').normalize('NFC');
  if (senha.length < SENHA_MINIMA) throw new Erro(400, `A senha precisa de pelo menos ${SENHA_MINIMA} caracteres.`);
  if (senha.length > 100) throw new Erro(400, 'Essa senha é comprida demais.');
  return senha;
}

const limpaId = valor => {
  const id = Number(valor);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new Erro(400, 'Escolha um nome da lista.');
  return id;
};

function limpaDia(valor) {
  const dia = String(valor ?? '');
  const data = new Date(`${dia}T00:00:00Z`);
  if (dia && (!/^\d{4}-\d\d-\d\d$/.test(dia) || isNaN(data) || data.toISOString().slice(0, 10) !== dia)) {
    throw new Erro(400, 'Escolha um dia que exista no calendário.');
  }
  return dia;
}

function limpaDupla({ a, b }) {
  const dupla = [limpaId(a), limpaId(b)].sort((x, y) => x - y);
  if (dupla[0] === dupla[1]) throw new Erro(400, 'Escolha duas pessoas diferentes.');
  return dupla;
}

/* ---------- ações ---------- */

const insereNomes = (db, nomes) => db.query(
  `insert into pessoas (nome) select n from unnest($1::text[]) with ordinality as t(n, i) order by i
   on conflict (lower(nome)) do nothing`, [nomes]);

const abertas = {
  // Primeira visita: quem monta a lista vira quem organiza.
  async montar(ctx) {
    const { db, corpo } = ctx;
    const nome = limpaNome(corpo.nome);
    const nomes = limpaNomes(corpo.nomes);
    const senha = await guardaSenha(limpaSenha(corpo.senha));
    const pessoa = await transacao(db, async () => {
      const { rows: [ja] } = await db.query('select nome from pessoas where admin');
      if (ja) throw new Erro(409, `Este amigo secreto já foi montado. Quem organiza é ${ja.nome}.`);
      const { rows: [p] } = await db.query(
        'insert into pessoas (nome, admin, senha) values ($1, true, $2) returning id, senha', [nome, senha]);
      await insereNomes(db, nomes);
      return p;
    });
    iniciaSessao(ctx, pessoa);
    return pessoa;
  },

  async entrar(ctx) {
    const { db, corpo } = ctx;
    const id = limpaId(corpo.id);
    // Conta a tentativa antes de conferir a senha, para que pedidos simultâneos não furem o limite.
    const { rows: [p] } = await db.query(
      `update pessoas set erros = erros + 1, bloqueada_ate = case when (erros + 1) % 5 = 0
         then now() + power(2, least(6, (erros + 1) / 5)) * interval '1 minute' end
       where id = $1 and senha is not null and coalesce(bloqueada_ate, now()) <= now()
       returning id, senha`, [id]);
    if (!p) {
      const { rows: [r] } = await db.query(
        `select senha, greatest(1, ceil(extract(epoch from bloqueada_ate - now()) / 60))::int as minutos from pessoas where id = $1`, [id]);
      if (!r) throw new Erro(404, 'Esse nome não está mais na lista.');
      if (!r.senha) throw new Erro(409, 'Esse nome está sem senha. Crie uma.');
      throw new Erro(429, `Muitas tentativas. Espere ${r.minutos} min e tente de novo.`);
    }
    if (!(await confereSenha(String(corpo.senha ?? '').normalize('NFC'), p.senha))) throw new Erro(401, 'Senha errada.');
    await db.query('update pessoas set erros = 0, bloqueada_ate = null where id = $1', [id]);
    iniciaSessao(ctx, p);
    return p;
  },

  async criar(ctx) {
    const { db, corpo, segredo } = ctx;
    const id = limpaId(corpo.id);
    const temLink = iguais(corpo.convite ?? '', convite(segredo, id));
    const senha = await guardaSenha(limpaSenha(corpo.senha));
    const { rows: [p] } = await db.query(
      `update pessoas set senha = $2, erros = 0, bloqueada_ate = null
       where id = $1 and senha is null and ($3 or admin or tirou is null) returning id, senha`,
      [id, senha, temLink]);
    if (!p) {
      const { rows: [r] } = await db.query('select senha from pessoas where id = $1', [id]);
      if (!r) throw new Erro(404, 'Esse nome não está mais na lista.');
      if (r.senha) throw new Erro(409, 'Esse nome já tem senha. Se não foi você que criou, fale com quem organiza.');
      throw new Erro(403, 'O sorteio já saiu. Agora esse nome só entra pelo link pessoal, que quem organiza manda.');
    }
    iniciaSessao(ctx, p);
    return p;
  },

  async sair({ req, cabecalhos }) {
    cabecalhos.set('set-cookie', cookie(req, '', 0));
    return null;
  },
};

const logadas = {
  // O nome só sai do servidor depois disto, e a hora da primeira vez fica gravada: é o lacre do papelzinho.
  async abrir({ db, eu }) {
    const { situacao, vez } = await sorteioDeAgora(db);
    if (situacao !== 'sim') throw new Erro(409, 'Seu papelzinho ainda não está pronto.');
    await db.query(
      'update pessoas set aberto_vez = $2, aberto_em = now() where id = $1 and aberto_vez is distinct from $2', [eu.id, vez]);
  },

  // `pergunta` é a que estava na tela: salvar a sugestão conta como resposta a ela, e não a uma que acabou de chegar.
  async sugestao({ db, corpo, eu }) {
    await db.query(
      `update pessoas set sugestao = $2, pergunta = case when pergunta = $3 then '' else pergunta end where id = $1`,
      [eu.id, limpaTexto(corpo.texto, TAMANHO_SUGESTAO), String(corpo.pergunta ?? '')]);
  },

  // Fica guardada com quem recebe, sem dizer de quem veio.
  async perguntar({ db, segredo, corpo, eu }) {
    const { situacao, vez } = await sorteioDeAgora(db);
    const { rows: [minha] } = await db.query('select tirou, aberto_vez from pessoas where id = $1', [eu.id]);
    if (situacao !== 'sim' || minha.aberto_vez !== vez) throw new Erro(409, 'Abra seu papelzinho antes de perguntar.');
    await db.query('update pessoas set pergunta = $2 where id = $1',
      [decifra(segredo, eu.id, minha.tirou), umaLinha(corpo.texto, TAMANHO_PERGUNTA)]);
  },
};

const doOrganizador = {
  async adicionar({ db, corpo }) {
    const nomes = limpaNomes(corpo.nome);
    if (!nomes.length) throw new Erro(400, 'Escreva um nome.');
    const { rowCount } = await insereNomes(db, nomes);
    if (!rowCount) throw new Erro(409, 'Esse nome já está na lista. Use um apelido ou o sobrenome.');
  },

  async renomear({ db, corpo }) {
    try {
      await db.query('update pessoas set nome = $2 where id = $1', [limpaId(corpo.id), limpaNome(corpo.nome)]);
    } catch (e) {
      if (e.code === '23505') throw new Erro(409, 'Esse nome já está na lista.');
      throw e;
    }
  },

  async remover({ db, corpo }) {
    await db.query('delete from pessoas where id = $1 and not admin', [limpaId(corpo.id)]);
  },

  async zerar({ db, corpo }) {
    await db.query(
      'update pessoas set senha = null, erros = 0, bloqueada_ate = null where id = $1 and not admin', [limpaId(corpo.id)]);
  },

  async combinar({ db, corpo }) {
    const dia = limpaDia(corpo.dia);
    const hora = String(corpo.hora ?? '');
    if (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) throw new Erro(400, 'Escreva a hora assim: 20:00.');
    if (hora && !dia) throw new Erro(400, 'Escolha também o dia.');
    await guarda(db, 'combinados', JSON.stringify({
      dia, hora, lugar: umaLinha(corpo.lugar, 120), valor: umaLinha(corpo.valor, 60),
    }));
  },

  // Vale a partir do próximo sorteio. O site não avisa se o sorteio de agora desobedece:
  // isso contaria a quem organiza que um dos dois tirou o outro.
  async separar({ db, corpo }) {
    await db.query(
      `insert into regras select x.id, y.id from pessoas x, pessoas y where x.id = $1 and y.id = $2 on conflict do nothing`,
      limpaDupla(corpo));
  },

  async juntar({ db, corpo }) {
    await db.query('delete from regras where a = $1 and b = $2', limpaDupla(corpo));
  },

  async sortear({ db, segredo }) {
    await transacao(db, async () => {
      const { rows } = await db.query('select id from pessoas order by id for update');
      const ids = rows.map(p => p.id);
      if (ids.length < 3) throw new Erro(400, 'Precisa de pelo menos 3 nomes para sortear.');
      const { rows: regras } = await db.query('select a, b from regras');
      const pares = sorteia(ids, regras.map(r => [r.a, r.b]));
      if (!pares) throw new Erro(400, 'Não achei um sorteio possível com essas duplas separadas. Tire alguma e tente de novo.');
      await db.query(
        `update pessoas p set tirou = t.tirou, pergunta = '' from unnest($1::int[], $2::text[]) as t(id, tirou) where p.id = t.id`,
        [pares.map(([id]) => id), pares.map(([id, tirado]) => cifra(segredo, id, tirado))]);
      const { vez } = await sorteioDeAgora(db);
      await guarda(db, 'sorteio', JSON.stringify({ em: new Date().toISOString(), vez: vez + 1, ids }));
    });
  },
};

/* ---------- entrada ---------- */

const tem = (grupo, acao) => Object.hasOwn(grupo, acao);

async function executa(ctx) {
  ctx.corpo = (await ctx.req.json().catch(() => null)) ?? {};
  const acao = String(ctx.corpo.acao ?? '');
  if (tem(abertas, acao)) return estado(ctx, await abertas[acao](ctx));

  ctx.eu = await quemEsta(ctx);
  if (!ctx.eu) throw new Erro(401, 'Entre de novo com seu nome e sua senha.');
  if (tem(logadas, acao)) await logadas[acao](ctx);
  else if (!tem(doOrganizador, acao)) throw new Erro(400, 'Ação desconhecida.');
  else if (!ctx.eu.admin) throw new Erro(403, 'Só quem organiza pode fazer isso.');
  else await doOrganizador[acao](ctx);
  return estado(ctx, ctx.eu);
}

const rota = fn => async req => {
  const cabecalhos = new Headers({ 'cache-control': 'no-store' });
  let db;
  try {
    db = await conecta();
    const segredo = await prepara(db);
    return Response.json(await fn({ req, db, segredo, cabecalhos }), { headers: cabecalhos });
  } catch (e) {
    const previsto = e instanceof Erro;
    if (!previsto) console.error(e);
    return Response.json(
      { erro: previsto ? e.message : 'O site não conseguiu falar com o banco. Tente de novo.' },
      { status: previsto ? e.status : 500, headers: cabecalhos });
  } finally {
    await db?.end().catch(() => {});
  }
};

export const GET = rota(async ctx => estado(ctx, await quemEsta(ctx)));
export const POST = rota(executa);
