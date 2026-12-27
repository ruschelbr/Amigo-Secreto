const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...filhos) => { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e; };
const junta = nomes => new Intl.ListFormat('pt-BR').format(nomes);
const poeNome = (id, texto) => { $(id).textContent = texto; $(id).style.setProperty('--letras', Math.max(...texto.split(' ').map(p => p.length))); };
const entraram = (n, total) => `Já ${n === 1 ? 'entrou' : 'entraram'} ${n} de ${total}.`;
const antes = {};
const novidade = (chave, valor) => antes[chave] !== (antes[chave] = JSON.stringify(valor)); // evita redesenhar à toa

let E = null;                // o que o servidor deixou esta pessoa ver
let escolhida = null;        // nome tocado na tela de entrada
let convite = leConvite();   // link pessoal: /#convite=<id>.<chave>
let pedido = 0, aplicado = 0;

async function chama(acao, dados) {
  const n = ++pedido;
  let r, j;
  try {
    r = await fetch('/api/sorteio', acao && {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ acao, ...dados }),
    });
    j = await r.json();
  } catch { throw new Error('Sem resposta do site. Veja sua internet e tente de novo.'); }
  if (j.erro) throw Object.assign(new Error(j.erro), { status: r.status });
  if (n > aplicado) { aplicado = n; E = j; desenha(); }
}

// Trava o botão enquanto a ação corre e mostra o erro no lugar certo.
async function faz(botao, onde, fn) {
  botao.disabled = true;
  if (onde) onde.textContent = '';
  try { await fn(); return true; }
  catch (e) {
    if (e.status === 401 && E?.eu) { await atualiza(); torrada('Entre de novo com sua senha.'); }
    else if (onde) { onde.classList.add('erro'); onde.textContent = e.message; }
    else torrada(e.message);
    return false;
  } finally { botao.disabled = false; }
}

let relogio;
function torrada(texto) {
  $('torrada').textContent = texto;
  $('torrada').hidden = false;
  clearTimeout(relogio);
  relogio = setTimeout(() => { $('torrada').hidden = true; }, 6000);
}

async function atualiza() {
  try { await chama(); }
  catch (e) {
    if (E) return;
    $('carregando').hidden = true;
    $('tela-banco').hidden = e.message !== 'sem-banco';
    $('tela-falha').hidden = e.message === 'sem-banco';
    $('falha-texto').textContent = e.message;
  }
}

/* ---------- datas ---------- */

const quando = iso => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
};
const diaLocal = dia => { const [a, m, d] = dia.split('-').map(Number); return new Date(a, m - 1, d); };
const diasAte = dia => Math.round((diaLocal(dia) - new Date().setHours(0, 0, 0, 0)) / 864e5);

function linhasCombinadas() {
  const { dia, hora, lugar, valor } = E.combinados ?? {};
  let data = '';
  if (dia) {
    data = diaLocal(dia).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    data = data[0].toUpperCase() + data.slice(1);
    if (hora) {
      const [h, m] = hora.split(':');
      data += `, ${Number(h) === 1 ? 'à' : 'às'} ${Number(h)}h${m === '00' ? '' : m}`;
    }
  }
  return [data, lugar, valor && `Presente: ${valor}`].filter(Boolean);
}

const naTela = texto => texto.replace(/R\$ (?=\d)/g, 'R$$\u00a0'); // "R$" e o número não se separam no fim da linha

/* ---------- telas ---------- */

function leConvite() {
  const [, id, chave] = /^#convite=(\d{1,9})\.([0-9a-f]{32})$/.exec(location.hash) ?? [];
  return id ? { id: Number(id), chave } : null;
}

function esqueceConvite() {
  convite = null;
  if (location.hash) history.replaceState(null, '', location.pathname);
}

function confereConvite() {
  if (!convite || E.montar) return;
  if (E.eu) {
    if (convite.id === E.eu.id) esqueceConvite();
    else if (novidade('convite', convite)) torrada(`Este aparelho está com ${E.eu.nome}. Para usar o link que você abriu, toque em Sair.`);
  } else if (!E.pessoas.some(p => p.id === convite.id)) {
    esqueceConvite();
    torrada(`Esse link não vale mais. Peça outro para ${E.organizador}.`);
  }
}

