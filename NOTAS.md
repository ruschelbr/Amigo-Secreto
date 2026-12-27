# Notas do projeto

Site de amigo secreto de uma família. Leia antes de mudar qualquer coisa.

## Duas regras que não mudam

1. **Quem organiza também participa do sorteio.** Nunca mostre a essa pessoa quem tirou quem: nem em log, nem em consulta ao banco, nem "só para conferir". Para testar, use um banco local.
2. **O repositório é público.** Não coloque nomes da família em código, teste, commit, imagem ou documentação. Os testes usam nomes inventados, e a lista de verdade só existe no banco.

O repositório fica público de propósito: no plano grátis, a Vercel só publica um repositório privado se o autor de cada commit for o dono do projeto.

## O pedido

- Cada pessoa entra com nome e senha e vê só quem tirou.
- A lista pode crescer, e o sorteio se refaz pelo próprio site.
- Cada pessoa escreve uma sugestão de presente, que só quem a tirou lê.
- Tem que ser grátis e fácil de publicar: Vercel com banco Neon.

## O que tem aqui

- `public/`: a página (`index.html`, `estilo.css`, `app.js`), as fontes, os ícones e a capa do link. Sem framework.
- `api/sorteio.js`: a única função. `GET` devolve o que a pessoa pode ver; `POST` recebe `{ acao, ... }`.
- `lib/roda.js`: o sorteio em si, separado para ser testado sozinho.
- `montagem.mjs`: roda no `npm run build` da Vercel e completa o endereço da capa, que o WhatsApp exige inteiro.
- `vercel.json`: cabeçalhos de segurança. O servidor local usa os mesmos.
- `testes/`: servidor local, testes do sorteio e testes de ponta a ponta.

As tabelas `pessoas`, `config` e `regras` são criadas na primeira visita. Para mudar alguma, acrescente a `TABELAS` um comando que possa rodar de novo sem estragar nada e aumente `VERSAO`.

## Decisões e motivos

- **Uma dependência só (`pg`) e nenhum framework.** O projeto precisa continuar pequeno.
- **Primeira visita monta a lista.** Quem preenche vira quem organiza.
- **Uma roda só.** O sorteio embaralha todos e cada um tira o seguinte. Ninguém tira a si mesmo e a revelação não trava no meio.
- **Duplas separadas** (`regras`) valem a partir do próximo sorteio. Se cair uma, a roda é embaralhada de novo inteira, para as permitidas continuarem com a mesma chance. O site não avisa se o sorteio de agora desobedece: isso contaria a quem organiza que um dos dois tirou o outro.
- **Lacre.** O nome só sai do servidor depois da ação `abrir`, que grava a hora da primeira vez (`aberto_em`) e o número do sorteio (`aberto_vez`).
- **Link pessoal** (`/#convite=<id>.<chave>`). Com o sorteio feito, um nome sem senha só cria uma por ele. Fica depois do `#` para não ir para os registros do servidor.
- **Par cifrado.** `pessoas.tirou` é AES-256-GCM, com a chave em `config.segredo`. Abrir a tabela no painel não entrega nada.
- **Pergunta anônima** fica na linha de quem recebe, sem dizer de quem veio. Salvar a sugestão responde.
- **Lista mudou, sorteio caducou.** O sorteio guarda os ids que participaram. Se a lista de agora é outra, todos veem "Vai ter outro sorteio".
- **Limite de tentativas.** Cada tentativa de senha é contada antes de ser conferida, para que pedidos simultâneos não furem o bloqueio.
- **Aba parada não consulta.** Depois de 5 minutos sem uso, o papelzinho fecha e a página para de pedir novidades, para não gastar as horas grátis do Neon.
- **Nada de fora.** Fontes no próprio site, e a política de segurança proíbe script e estilo embutidos no HTML.
- **Textos** em português simples, porque a família toda usa.
- **Commits** em português, em nome do dono do repositório e sem linhas de coautoria.

## Comandos

    npm install
    DATABASE_URL=postgres://usuario:senha@localhost:5432/amigo npm run dev    # http://localhost:3000
    DATABASE_URL=postgres://usuario:senha@localhost:5432/amigo npm test

`npm test` apaga as tabelas. Por isso só roda com o banco em `localhost`.
