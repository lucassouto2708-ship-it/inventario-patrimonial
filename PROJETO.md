# PROJETO: Inventário Patrimonial (tombamento de bens)

> O código usa `Plaqueta` como nome interno (`window.Plaqueta`, prefixo `plaqueta-`). Para o usuário, o nome é Inventário Patrimonial.

> Documento de continuidade para outro desenvolvedor/agente. Leia este arquivo antes de mexer no código.

## 1. Objetivo

Sistema web para cadastro de bens móveis de uma Câmara/prefeitura (ex.: cozinha, plenário, arquivos):
preencher ficha do bem, anexar uma ou mais fotos, gerar relatório em PDF e manter um backup
trocável por arquivo JSON. Funciona **100% no navegador**, sem servidor e sem conta paga.

## 2. Estado atual (funcionando)

- [x] Campos: **Nome do relatório**, **Data da verificação**, **Nome do setor**, **Nº do patrimônio/plaqueta**, **Descrição do bem**.
- [x] Múltiplas fotos por bem; cada foto tem **número (Foto 1, Foto 2…)** e **descrição própria** (também aparece no PDF).
- [x] Por foto: **girar 90°** e **cortar (crop)** com seleção arrastável; botão “Restaurar original” no corte.
- [x] Banco local grátis **IndexedDB** (`tombamento_bens_db`, store `bens`); migração única do localStorage antigo `tombamento_bens_v2`.
- [x] PDF em estilo de inventário: faixa azul com título, `Setor:` e `N bem(ns) | Página k`; bens **empilhados um abaixo do outro**, foto(s) à esquerda e especificações à direita; assinaturas (Responsável pelo setor / Conferidor do patrimônio) só na última página.
- [x] Nome do arquivo PDF derivado do nome do relatório:
  - individual: `safeName(relatorio)-safeName(plaqueta).pdf`
  - consolidado: `safeName(relatorio)-inventario.pdf`
- [x] Botões: Gerar relatório PDF (bem atual), Salvar bem, Relatório de todos, Baixar backup (JSON), Restaurar backup, Limpar fotos, Limpar página (outro setor), Limpar bens salvos.
- [x] Câmera ao vivo (`getUserMedia`) com tratamento de erro, e upload de múltiplos arquivos.
- [x] Suíte de testes Playwright (~39 verificações, sem erros de console).

## 3. Arquivos

Veja a tabela do [README](README.md). Cada arquivo de `js/` é um script comum que publica em `window.Plaqueta`; a ordem no `index.html` importa: `jspdf`, `util`, `banco`, `relatorio`, `app`.

### Fluxo de manutenção

1. Editar `index.html`, `css/app.css` ou `js/*.js`.
2. `python testes/teste_sistema.py` e `python testes/teste_front.py` (os dois terminam com `TUDO OK`).
3. `python empacotar.py`, **sempre antes de publicar**: carimba a versão dos arquivos no `index.html` e regenera `inventario-patrimonial-offline.html`, que não se edita à mão.
4. Commit e push na `main`: o GitHub Pages publica sozinho.

## 4. Stack e restrições

- **Vanilla JS**, sem React e sem etapa de build. Fonte Inter hospedada no projeto.
- jsPDF 2.5.1 (UMD) em `js/jspdf.umd.min.js`, sem CDN.
- Persistência: IndexedDB via promessas; tudo em `js/banco.js`, que expõe `Plaqueta.banco.carregar()` e `Plaqueta.banco.salvarTudo(records, inventarios)`.
- Imagens: dataURL JPEG (~82–86%); compressão para máximo 1200px no upload/câmera.
- Responsável por não quebrar: câmera em headless/bloqueada cai para “Carregar fotos do arquivo”; jsPDF ausente cai para `window.print()` (`printFallback`).

## 5. Modelo de dados

Bem salvo (`records` no IndexedDB):

```js
{
  id: "string",
  inventarioId: "string",       // inventário (câmara) a que o bem pertence
  relatorio: "string",          // vira título do PDF e parte do nome do arquivo
  data: "AAAA-MM-DD",           // Data da verificação; sem preenchimento automático
  setor: "string",
  plaqueta: "string",           // Nº do patrimônio
  descricao: "string",
  fotos: [ Foto ],
  criadoEm: "ISO timestamp"
}
```

Foto:

```js
{
  src:    "dataURL",            // imagem exibida no app e usada no PDF (já cortada)
  orig:   "dataURL",            // original sem corte (botão Restaurar original)
  desc:   "string",             // legenda da foto no PDF
  rot:    0 | 90 | 180 | 270,   // aplicada no momento do PDF
  crop:   { x, y, w, h } | null  // recorte normalizado 0..1 sobre o original
}
```

Inventário (store `inventarios`, banco na versão 2): `{ id, nome, criadoEm }`. Bens sem inventário, de versões anteriores, entram no primeiro ao abrir.

Backup JSON: `{ app:"inventario-tombamento", versao:4, exportadoEm, inventarios:[...], records:[...] }`; backups 1 a 3, sem `inventarios`, entram no inventário aberto;
`normalizeFotos()` aceita também foto como string simples e backups antigos.