function desenha() {
  confereConvite();
  const dentro = Boolean(E.eu);
  const id = escolhida?.id ?? convite?.id;
  escolhida = dentro || E.montar ? null : E.pessoas.find(p => p.id === id) ?? null;
  for (const [tela, mostra] of Object.entries({
    carregando: false, 'tela-falha': false, 'tela-banco': false, 'tela-montar': E.montar,
    'tela-nomes': !E.montar && !dentro && !escolhida, 'tela-senha': escolhida, 'tela-casa': dentro,
    convida: !dentro && !escolhida, combinados: dentro && linhasCombinadas().length, sair: dentro,
  })) $(tela).hidden = !mostra;
  $('pagina').classList.toggle('fora', !dentro);
  poeNome('titulo', dentro ? `Oi, ${E.eu.nome}` : 'Amigo secreto');
  $('convida').textContent = E.montar ? 'Primeiro a lista de nomes. Depois é só mandar o link para o grupo.'
    : 'Toque no seu nome, abra seu papelzinho e não conte para ninguém.';
  for (const e of document.querySelectorAll('.organizador')) e.textContent = E.organizador;
  desenhaContagem();
  if (dentro) {
    if (novidade('combinados', linhasCombinadas())) $('combinados').replaceChildren(...linhasCombinadas().map(linha => el('li', { textContent: naTela(linha) })));
    desenhaBilhete();
    desenhaSugestao();
    $('painel').hidden = !E.painel;
    if (E.painel) desenhaPainel();
    return;
  }
  fecha(true);
  if (escolhida) desenhaSenha();
  else if (!E.montar) desenhaNomes();
}

function desenhaContagem() {
  const dia = E.eu && E.combinados?.dia;
  const n = dia ? diasAte(dia) : -1;
  $('contagem').hidden = n < 0;
  $('contagem').classList.toggle('curta', n < 2);
  $('contagem').replaceChildren(...n === 0 ? ['é', el('b', { textContent: 'hoje!' })]
    : n === 1 ? ['é', el('b', { textContent: 'amanhã' })]
    : ['faltam ', el('b', { textContent: n }), ' dias']);
}

function desenhaNomes() {
  if (!novidade('nomes', E.pessoas)) return;
  const n = E.pessoas.filter(p => p.entrou).length;
  $('nomes-entraram').textContent = n === E.pessoas.length ? 'Todo mundo já entrou.' : entraram(n, E.pessoas.length);
  $('papeizinhos').replaceChildren(...E.pessoas.map(p => {
    const b = el('button', { textContent: p.nome });
    b.onclick = () => { escolhida = p; $('form-senha').reset(); $('senha-erro').textContent = ''; desenha(); scrollTo(0, 0); $('senha').focus(); };
    return el('li', {}, b);
  }));
}

function desenhaSenha() {
  const nova = !escolhida.entrou;
  const barrada = escolhida.trancado && convite?.id !== escolhida.id;
  poeNome('senha-nome', $('usuario').value = escolhida.nome);
  $('senha-texto').textContent = barrada
    ? `O sorteio já saiu, e este nome ainda não tem senha. Para ninguém abrir seu papelzinho antes de você, a entrada agora é só pelo link pessoal. Peça o seu para ${E.organizador}.`
    : nova ? 'É sua primeira vez aqui. Crie uma senha para só você abrir seu papelzinho.' : '';
  $('senha-texto').hidden = !nova;
  $('senha-campos').hidden = $('entrar').hidden = barrada;
  $('campo-repete').hidden = !nova;
  $('repete').required = nova;
  $('senha').autocomplete = nova ? 'new-password' : 'current-password';
  $('entrar').textContent = nova ? 'Criar senha e entrar' : 'Entrar';
  $('esqueceu').hidden = barrada || (!nova && escolhida.nome === E.organizador);
  $('esqueceu').textContent = nova ? 'Use pelo menos 4 letras ou números.' : `Esqueceu a senha? Peça para ${E.organizador} zerar.`;
}

/* ---------- papelzinho ---------- */

const aberto = () => $('bilhete').classList.contains('aberto');
let limpando;

function fecha(jaJa) {
  $('bilhete').classList.remove('aberto', 'escrito');
  $('dobra').setAttribute('aria-expanded', 'false');
  $('resto').inert = true;
  if (E?.sorteio === 'sim') desenhaPorFora();
  clearTimeout(limpando);
  const limpa = () => { poeNome('tirado', ''); $('tirado-sugestao').textContent = ''; $('pergunta-feita').textContent = ''; };
  if (jaJa) limpa(); else limpando = setTimeout(limpa, 650);
}

