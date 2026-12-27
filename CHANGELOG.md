# Histórico de versões

## v10 (27/12/2026)

- **Relatório em PDF redesenhado:** fotos em grade, quantas páginas forem necessárias, continuação identificada, resumo no topo e página N de M.
- Cada bem mostra o próprio setor; antes, todos saíam com o setor do primeiro.
- Nome do arquivo sem quebra nos acentos e fotos na ordem em que foram escolhidas.

## v9 (27/12/2026)

- **Usuário não precisa de e-mail:** basta um nome, e nada é enviado nem verificado.
- **Administrador cria outro administrador**, com o mesmo acesso.
- **Aba Usuários**, com tipo de conta e último login de cada um.

## v8 (27/12/2026)

- **Login obrigatório:** a primeira tela de quem abre o link é a de entrada.
- **Contas de acesso dentro do app:** o administrador cria contas, define se a pessoa vê só os inventários dela ou os mesmos que ele, redefine senha e bloqueia.
- Quem tinha bens guardados sem conta pode baixar o backup na tela de entrada ou enviá-los ao entrar.

## v7 (27/12/2026)

- **Conta e nuvem:** os mesmos inventários e fotos em todos os aparelhos, com cada conta isolada das outras.
- Continua funcionando sem internet e sem conta; o que faltar é enviado quando a conexão volta.
- Histórico de alterações no servidor.
- Duas abas abertas não apagam mais o que a outra gravou.
- Backup restaurado só aceita imagens embutidas.

## v6 (27/12/2026)

- **Vários inventários no mesmo aparelho**, um por câmara: criar, trocar, renomear e excluir pela barra do topo. Lista, relatório e limpeza valem só para o inventário aberto.
- Backup do inventário aberto ou de todos. Backups antigos continuam aceitos.
- Botão para instalar como aplicativo, com orientação para iPhone.
- Nome do sistema: Inventário Patrimonial.
- Se o banco não abrir, o app avisa e não grava, para não apagar o que já existe.

## v5: Plaqueta (27/12/2026)

- Front-end novo, pensado primeiro para o celular: abas Cadastrar, Bens e Backup, botão Salvar sempre visível, botões de 44px ou mais, tema claro e escuro.
- **Correção de perda de dados:** gerar um PDF de bens salvos com foto e depois salvar outro bem esvaziava o banco ao recarregar a página.
- Gravação agora é tudo ou nada: se falhar, o que já estava salvo permanece.
- Código separado em `banco.js`, `relatorio.js`, `app.js` e `util.js`, preparado para o back-end.
- Instalável no celular e disponível sem internet no GitHub Pages.
- Campos, regras, PDF e formato do backup seguem iguais aos da v4.

## v4

- Persistência migrada para **IndexedDB** (banco local grátis); migra o localStorage antigo uma vez.
- Corte (crop) de foto com modal de seleção e restauração do original.
- Layout do PDF alterado para **bens empilhados verticalmente**; fotos à esquerda, especificações à direita.
- Botões de limpeza: **Limpar fotos**, **Limpar página (outro setor)**, **Limpar bens salvos**.
- jsPDF **embutido** no HTML final (funciona offline); fonte mantém CDN para desenvolvimento.
- Suíte Playwright ampliada (~39 verificações).

## v3

- Campo renomeado para **Data da verificação**, sem preenchimento automático.
- **Nome do relatório** alimenta o nome do arquivo PDF.
- PDF no estilo do anexo do usuário (faixa azul, caixas, assinaturas na última página).
- Múltiplas fotos por bem, cada uma com número e descrição; giro de 90°.

## v2

- Galeria com múltiplas fotos, exclusão individual, badge “N fotos”.
- Backup JSON com array de fotos; PDF consolidado com continuação de páginas.

## v1

- Primeira versão: formulário, uma foto, geração de PDF, salvamento em localStorage, câmera/upload e fallback de impressão.