## 6. Regras visuais do PDF

- A4, margem 14mm. Topo azul `#1d4e89` completo na primeira página (resumo com bens, fotos, período e setores) e compacto nas demais.
- Bens empilhados um abaixo do outro. Em cada um: faixa `Bem N · Nº`, primeira foto à esquerda, dados à direita (patrimônio, setor, data, descrição) e as outras fotos em grade de 3, com `Foto N` e legenda.
- **Nada passa do rodapé.** O que não cabe segue na próxima página, com a faixa repetida: `(continuação)` e quais fotos estão ali (`Fotos 8 a 16 de 31`).
- Rodapé com `Página N de M`. Assinaturas (`Responsável pelo setor` e `Conferidor do patrimônio`) só na última página.
- Mexeu no desenho, rode `python testes/teste_relatorio.py`: mede a posição de cada foto e palavra no PDF gerado.

## 7. Testes

```bash
pip install playwright pillow          # usa o Chrome instalado; precisa do pdftotext (Poppler)
python testes/teste_sistema.py         # suíte original: cadastro, fotos, PDF, backup, limpezas
python testes/teste_front.py           # dados após recarregar, 320 a 1280px, tema, câmera, sem internet
```

## 8. Pendências

Os defeitos herdados da v4 (vários setores, 6 fotos ou mais, acento no nome do arquivo, ordem das fotos e duas abas) foram resolvidos até a v10.

Ideias em aberto: responsável pela guarda e estado de conservação em cada bem, busca e filtro, aviso de plaqueta repetida, exportar planilha.

## 10. Nuvem (Supabase)

- **Aparelho primeiro:** o app grava no IndexedDB e `js/nuvem.js` sincroniza depois: ao salvar, ao voltar a internet, ao abrir e a cada minuto.
- **O que mudou** é descoberto comparando a impressão de cada bem com a da última sincronização (store `sinc`). Exclusão é registrada de forma explícita (`x:b:<id>`), nunca deduzida pela falta do registro.
- **Conflitos:** edição vence exclusão; se dois aparelhos editam o mesmo bem, vale o último a sincronizar e a outra versão fica em `historico`.
- **Fotos** têm como nome o SHA-256 do conteúdo, então a mesma foto não sobe duas vezes. O app nunca apaga foto da nuvem.
- **Permissão:** cada conta nasce numa equipe própria e só vê a equipe dela (RLS). O cadastro público fica desligado.
- **Entrada:** o app nasce fechado (`body.fechado`) e só abre com uma conta aceita. Quem já entrou usa sem internet. Isso é tela; quem protege os dados é o RLS.
- **Usuário sem e-mail:** quem digita só um nome entra como `nome@usuario.invalid` (domínio reservado, `paraLogin` em `js/nuvem.js`). Nenhum e-mail é enviado.
- **Contas:** tipos Usuário (equipe própria), Equipe (mesma equipe de quem criou) e Administrador (mesma equipe, mais a gestão de usuários). A primeira conta é a principal: nenhum outro administrador a bloqueia ou troca a senha dela. Tudo pelo app, via função `contas`, que confere sessão e papel no servidor. Publicada pelo painel, com "Verify JWT" ligado.
- **Bloqueio:** `perfis.ativo = false` corta os dados na hora; o ban do Supabase impede novo login; `meta.barrado` mantém a tela fechada no aparelho. Um aparelho bloqueado enquanto está sem internet só fecha ao reconectar.
- **Testes:** `cd testes && npm install`, `node testes/regras.test.mjs` e `python testes/teste_nuvem.py` rodam o `schema.sql` real num Postgres local.
- **Plano grátis:** 500 MB de banco, 1 GB de fotos, 5 GB de tráfego por mês; o projeto é pausado após 7 dias sem uso.
- **Visita automática:** `.github/workflows/manter-ativo.yml` abre o site e consulta o banco todo dia, às 08:17 e 17:17, para o projeto não pausar. Só lê. Se falhar, o GitHub avisa por e-mail; para rodar na hora, aba Actions, **Manter Supabase ativo**, **Run workflow**.

## 9. Armadilhas conhecidas

- Nunca editar o `inventario-patrimonial-offline.html`: o `empacotar.py` sobrescreve.
- O endereço `github.io` é dividido com outros projetos da mesma conta: use sempre o prefixo `plaqueta-` em cache e localStorage.
- Nunca guardar elementos da página dentro de `records` (foi a causa da perda de dados da v4).
- O `crop` é aplicado sobre a imagem **original**; a rotação é aplicada depois, no PDF (`rotatedSrc`).
- `persist()` é assíncrono (IndexedDB); a UI usa o array `records` em memória e grava em seguida.
- O botão **Limpar bens salvos** apaga `records`; confirme e oriente baixar backup antes.
- Dados do IndexedDB ficam no perfil do navegador; limpar dados do site apaga os bens (o backup JSON é a cópia de segurança).