async function abre() {
  const lacrado = !E.tirei;
  clearTimeout(limpando);
  $('bilhete').classList.add('aberto');
  $('dobra').setAttribute('aria-expanded', 'true');
  if (lacrado) {
    festa();
    const [deu] = await Promise.all([faz($('fechar'), null, () => chama('abrir')), new Promise(r => setTimeout(r, 500))]);
    if (!deu) return fecha(true);
  }
  if (aberto() && E.tirei) escreveTirado(); // pode ter fechado enquanto o nome vinha
}

function escreveTirado() {
  const { nome, sugestao, pergunta } = E.tirei;
  if ($('tirado').textContent !== nome) poeNome('tirado', nome);
  // links viram links; o resto entra como texto puro
  $('tirado-sugestao').replaceChildren(...(sugestao || `${nome} ainda não escreveu nada. Passe aqui outro dia ou faça uma pergunta.`)
    .split(/(https?:\/\/\S+)/).map(parte => {
      if (!/^https?:\/\//.test(parte)) return parte;
      const curto = parte.replace(/^https?:\/\/(www\.)?/, '');
      return el('a', { href: parte, target: '_blank', rel: 'noopener noreferrer', textContent: curto.length > 42 ? `${curto.slice(0, 40)}…` : curto });
    }));
  $('pergunta-feita').textContent = pergunta
    ? `Esperando resposta: “${pergunta}”. Uma nova pergunta fica no lugar desta.`
    : `Aparece para ${nome} sem dizer quem perguntou. A resposta vem na sugestão.`;
  $('bilhete').classList.add('escrito');
  $('resto').inert = false;
}

function desenhaPorFora() {
  $('lacre').hidden = Boolean(E.abertoEm);
  $('fora-texto').textContent = E.abertoEm
    ? `Aberto pela primeira vez em ${quando(E.abertoEm)}.${E.painel ? '' : ` Não foi você? Avise ${E.organizador}.`}`
    : E.outroSorteio ? 'Teve outro sorteio. O nome que você viu antes não vale mais.'
    : 'O lacre está inteiro. Veja se não tem ninguém olhando.';
}

function desenhaBilhete() {
  const pronto = E.sorteio === 'sim';
  $('bilhete').hidden = !pronto;
  $('espera').hidden = pronto;
  if (!pronto) {
    fecha(true);
    const refazer = E.sorteio === 'refazer';
    $('espera-titulo').textContent = refazer ? 'Vai ter outro sorteio' : 'Ainda não teve sorteio';
    $('espera-texto').textContent = refazer ? 'A lista de nomes mudou, então o resultado antigo não vale mais.'
      : E.painel ? 'Quando você sortear, seu papelzinho aparece aqui.'
      : `Quando ${E.organizador} sortear, seu papelzinho aparece aqui. ${entraram(E.entraram, E.total)}`;
    return;
  }
  if (!aberto()) desenhaPorFora();
  if (novidade('tirei', E.tirei) && $('bilhete').classList.contains('escrito')) {
    if (E.tirei) escreveTirado(); else fecha(true); // sortearam de novo com o papel aberto
  }
}

function festa() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const { left, top, width } = $('lacre').getBoundingClientRect();
  for (let i = 0; i < 34; i++) {
    const p = el('i', { className: 'confete' });
    p.style.left = `${left + width / 2}px`;
    p.style.top = `${top + width / 2}px`;
    p.style.background = ['#ffd54a', '#fffdf9', '#ffe68f', '#1d3f9e'][i % 4];
    document.body.append(p);
    const lado = (Math.random() - .5) * 2 * Math.min(innerWidth * .46, 330);
    const sobe = -120 - Math.random() * 240;
    const gira = (Math.random() - .5) * 1100;
    p.animate([
      { transform: 'translate(0, 0)', opacity: 1, easing: 'cubic-bezier(.1, .7, .4, 1)' },
      { transform: `translate(${lado * .75}px, ${sobe}px) rotate(${gira * .6}deg)`, opacity: 1, offset: .38, easing: 'cubic-bezier(.5, 0, .8, .6)' },
      { transform: `translate(${lado}px, ${sobe + 520}px) rotate(${gira}deg)`, opacity: 0 },
    ], 1500 + Math.random() * 900).onfinish = () => p.remove();
  }
}

