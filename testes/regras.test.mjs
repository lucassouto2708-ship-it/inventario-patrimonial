// Permissões do banco: ninguém vê nem grava fora da própria equipe. Uso: node testes/regras.test.mjs
import { criarBanco } from './nuvem-falsa.mjs'
const { como, admin } = await criarBanco()
let falhas = 0
const ok = (n, c, x = '') => { console.log((c ? 'ok    ' : 'FALHA ') + n, x); if (!c) falhas++ }
const nega = async (n, f) => { try { const r = await f(); ok(n, Array.isArray(r) && r.length === 0, 'devolveu ' + JSON.stringify(r)) } catch (e) { ok(n, ['42501', '23503'].includes(e.code), e.code) } }
const conta = async e => (await admin(`insert into auth.users (email) values ($1) returning id`, [e]))[0].id
const ana = await conta('ana@x'), bia = await conta('bia@x'), caio = await conta('caio@x')
const eq = async u => (await admin(`select equipe_id from perfis where id=$1`, [u]))[0].equipe_id
const eA = await eq(ana), eB = await eq(bia)
ok('cada conta nasce em equipe própria', eA !== eB)

await como(ana, `insert into inventarios (id, nome) values ('i1','Câmara A')`)
await como(ana, `insert into bens (id, inventario_id, plaqueta) values ('b1','i1','1')`)
await como(ana, `insert into storage.objects (bucket_id, name) values ('fotos', $1)`, [eA + '/a.jpg'])
ok('dona vê o que gravou', (await como(ana, `select * from bens`)).length === 1)
for (const t of ['equipes', 'perfis', 'inventarios', 'bens', 'historico']) await nega(`sem login não lê ${t}`, () => como(null, `select * from ${t}`))
await nega('sem login não grava', () => como(null, `insert into inventarios (equipe_id,id,nome) values ('${eA}','z','z') returning id`))
await nega('sem login não vê fotos', () => como(null, `select * from storage.objects`))
await nega('outra conta não lê bens', () => como(bia, `select * from bens`))
await nega('outra conta não lê inventários', () => como(bia, `select * from inventarios`))
await nega('outra conta não altera', () => como(bia, `update bens set plaqueta='x' returning id`))
await nega('outra conta não grava na equipe alheia', () => como(bia, `insert into inventarios (equipe_id,id,nome) values ('${eA}','z','z') returning id`))
await nega('não dá para mudar um registro de equipe', () => como(ana, `update inventarios set equipe_id='${eB}' returning id`))
await nega('outra conta não vê a foto', () => como(bia, `select * from storage.objects`))
await nega('outra conta não envia foto na pasta alheia', () => como(bia, `insert into storage.objects (bucket_id,name) values ('fotos','${eA}/b.jpg') returning id`))
await nega('ninguém apaga de vez', () => como(ana, `delete from bens returning id`))
await nega('ninguém troca a própria equipe', () => como(bia, `update perfis set equipe_id='${eA}' returning id`))
await nega('app não chama função de administrador', () => como(bia, `select privado.juntar_na_equipe('bia@x','ana@x')`))
await nega('histórico não pode ser forjado', () => como(ana, `insert into historico (equipe_id,tabela,registro_id,antes) values ('${eA}','bens','b1','{}') returning id`))

await como(bia, `insert into inventarios (id, nome) values ('i1','Câmara B')`)
ok('mesmo id em equipes diferentes não colide', (await admin(`select * from inventarios where id='i1'`)).length === 2)
await como(ana, `update bens set plaqueta='2' where id='b1'`)
const h = await como(ana, `select * from historico`)
ok('histórico guarda o valor anterior e o autor', h.length === 1 && h[0].antes.plaqueta === '1' && h[0].mudado_por === ana)
await como(ana, `update inventarios set excluido=true where id='i1'`)
await como(ana, `insert into bens (id, inventario_id) values ('b2','i1')`)
ok('bem novo traz de volta o inventário excluído', !(await como(ana, `select excluido from inventarios`))[0].excluido)
ok('primeira conta é administradora, as outras não', (await admin(`select string_agg(papel, ',' order by email) p from perfis`))[0].p === 'admin,membro,membro')
await nega('ninguém se promove a administrador', () => como(bia, `update perfis set papel='admin' returning id`))
await admin(`update perfis set ativo=false where id=$1`, [bia])
await nega('conta bloqueada não lê mais nada', () => como(bia, `select * from inventarios`))
await nega('conta bloqueada não grava', () => como(bia, `insert into inventarios (equipe_id,id,nome) values ('${eB}','z','z') returning id`))
await admin(`update perfis set ativo=true where id=$1`, [bia])
ok('desbloqueada volta a ver o que era dela', (await como(bia, `select * from inventarios`)).length === 1)
await admin(`select privado.juntar_na_equipe('caio@x','ana@x')`)
ok('colega de equipe vê os mesmos bens', (await como(caio, `select * from bens`)).length === 2)
console.log(falhas ? falhas + ' FALHAS' : 'TUDO OK'); process.exit(falhas ? 1 : 0)
