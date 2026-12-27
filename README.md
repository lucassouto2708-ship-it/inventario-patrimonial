# Inventário Patrimonial

Tombamento de bens por câmara e por setor, com fotos, relatório em PDF e backup. Funciona no celular e no computador, com login. Os mesmos inventários aparecem em todos os aparelhos.

**Acesso:** https://lucassouto2708-ship-it.github.io/inventario-patrimonial/

## Como usar

1. **Inventários:** na barra azul do topo, crie um inventário para cada câmara e troque entre eles. Cada um tem a sua lista, o seu relatório e o seu backup.
2. **Cadastrar:** informe o setor e a data, tire as fotos, digite o número da plaqueta e a descrição. Toque em **Salvar bem**. O setor continua preenchido para o próximo bem.
3. **Bens:** confira a lista, edite, exclua ou gere o PDF de um bem ou de todos.
4. **Backup:** baixe o do inventário aberto ou o de todos, com frequência.

5. **Conta:** o primeiro acesso pede login. Depois, o cadastro continua funcionando sem internet e é enviado quando a conexão volta.

6. **Usuários (administrador):** crie contas com nome de usuário ou e-mail, sem verificação, e escolha o tipo: Usuário, Equipe ou Administrador.

Para instalar no celular: botão **Instalar** no aviso do topo ou na aba Backup. No iPhone, Compartilhar e **Adicionar à Tela de Início**. Depois da primeira visita, abre sem internet.

Quem usava o arquivo `tombamento-bens.html` deve baixar o backup nele e restaurar aqui: o navegador não leva os dados de um endereço para o outro.

## Desenvolvimento

Leia [PROJETO.md](PROJETO.md). Sem etapa de build: abra `index.html` ou rode `python testes/servidor.py`.

| Arquivo | Papel |
| --- | --- |
| `index.html`, `css/app.css` | Telas e visual (claro e escuro) |
| `js/banco.js` | Dados no aparelho (IndexedDB) |
| `js/nuvem.js`, `js/config.js` | Login e sincronização com o Supabase |
| `supabase/schema.sql` | Tabelas, permissões e bucket de fotos |
| `supabase/functions/contas` | Criar contas, trocar senha e bloquear (só administrador) |
| `js/relatorio.js` | Geração do PDF |
| `js/app.js` | Formulário, fotos, corte, câmera, lista e backup |
| `js/util.js` | Funções de apoio |
| `sw.js`, `manifest.webmanifest` | Instalação no celular e uso sem internet |
| `empacotar.py` | Gera `inventario-patrimonial-offline.html`, versão em arquivo único |
| `testes/` | Testes automáticos (Playwright com o Chrome instalado) |