$('dobra').onclick = () => aberto() ? fecha() : abre();
$('fechar').onclick = () => { fecha(); $('dobra').focus({ preventScroll: true }); $('bilhete').scrollIntoView({ block: 'nearest' }); };

$('form-pergunta').onsubmit = async e => {
  e.preventDefault();
  const texto = $('pergunta').value.trim(), fala = $('pergunta-fala');
  if (!texto) return $('pergunta').focus();
  if (await faz($('perguntar'), fala, () => chama('perguntar', { texto }))) {
    $('pergunta').value = '';
    fala.classList.remove('erro');
    fala.textContent = 'Enviada, sem o seu nome.';
  }
};
$('pergunta').oninput = () => { $('pergunta-fala').textContent = ''; };

/* ---------- sugestão ---------- */

// O que ainda não foi salvo fica guardado nesta aba, para não sumir se o celular recarregar a página.
const rascunho = {
  chave: () => `rascunho-${E.eu.id}`,
  le() { try { return sessionStorage.getItem(this.chave()); } catch { return null; } },
  guarda(texto) { try { texto === null ? sessionStorage.removeItem(this.chave()) : sessionStorage.setItem(this.chave(), texto); } catch { /* sem espaço ou bloqueado */ } },
};

let salva = '', dono;
const mudou = () => $('sugestao').value.trim() !== salva;

function desenhaSugestao() {
  const chegou = dono !== E.eu.id;
  const intocada = chegou || !mudou();
  dono = E.eu.id;
  salva = E.eu.sugestao;
  if (chegou) $('sugestao-fala').textContent = '';
  if (intocada) $('sugestao').value = (chegou && rascunho.le()) || salva;
  $('recado').hidden = !E.eu.pergunta;
  $('recado-texto').textContent = E.eu.pergunta;
  avisaSugestao();
}

function avisaSugestao() {
  $('salvar').disabled = !mudou() && !E.eu.pergunta;
  if (!mudou()) return;
  $('sugestao-fala').classList.remove('erro');
  $('sugestao-fala').textContent = 'Falta salvar.';
}

$('sugestao').oninput = () => {
  $('sugestao-fala').textContent = '';
  rascunho.guarda(mudou() ? $('sugestao').value : null);
  avisaSugestao();
};
$('form-sugestao').onsubmit = async e => {
  e.preventDefault();
  const texto = $('sugestao').value.trim(), fala = $('sugestao-fala');
  if (!(await faz($('salvar'), fala, () => chama('sugestao', { texto, pergunta: E.eu.pergunta })))) return;
  avisaSugestao();
  if (mudou()) return; // continuou escrevendo enquanto salvava
  rascunho.guarda(null);
  fala.classList.remove('erro');
  fala.textContent = texto ? 'Salva.' : 'Apagada.';
};

/* ---------- organizar ---------- */

const link = () => E.painel.link ?? location.origin;
const linkPessoal = p => `${link()}/#convite=${p.id}.${p.convite}`;
const noWhats = texto => `https://wa.me/?text=${encodeURIComponent(texto)}`;
const semSenha = () => E.painel.pessoas.filter(p => !p.entrou).map(p => p.nome);

function recadoDoGrupo() {
  const faltam = semSenha();
  const linhas = [{
    nao: 'Amigo secreto! Toque no seu nome, crie uma senha e escreva o que você quer ganhar:',
    sim: E.painel.repetido ? 'Teve outro sorteio do amigo secreto, e o nome de antes não vale mais. Entre para ver quem você tirou agora:'
      : 'Saiu o sorteio do amigo secreto! Entre com seu nome e sua senha para ver quem você tirou:',
    refazer: 'A lista do amigo secreto mudou e vai ter outro sorteio. Quem é novo, toque no seu nome e crie uma senha:',
  }[E.sorteio], link()];
  if (E.sorteio !== 'sim' && faltam.length && faltam.length < E.total - 1) linhas.push('', `Falta entrar: ${junta(faltam)}.`);
  if (linhasCombinadas().length) linhas.push('', ...linhasCombinadas());
  return linhas.join('\n');
}

async function copia(texto, aviso) {
  try { await navigator.clipboard.writeText(texto); torrada(aviso); }
  catch { torrada(texto); }
}

