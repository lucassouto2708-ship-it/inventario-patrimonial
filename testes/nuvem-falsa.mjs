// Imita o pedaço do Supabase que o app usa (login, dados e fotos), rodando supabase/schema.sql num Postgres local (PGlite).
// Serve também o site, com js/config.js apontando para cá. Uso: node testes/nuvem-falsa.mjs [porta]
import { PGlite } from '@electric-sql/pglite'
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const RAIZ = fileURLToPath(new URL('../', import.meta.url))

export async function criarBanco() {
  const db = new PGlite()
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create schema storage;
    grant usage on schema public, auth, storage to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, created_at timestamptz default clock_timestamp());
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, unique (bucket_id, name));
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
    alter table storage.objects enable row level security;
    grant all on storage.objects to anon, authenticated;
  `)
  const schema = await readFile(RAIZ + 'supabase/schema.sql', 'utf8')
  await db.exec(schema)
  await db.exec(schema) // tem de poder rodar de novo
  let vez = Promise.resolve()
  // Roda como a API faria: papel e usuário trocados só dentro da transação.
  const como = (usuario, sql, p = []) => {
    const r = vez.then(() => db.transaction(async tx => {
      const servico = usuario === 'servico'
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [servico ? '' : usuario || ''])
      await tx.exec(`set local role ${servico ? 'service_role' : usuario ? 'authenticated' : 'anon'}`)
      return (await tx.query(sql, p)).rows
    }))
    vez = r.catch(() => {})
    return r
  }
  const admin = (sql, p = []) => { const r = vez.then(() => db.query(sql, p)).then(x => x.rows); vez = r.catch(() => {}); return r }
  return { como, admin }
}

const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }

async function servir(porta) {
  const { como, admin } = await criarBanco()
  const contas = {}, arquivos = new Map(), contagem = { envios: 0, downloads: 0 }
  let foraDoAr = false
  for (const email of ['ana@exemplo.test', 'bia@exemplo.test']) {
    contas[email] = { id: (await admin(`insert into auth.users (email) values ($1) returning id`, [email]))[0].id, senha: 'senha-de-teste-1' }
  }
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  const sessao = email => {
    const exp = Math.floor(Date.now() / 1000) + 3600, id = contas[email].id
    return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, exp, role: 'authenticated', aud: 'authenticated' })}.${b64('x')}`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: email, user: { id, email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } }
  }

  // Roda o código real da Edge Function, trocando só o import e o Deno.
  let contasFn
  const fonte = (await readFile(RAIZ + 'supabase/functions/contas/index.ts', 'utf8')).replace(/^import .*$/m, '')
  new Function('createClient', 'Deno', fonte)(createClient, { serve: f => { contasFn = f }, env: { get: k => ({ SUPABASE_URL: `http://127.0.0.1:${porta}`, SUPABASE_SERVICE_ROLE_KEY: 'servico' })[k] } })
  const porId = id => Object.entries(contas).find(([, c]) => c.id === id)

  http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), q = url.searchParams, rota = decodeURIComponent(url.pathname)
    const partes = []; for await (const c of req) partes.push(c)
    const corpo = Buffer.concat(partes)
    const responder = (cod, dado, tipo = 'application/json') => { res.writeHead(cod, { 'content-type': tipo, 'cache-control': 'no-cache' }); res.end(Buffer.isBuffer(dado) ? dado : JSON.stringify(dado)) }
    let usuario = null, m
    if (req.headers.authorization === 'Bearer servico') usuario = 'servico'
    else try { usuario = JSON.parse(Buffer.from((req.headers.authorization || '').split('.')[1], 'base64url')).sub } catch {}
    try {
      if (rota === '/teste/fora') { foraDoAr = q.get('v') === '1'; return responder(200, {}) }
      if (rota === '/teste/sql') return responder(200, await admin(corpo.toString()))
      if (rota === '/teste/contagem') return responder(200, contagem)
      if (foraDoAr && /^\/(auth|rest|storage|functions)\/v1/.test(rota)) return req.socket.destroy()

      if (rota === '/functions/v1/contas') {
        const r = await contasFn(new Request('http://x' + rota, { method: req.method, headers: { authorization: req.headers.authorization || '' }, body: req.method === 'POST' ? corpo : undefined }))
        res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text())
      }
      m = rota.match(/^\/auth\/v1\/admin\/users(?:\/(.+))?$/)
      if (m) {
        if (usuario !== 'servico') return responder(403, { msg: 'not admin' })
        const b = corpo.length ? JSON.parse(corpo) : {}
        if (req.method === 'GET') return responder(200, { users: Object.entries(contas).map(([e, c]) => ({ ...sessao(e).user, last_sign_in_at: c.entrou })), aud: 'authenticated' })
        if (req.method === 'POST') {
          if (!/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*$/.test(b.email) || b.email_confirm !== true) return responder(400, { code: 'validation_failed', msg: 'Unable to validate email address: invalid format' })
          if (contas[b.email]) return responder(422, { code: 'email_exists', error_code: 'email_exists', msg: 'A user with this email address has already been registered' })
          contas[b.email] = { id: (await admin(`insert into auth.users (email) values ($1) returning id`, [b.email]))[0].id, senha: b.password }
          return responder(200, sessao(b.email).user)
        }
        const [email, c] = porId(m[1])
        if (b.password) c.senha = b.password
        if (b.ban_duration) c.banida = b.ban_duration !== 'none'
        return responder(200, sessao(email).user)
      }
      if (rota === '/auth/v1/token') {
        const b = JSON.parse(corpo), conta = contas[b.email || b.refresh_token]
        if (conta?.banida) return responder(400, { code: 'user_banned', error_code: 'user_banned', msg: 'User is banned' })
        if (q.get('grant_type') === 'refresh_token') return responder(200, sessao(b.refresh_token))
        if (contas[b.email]?.senha !== b.password) return responder(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' })
        conta.entrou = new Date().toISOString()
        return responder(200, sessao(b.email))
      }
      if (rota === '/auth/v1/logout') return res.writeHead(204).end()
      if (rota === '/auth/v1/user') {
        if (!porId(usuario)) return responder(401, { msg: 'invalid JWT' })
        const [email, c] = porId(usuario)
        if (req.method === 'PUT') c.senha = JSON.parse(corpo).password
        return responder(200, sessao(email).user)
      }

      m = rota.match(/^\/rest\/v1\/(equipes|perfis|inventarios|bens|historico)$/)
      if (m) {
        const t = m[1], cond = [], p = [], um = (req.headers.accept || '').includes('pgrst.object')
        for (const [k, v] of q) if (/^[a-z_]+$/.test(k) && !['select', 'order', 'limit', 'on_conflict', 'columns'].includes(k)) {
          const [op, ...r] = v.split('.'); p.push(r.join('.')); cond.push(`${k} ${{ eq: '=', gt: '>' }[op]} $${p.length}`)
        }
        const onde = cond.length ? ' where ' + cond.join(' and ') : ''
        let sql
        if (req.method === 'GET') sql = `select to_jsonb(t) j from (select * from public.${t}${onde}${q.get('order') ? ' order by ' + q.get('order').split('.')[0] : ''} limit ${+q.get('limit') || 1000}) t`
        else if (req.method === 'DELETE') sql = `with x as (delete from public.${t}${onde} returning *) select to_jsonb(x) j from x`
        else {
          const b = JSON.parse(corpo), cols = Object.keys(b).filter(c => /^[a-z_]+$/.test(c)); p.push(JSON.stringify(b)); const n = p.length
          sql = req.method === 'POST'
            ? `with x as (insert into public.${t} (${cols}) select ${cols} from jsonb_populate_record(null::public.${t}, $${n}::jsonb) on conflict (${q.get('on_conflict')}) do update set ${cols.map(c => `${c}=excluded.${c}`)} returning *) select to_jsonb(x) j from x`
            : `with x as (update public.${t} set ${cols.map(c => `${c}=(select ${c} from jsonb_populate_record(null::public.${t}, $${n}::jsonb))`)}${onde} returning *) select to_jsonb(x) j from x`
        }
        const linhas = (await como(usuario, sql, p)).map(r => r.j)
        if (um) return linhas.length === 1 ? responder(200, linhas[0]) : responder(406, { code: 'PGRST116', message: 'not one row' })
        return responder(200, linhas)
      }

      m = rota.match(/^\/storage\/v1\/object\/(?:authenticated\/)?fotos\/(.+)$/)
      if (m) {
        const nome = m[1]
        if (req.method === 'GET') {
          const r = await como(usuario, `select 1 from storage.objects where bucket_id='fotos' and name=$1`, [nome])
          if (!r.length) return responder(400, { statusCode: '404', error: 'not_found', message: 'Object not found' })
          contagem.downloads++
          const a = arquivos.get(nome); return responder(200, a.dado, a.tipo)
        }
        try { await como(usuario, `insert into storage.objects (bucket_id, name) values ('fotos', $1)`, [nome]) }
        catch (e) { return e.code === '23505' ? responder(400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' }) : responder(400, { statusCode: '403', error: 'Unauthorized', message: e.message }) }
        // supabase-js manda Blob como multipart
        const tipo = req.headers['content-type'] || ''
        const form = tipo.startsWith('multipart') ? await new Response(corpo, { headers: { 'content-type': tipo } }).formData() : null
        const arq = form ? [...form.values()].find(v => typeof v !== 'string') : null
        arquivos.set(nome, { dado: arq ? Buffer.from(await arq.arrayBuffer()) : corpo, tipo: arq ? arq.type : tipo })
        contagem.envios++
        return responder(200, { Id: randomUUID(), Key: 'fotos/' + nome })
      }
      if (/^\/(auth|rest|storage)\/v1/.test(rota)) return responder(501, { message: 'não imitado: ' + req.method + ' ' + rota })

      if (rota === '/js/config.js') return responder(200, Buffer.from(`window.Plaqueta=window.Plaqueta||{};window.Plaqueta.config={url:location.origin,chave:"teste"};`), 'text/javascript')
      const arq = path.join(RAIZ, rota === '/' ? 'index.html' : rota)
      if (!arq.startsWith(path.normalize(RAIZ))) return responder(403, {})
      responder(200, await readFile(arq), TIPOS[path.extname(arq)] || 'application/octet-stream')
    } catch (e) {
      if (e.code === 'ENOENT') return responder(404, {})
      responder(e.code === '42501' ? 403 : 400, { code: e.code, message: e.message })
    }
  }).listen(porta, '127.0.0.1', () => console.log('pronto'))
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) servir(+process.argv[2] || 8860)
