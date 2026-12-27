# Amigo secreto

Cada pessoa toca no seu nome, cria uma senha, escreve o que quer ganhar e abre o papelzinho com quem tirou.

![Capa do site](public/capa.png)

- **Sorteio pelo site**, com quantos nomes quiser. Entrou mais gente, é só sortear de novo.
- **Sugestão de presente** que só quem tirou a pessoa lê, e **pergunta anônima** para tirar dúvidas.
- **Papelzinho com lacre:** se alguém abrir o seu antes de você, você descobre.
- **Duplas que não podem se tirar**, como casais.
- **Dia, lugar e valor do presente**, com contagem dos dias que faltam.

## Colocar no ar, de graça (Vercel + Neon)

1. Em https://vercel.com/new, entre com sua conta do GitHub, importe este repositório e toque em **Deploy**. Não precisa mudar nenhuma opção.
2. No projeto criado, abra **Storage** e crie um banco **Neon** no plano **Free**. Na região, escolha **Washington, D.C.**, a mesma do site, para ele ficar rápido. Conecte o banco ao projeto.
3. Em **Deployments**, abra o menu da última publicação e escolha **Redeploy**. Só publicações novas enxergam o banco.
4. Abra o endereço do projeto (em **Domains**, terminado em `.vercel.app`) e preencha a página **Monte o amigo secreto** *antes* de mandar o link. Quem preenche vira quem organiza.
5. Em **Organizar**, toque em **Mandar no WhatsApp**.

**Deixe este repositório público.** No plano grátis, a Vercel só publica um repositório privado quando o autor de cada commit é o dono do projeto. O código não tem nomes nem senhas: isso fica no banco.

Depois disso, cada mudança enviada para o GitHub publica uma versão nova sozinha. Senhas, sugestões e sorteio continuam no banco.

### Por que o Neon

O site precisa de um banco Postgres para guardar senhas, sugestões e sorteio. O Neon se liga à Vercel em poucos toques e acorda sozinho quando alguém entra. O plano grátis dá 100 horas de processamento por mês, e o site para de consultar o banco quando ninguém está mexendo.

O Supabase também tem plano grátis, mas pausa o projeto depois de uma semana com pouco uso, e alguém precisa religar no painel. Este site não foi testado com ele.

## No dia a dia

**Entrou mais um nome.** Em **Organizar**, coloque o nome e toque em **Sortear de novo**. Até lá, o resultado antigo fica escondido para todo mundo. Quem já tinha aberto o papelzinho é avisado de que o nome mudou.

**Alguém esqueceu a senha.** Em **Organizar**, toque em **Mudar** ao lado do nome e em **Zerar senha**. Depois mande o **link pessoal**, que aparece no mesmo lugar. A pessoa cria outra senha e continua com o mesmo sorteado.

**Alguém não entrou antes do sorteio.** Mande o link pessoal dessa pessoa. Depois do sorteio, um nome sem senha só entra por ele, para ninguém abrir o papelzinho no lugar do dono.

## Se algo der errado

Quase tudo se resolve no próprio site, em **Organizar**. Mexa no banco só quando não houver outro jeito.

### O site não abre

- **"Falta ligar o banco de dados":** na Vercel, confira em **Storage** se o banco continua conectado ao projeto. Depois, em **Deployments**, faça um **Redeploy**.
- **"O site não conseguiu falar com o banco":** espere um minuto e toque em **Tentar de novo**. Se continuar, abra o banco no Neon e veja se tem algum aviso.
- **Parou depois de uma mudança no código:** em **Deployments**, abra o menu **⋯** da publicação anterior e escolha **Instant Rollback**. O site volta em segundos, e o banco não muda.

### Mexer no banco

Na Vercel, abra **Storage**, o banco e **Open in Neon**. No Neon, abra **SQL Editor**, cole o comando e toque em **Run**.

**Antes de mudar qualquer coisa, faça uma cópia.** No Neon, abra **Backup & Restore** e toque em **Create snapshot**. O plano grátis guarda uma.

**Ver como está, sem estragar a surpresa.** Este comando só olha:

    select nome, admin as organiza, senha is not null as tem_senha, sugestao <> '' as tem_sugestao from pessoas order by nome;

Prefira ele a abrir a tabela `pessoas`, que mostra as sugestões e as perguntas de todo mundo.

**Quem organiza esqueceu a própria senha.** Rode a linha abaixo e, logo em seguida, entre no site e crie outra. O resto continua igual.

    update pessoas set senha = null where admin;

**"Muitas tentativas".** O bloqueio passa sozinho em alguns minutos. Para liberar na hora:

    update pessoas set erros = 0, bloqueada_ate = null;

**Apagou ou mudou algo sem querer.** Em **Backup & Restore**, o Neon volta o banco para qualquer momento das últimas 6 horas. O que a família fez depois desse momento se perde.

**Começar do zero.** Esta linha apaga tudo: nomes, senhas, sugestões e sorteio.

    drop table if exists regras, pessoas, config;

Não mexa na tabela `config` nem na coluna `tirou`. Ali ficam a chave e o resultado do sorteio, e mudar qualquer uma estraga o resultado.

## Quem consegue ver o quê

- Quem tem o link vê a lista de nomes e quais já têm senha.
- Cada pessoa vê só quem ela tirou e a sugestão dessa pessoa. Quem recebe uma pergunta não fica sabendo de quem veio.
- Quem organiza vê quem já entrou, quem já escreveu a sugestão e quem já abriu o papelzinho. Não vê os pares, as sugestões nem as perguntas.
- O nome sorteado só sai do servidor quando o papelzinho é aberto. A hora da primeira vez fica escrita do lado de fora: é o lacre.

Dois limites, para ninguém ter surpresa:

- Quem organiza consegue zerar a senha de alguém e entrar no lugar da pessoa. Ela percebe, porque a senha dela para de funcionar.
- No banco, os pares ficam cifrados, mas a chave está lá também. O dono do projeto na Vercel conseguiria abrir os pares se fizesse isso de propósito.

## Rodar no computador

Antes de mudar o código, leia as [notas do projeto](NOTAS.md).

Precisa de Node 22 ou mais novo e de um Postgres local. Os testes apagam as tabelas, então só rodam com o banco em `localhost`.

    npm install
    DATABASE_URL=postgres://usuario:senha@localhost:5432/amigo npm run dev    # http://localhost:3000
    DATABASE_URL=postgres://usuario:senha@localhost:5432/amigo npm test