function textoDoSorteio() {
  const { pessoas, sorteadoEm } = E.painel;
  const faltam = semSenha();
  if (E.sorteio === 'refazer') return 'A lista mudou depois do sorteio, então o resultado não vale mais. Quando todos estiverem nela, sorteie de novo.';
  if (E.sorteio === 'sim') {
    const abriram = pessoas.filter(p => p.abriu).length;
    return `Sorteio feito em ${quando(sorteadoEm)}. ${abriram === E.total ? 'Todo mundo já abriu o papelzinho.' : `Já abriram o papelzinho: ${abriram} de ${E.total}.`}`
      + (faltam.length ? ` Sem senha: ${junta(faltam)}. Mande o link pessoal, que está em cada nome aqui embaixo.` : '');
  }
  if (E.total < 3) return 'Coloque os nomes na lista aqui embaixo. Para sortear, precisa de pelo menos 3.';
  if (!faltam.length) return 'Todo mundo já entrou. Pode sortear!';
  if (faltam.length === E.total - 1) return 'Mande o link para o grupo. Cada um entra, cria uma senha e escreve o que quer ganhar. Depois você sorteia.';
  return `${entraram(E.entraram, E.total)} ${faltam.length > 1 ? 'Faltam' : 'Falta'} ${junta(faltam)}.`;
}

function desenhaPainel() {
  const { pessoas, regras } = E.painel;
  const chamar = E.sorteio === 'nao' && semSenha().length; // o botão amarelo é o próximo passo
  $('sorteio-texto').textContent = textoDoSorteio();
  $('sortear').textContent = E.sorteio === 'nao' ? 'Sortear' : 'Sortear de novo';
  $('sortear').className = E.sorteio === 'sim' || chamar ? 'leve' : 'forte';
  $('whats').className = `botao ${chamar ? 'forte' : 'leve'}`;
  $('whats').href = noWhats(recadoDoGrupo());

  const nomeDe = id => pessoas.find(p => p.id === id).nome;
  $('combinados-resumo').textContent = naTela(linhasCombinadas().join(' · ')) || 'Ainda não combinado';
  if (!$('ajuste-combinados').open) for (const campo of ['dia', 'hora', 'lugar', 'valor']) $(campo).value = E.combinados?.[campo] ?? '';
  $('regras-resumo').textContent = regras.map(([a, b]) => `${nomeDe(a)} e ${nomeDe(b)}`).join(' · ') || 'Todo mundo pode tirar todo mundo';
  if (novidade('regras', [regras, pessoas.map(p => [p.id, p.nome])])) desenhaRegras(nomeDe);

  $('lista-titulo').textContent = `Nomes na lista: ${pessoas.length}`;
  // só refaz as linhas que mudaram, e deixa quieta a que está aberta: ela se refaz quando fechar
  const lista = $('lista');
  const linhas = pessoas.map(p => {
    const velha = $(`pessoa-${p.id}`), dados = JSON.stringify([p, E.sorteio]);
    return velha && (velha.dados === dados || velha.firstChild.open) ? velha : Object.assign(linha(p), { id: `pessoa-${p.id}`, dados });
  });
  if (linhas.length !== lista.children.length || linhas.some((l, i) => l !== lista.children[i])) lista.replaceChildren(...linhas);
}

function desenhaRegras(nomeDe) {
  $('regras').replaceChildren(...E.painel.regras.map(([a, b]) => {
    const tira = el('button', { className: 'solto', textContent: 'Tirar', ariaLabel: `Tirar a dupla ${nomeDe(a)} e ${nomeDe(b)}` });
    tira.onclick = () => faz(tira, $('regra-erro'), () => chama('juntar', { a, b }));
    return el('li', {}, el('span', { textContent: `${nomeDe(a)} e ${nomeDe(b)}` }), tira);
  }));
  for (const id of ['regra-a', 'regra-b']) {
    const atual = $(id).value;
    $(id).replaceChildren(el('option', { value: '', textContent: 'Escolha' }), ...E.painel.pessoas.map(p => el('option', { value: p.id, textContent: p.nome })));
    $(id).value = E.painel.pessoas.some(p => String(p.id) === atual) ? atual : '';
  }
}

function situacaoDe(p) {
  if (!p.entrou) return 'Ainda não entrou';
  const sugestao = p.sugeriu ? 'Já escreveu a sugestão' : 'Falta a sugestão';
  return E.sorteio === 'sim' ? `${p.abriu ? 'Já abriu' : 'Ainda não abriu'} o papelzinho · ${sugestao}` : sugestao;
}

