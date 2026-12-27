# Plaqueta

Inventário patrimonial (tombamento de bens) por setor, com fotos, relatório em PDF e backup. Funciona no celular e no computador, sem cadastro e sem servidor.

**Acesso:** https://lucassouto2708-ship-it.github.io/inventario-patrimonial/

## Como usar

1. **Cadastrar:** informe o setor e a data, tire as fotos, digite o número da plaqueta e a descrição. Toque em **Salvar bem**. O setor continua preenchido para o próximo bem.
2. **Bens:** confira a lista, edite, exclua ou gere o PDF de um bem ou de todos.
3. **Backup:** baixe o arquivo JSON com frequência. Os bens ficam guardados só no aparelho e no navegador usados.

Para instalar no celular: menu do navegador, **Adicionar à tela inicial**. Depois da primeira visita, abre sem internet.

Quem usava o arquivo `tombamento-bens.html` deve baixar o backup nele e restaurar aqui: o navegador não leva os dados de um endereço para o outro.

## Desenvolvimento

Leia [PROJETO.md](PROJETO.md). Sem etapa de build: abra `index.html` ou rode `python testes/servidor.py`.

| Arquivo | Papel |
| --- | --- |
| `index.html`, `css/app.css` | Telas e visual (claro e escuro) |
| `js/banco.js` | Leitura e gravação dos dados. **É o arquivo que muda quando entrar o back-end** |
| `js/relatorio.js` | Geração do PDF |
| `js/app.js` | Formulário, fotos, corte, câmera, lista e backup |
| `js/util.js` | Funções de apoio |
| `sw.js`, `manifest.webmanifest` | Instalação no celular e uso sem internet |
| `empacotar.py` | Gera `plaqueta-offline.html`, versão em arquivo único |
| `testes/` | Testes automáticos (Playwright com o Chrome instalado) |