function linha(p) {
  const nome = el('span', {}, el('b', { textContent: p.nome }), el('span', { className: `pequeno${p.entrou ? '' : ' falta'}`, textContent: situacaoDe(p) }));
  const acoes = el('div', { className: 'fila' });
  const detalhes = el('details', {}, el('summary', {}, nome, el('i', { textContent: 'Mudar' })), acoes);
  const li = el('li', {}, detalhes);
  detalhes.ontoggle = () => {
    if (!detalhes.open) { if (E.painel) desenhaPainel(); return; }
    for (const d of $('lista').querySelectorAll('details[open]')) if (d !== detalhes) d.open = false;
  };
  const age = (botao, acao, dados, aviso) => faz(botao, null, async () => {
    await chama(acao, { id: p.id, ...dados });
    detalhes.open = false;
    torrada(aviso);
  });

  const trocar = el('button', { className: 'leve', textContent: 'Trocar nome' });
  trocar.onclick = () => {
    const campo = el('input', { value: p.nome, maxLength: 40, ariaLabel: `Novo nome de ${p.nome}` });
    const ok = el('button', { className: 'forte', textContent: 'Salvar' });
    const form = el('form', {}, campo, ok);
    form.onsubmit = e => { e.preventDefault(); age(ok, 'renomear', { nome: campo.value }, 'Nome trocado.'); };
    acoes.replaceChildren(form);
    li.dados = null; // ao fechar, os outros botões voltam
    campo.select();
  };
  // ações que desfazem algo pedem um segundo toque
  const duasVezes = (texto, segundo, fn) => {
    const b = el('button', { className: 'leve', textContent: texto });
    b.onclick = () => {
      if (b.textContent === segundo) return fn(b);
      b.textContent = segundo;
      b.className = 'forte';
      setTimeout(() => { b.textContent = texto; b.className = 'leve'; }, 4000);
    };
    return b;
  };
  if (!p.admin && !p.entrou) {
    const copiar = el('button', { className: 'leve', textContent: 'Copiar link pessoal' });
    copiar.onclick = () => copia(linkPessoal(p), `Link de ${p.nome} copiado.`);
    acoes.append(el('a', {
      className: 'botao leve', target: '_blank', rel: 'noopener', textContent: 'Mandar link pessoal',
      href: noWhats(`Oi, ${p.nome}! Este link do amigo secreto é só seu, não passe para ninguém:\n${linkPessoal(p)}`),
    }), copiar);
  }
  acoes.append(trocar);
  if (!p.admin) {
    if (p.entrou) acoes.append(duasVezes('Zerar senha', 'Toque de novo para zerar',
      b => age(b, 'zerar', {}, `Senha zerada. Agora mande o link pessoal para ${p.nome} criar outra.`)));
    acoes.append(duasVezes('Tirar da lista', 'Toque de novo para tirar',
      b => age(b, 'remover', {}, `${p.nome} saiu da lista.`)));
  }
  return li;
}

$('nova-pessoa').onsubmit = async e => {
  e.preventDefault();
  const nome = $('novo-nome').value;
  if (await faz(e.target.querySelector('button'), $('lista-erro'), () => chama('adicionar', { nome }))) $('novo-nome').value = '';
  $('novo-nome').focus();
};

$('form-combinados').onsubmit = async e => {
  e.preventDefault();
  const dados = Object.fromEntries(['dia', 'hora', 'lugar', 'valor'].map(campo => [campo, $(campo).value]));
  if (await faz($('combinar'), $('combinados-erro'), () => chama('combinar', dados))) {
    $('ajuste-combinados').open = false;
    torrada('Salvo. Todo mundo vê quando entrar.');
  }
};

$('form-regra').onsubmit = async e => {
  e.preventDefault();
  if (await faz($('separar'), $('regra-erro'), () => chama('separar', { a: $('regra-a').value, b: $('regra-b').value }))) {
    $('regra-a').value = $('regra-b').value = '';
  }
};

$('copiar').onclick = () => copia(link(), 'Link copiado.');

$('sortear').onclick = () => {
  const faltam = semSenha(), nomes = E.painel.pessoas.map(p => p.nome);
  $('confirma-titulo').textContent = E.sorteio === 'nao' ? 'Sortear agora?' : 'Sortear de novo?';
  $('confirma-nomes').textContent = nomes.length > 1 ? `Entram ${nomes.length} nomes: ${junta(nomes)}.` : 'Por enquanto só tem você na lista.';
  $('confirma-refaz').hidden = E.sorteio !== 'sim';
  $('confirma-falta').textContent = faltam.length
    ? `Ainda sem senha: ${junta(faltam)}. Depois do sorteio, só dá para entrar com ${faltam.length > 1 ? 'esses nomes' : 'esse nome'} pelo link pessoal, que você manda.` : '';
  $('confirma-falta').hidden = !faltam.length;
  $('confirma').showModal();
};
$('confirma-nao').onclick = () => $('confirma').close();
$('confirma-sim').onclick = async () => {
  const deu = await faz($('confirma-sim'), null, () => chama('sortear'));
  $('confirma').close();
  if (deu) { fecha(true); torrada('Sorteado! Cada um já pode abrir o seu papelzinho.'); scrollTo({ top: 0, behavior: 'smooth' }); }
};

/* ---------- montar, entrar e sair ---------- */

for (const botao of document.querySelectorAll('.mostrar')) {
  botao.onclick = () => {
    const campos = botao.closest('form').querySelectorAll('input[autocomplete$="password"]');
    const mostra = campos[0].type === 'password';
    for (const c of campos) c.type = mostra ? 'text' : 'password';
    botao.textContent = mostra ? 'Esconder' : 'Mostrar';
  };
}
const esconde = form => { form.reset(); const b = form.querySelector('.mostrar'); if (b.textContent === 'Esconder') b.click(); };

$('montar-nomes').oninput = () => {
  const n = $('montar-nomes').value.split(/[,;\n]/).filter(x => x.trim()).length;
  $('montar-conta').textContent = n ? `Com você, ${n + 1} pessoas. Dá para colocar mais gente depois.` : '';
};
$('form-montar').onsubmit = async e => {
  e.preventDefault();
  const senha = $('montar-senha').value;
  if (senha !== $('montar-repete').value) { $('montar-erro').textContent = 'As duas senhas não são iguais.'; return; }
  const deu = await faz($('montar'), $('montar-erro'), async () => {
    try { await chama('montar', { nome: $('montar-nome').value, senha, nomes: $('montar-nomes').value }); }
    catch (e) {
      if (e.status === 409) { await atualiza(); torrada(e.message); } // alguém montou antes
      throw e;
    }
  });
  if (deu) { esconde(e.target); scrollTo(0, 0); }
};

$('voltar').onclick = () => { escolhida = null; esqueceConvite(); desenha(); };
$('form-senha').onsubmit = async e => {
  e.preventDefault();
  const erro = $('senha-erro'), senha = $('senha').value, nova = !escolhida.entrou, id = escolhida.id;
  if (nova && senha !== $('repete').value) { erro.textContent = 'As duas senhas não são iguais.'; return; }
  const deu = await faz($('entrar'), erro, async () => {
    try { await chama(nova ? 'criar' : 'entrar', { id, senha, convite: convite?.id === id ? convite.chave : undefined }); }
    catch (e) {
      if ([403, 404, 409].includes(e.status)) await atualiza(); // a situação do nome mudou enquanto a tela estava aberta
      throw e;
    }
  });
  if (deu) { esconde(e.target); scrollTo(0, 0); }
};
$('sair').onclick = () => faz($('sair'), null, async () => { await chama('sair'); dono = null; scrollTo(0, 0); });
$('tentar').onclick = () => { $('tela-falha').hidden = true; $('carregando').hidden = false; atualiza(); };
addEventListener('hashchange', () => { convite = leConvite(); escolhida = null; if (E) desenha(); });

/* ---------- manter em dia ---------- */

// Depois de 5 minutos sem ninguém mexer, o papelzinho fecha e a página para de perguntar as novidades.
// Uma aba esquecida aberta manteria o banco acordado e gastaria as horas do plano grátis.
let mexeu = Date.now();
const parado = () => Date.now() - mexeu > 5 * 60000;
for (const tipo of ['pointerdown', 'keydown', 'wheel', 'touchmove']) {
  addEventListener(tipo, () => { const voltou = parado(); mexeu = Date.now(); if (voltou) atualiza(); }, { passive: true, capture: true });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return fecha(true);
  mexeu = Date.now();
  atualiza();
});
setInterval(() => {
  if (document.hidden || !E) return;
  if (parado()) return fecha(true);
  if (!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !$('confirma').open) atualiza();
}, 30000);
atualiza();
