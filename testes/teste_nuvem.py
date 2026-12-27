"""Nuvem: tela de entrada, contas criadas no app, dois aparelhos na mesma conta, sem internet, conflitos, exclusões, troca de conta e segurança dos dados locais.
Usa testes/nuvem-falsa.mjs (Postgres local com as regras reais). Antes: cd testes && npm install
Uso: python testes/teste_nuvem.py
"""
import base64, json, pathlib, socket, subprocess, sys, tempfile, urllib.parse, urllib.request
from PIL import Image
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")
AQUI = pathlib.Path(__file__).resolve().parent
with socket.socket() as s:
    s.bind(("127.0.0.1", 0)); PORTA = s.getsockname()[1]
URL = f"http://127.0.0.1:{PORTA}"
srv = subprocess.Popen(["node", str(AQUI / "nuvem-falsa.mjs"), str(PORTA)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8")
assert "pronto" in srv.stdout.readline(), "nuvem de teste não subiu"
TMP = pathlib.Path(tempfile.mkdtemp(prefix="nuvem-"))
FOTOS = []
for i, cor in enumerate([(34, 86, 140), (15, 118, 110), (150, 60, 30)]):
    FOTOS.append(str(TMP / f"f{i}.jpg")); Image.effect_noise((900, 650), 40 + i * 9).convert("RGB").save(FOTOS[-1])
falhas, perguntas, resposta = [], [], [True]


def ok(nome, cond, extra=""):
    print(("ok    " if cond else "FALHA ") + nome, extra, flush=True)
    if not cond:
        falhas.append(nome)


def pedir(rota, dado=None):
    return json.loads(urllib.request.urlopen(urllib.request.Request(URL + rota, data=dado.encode() if dado else None)).read())


sql = lambda s: pedir("/teste/sql", s)
fora = lambda v: pedir(f"/teste/fora?v={int(v)}")


def aparelho(b, celular=False, sw="block"):
    c = b.new_context(accept_downloads=True, service_workers=sw, **(dict(viewport={"width": 375, "height": 760}, is_mobile=True, has_touch=True) if celular else dict(viewport={"width": 1280, "height": 900})))
    g = c.new_page()
    g.on("dialog", lambda d: (perguntas.append(d.message), d.accept() if resposta[0] else d.dismiss()))
    g.on("pageerror", lambda e: falhas.append(f"erro de página: {e}"))
    g.goto(URL); pronto(g)
    return g


def pronto(g):
    g.wait_for_function("window.__app && document.querySelector('.g-empty') && !btnConta.hidden && nuvemTexto.textContent!='Tombamento de bens'")


def na_entrada(g):
    return g.locator("#frmEntrar").is_visible() and not g.locator("main").is_visible() and not g.locator(".topo").is_visible()


def texto(g):
    return g.inner_text("#nuvemTexto")


def espera(g, t, ms=20000):
    g.wait_for_function("t => nuvemTexto.textContent.includes(t)", arg=t, timeout=ms)


def sinc(g):
    """Sincroniza até o fim, mesmo que já houvesse um ciclo rodando."""
    for _ in range(2):
        g.evaluate("Plaqueta.nuvem.sincronizar()"); g.wait_for_function("btnConta.dataset.tipo!='trabalhando'")


def entrar(g, email="ana@exemplo.test", senha="senha-de-teste-1", esperar=True):
    g.fill("#cEmail", email); g.fill("#cSenha", senha); g.click("#frmEntrar [type=submit]")
    if esperar:
        g.wait_for_selector("main", state="visible"); espera(g, "Salvo na nuvem")


def ir(g, aba):
    if g.locator(".abas").is_visible():
        g.click(f".abas [data-ir={aba}]")


def bem(g, n, fotos=(), setor="Plenário"):
    ir(g, "cadastro")
    if not g.evaluate("grpSetor.open"):
        g.click("#grpSetor summary")
    g.fill("#fSetor", setor); g.fill("#fData", "2026-12-02"); g.fill("#fPlaqueta", str(n)); g.fill("#fDescricao", f"Mesa {n}")
    for i, f in enumerate(fotos):
        g.set_input_files("#fileFoto", f); g.wait_for_function(f"document.querySelectorAll('.g-item').length=={i + 1}")
    g.click("#btnSalvar"); g.wait_for_timeout(120)


def novo(g, nome):
    g.click("#btnInv"); g.fill("#invCampo", nome); g.click("#invSalvar"); g.wait_for_timeout(120)


def editar(g, n, desc):
    ir(g, "bens"); g.click(f"[aria-label='Editar bem Nº {n}']"); g.fill("#fDescricao", desc); g.click("#btnSalvar"); g.wait_for_timeout(120)


def excluir(g, n):
    ir(g, "bens"); g.click(f"[aria-label='Excluir bem Nº {n}']"); g.wait_for_timeout(120)


def bens(g):
    return g.evaluate("window.__app.getRecords().map(r=>r.plaqueta+':'+r.descricao).sort()")


def invs(g):
    return g.evaluate("window.__app.getInventarios().map(i=>i.nome).sort()")


try:
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome")

        # ---- Primeiro acesso: o que já estava no celular sobe ----
        cel = aparelho(b, True)
        ok("quem abre o link cai na tela de login", na_entrada(cel) and not cel.locator(".abas").is_visible() and not cel.locator("#entradaAviso").is_visible())
        # Bens de quando o app não tinha login, guardados neste aparelho
        d64 = lambda f: "data:image/jpeg;base64," + base64.b64encode(pathlib.Path(f).read_bytes()).decode()
        ft = lambda f: {"src": d64(f), "orig": d64(f), "desc": "", "rot": 0, "crop": None}
        antigo = TMP / "antigo.json"
        antigo.write_text(json.dumps({"versao": 4, "inventarios": [{"id": "inv-a", "nome": "Câmara de Santa Rita"}], "records": [
            {"id": "a1", "inventarioId": "inv-a", "data": "2026-12-02", "setor": "Plenário", "plaqueta": "1", "descricao": "Mesa 1", "fotos": [ft(FOTOS[0]), ft(FOTOS[1])]},
            {"id": "a2", "inventarioId": "inv-a", "data": "2026-12-02", "setor": "Plenário", "plaqueta": "2", "descricao": "Mesa 2", "fotos": [ft(FOTOS[0])]}]}), encoding="utf-8")
        cel.set_input_files("#fileRestore", str(antigo)); cel.wait_for_function("__app.getRecords().length==2"); cel.wait_for_timeout(300); cel.reload(); pronto(cel)
        ok("avisa dos bens do aparelho e oferece backup", na_entrada(cel) and "2 bens" in cel.inner_text("#entradaAviso") and cel.locator("#btnBackupEntrada").is_visible())
        entrar(cel, senha="errada", esperar=False); cel.wait_for_function("entrarErro.textContent")
        ok("senha errada avisa e não abre", "incorretos" in cel.inner_text("#entrarErro") and na_entrada(cel))
        resposta[0] = False; perguntas.clear(); entrar(cel, esperar=False); cel.wait_for_timeout(500)
        ok("pergunta antes de subir os bens; recusar não sobe nem abre", len(perguntas) == 1 and not sql("select 1 from bens") and na_entrada(cel))
        resposta[0] = True; entrar(cel)
        linha = sql("select * from bens where plaqueta='1'")[0]
        ok("bens e fotos sobem", len(sql("select 1 from bens")) == 2 and len(linha["fotos"]) == 2)
        ok("foto repetida sobe uma vez só", pedir("/teste/contagem")["envios"] == 2)
        ok("inventário vazio de fábrica não sobe", [x["nome"] for x in sql("select nome from inventarios")] == ["Câmara de Santa Rita"])

        # ---- Segundo aparelho ----
        pc = aparelho(b); entrar(pc)
        ok("computador recebe tudo", bens(pc) == ["1:Mesa 1", "2:Mesa 2"] and invs(pc) == ["Câmara de Santa Rita"], str(invs(pc)))
        ok("fotos chegam idênticas", pc.evaluate("window.__app.getRecords()[0].fotos.map(f=>f.src)") == cel.evaluate("window.__app.getRecords()[0].fotos.map(f=>f.src)"))
        n = pedir("/teste/contagem")
        pc.reload(); pronto(pc); espera(pc, "Salvo na nuvem"); sinc(pc)
        ok("recarregar não envia nem baixa de novo", pedir("/teste/contagem") == n and len(bens(pc)) == 2)

        # ---- Edição, exclusão e troca de lado ----
        editar(pc, 2, "Mesa grande"); sinc(pc); sinc(cel)
        ok("edição do computador chega ao celular", "2:Mesa grande" in bens(cel))
        ok("editar texto não baixa a foto outra vez", pedir("/teste/contagem") == n)
        excluir(cel, 1); sinc(cel); sinc(pc)
        ok("exclusão chega ao outro aparelho", bens(pc) == ["2:Mesa grande"])
        sinc(cel); ok("e não volta", bens(cel) == ["2:Mesa grande"])

        # ---- Sem internet ----
        cel.context.set_offline(True); cel.evaluate("dispatchEvent(new Event('offline'))")
        bem(cel, 3, FOTOS[2:]); editar(cel, 2, "Mesa do celular")
        ok("cadastra sem internet e mostra o que falta", "Sem internet · 2 para enviar" in texto(cel), texto(cel))
        editar(pc, 2, "Mesa do computador"); bem(pc, 4); sinc(pc)
        cel.context.set_offline(False); cel.evaluate("dispatchEvent(new Event('online'))"); espera(cel, "Salvo na nuvem"); sinc(cel); sinc(pc)
        ok("volta da internet envia sozinho", "3:Mesa 3" in bens(pc) and "4:Mesa 4" in bens(cel))
        ok("conflito: os dois aparelhos terminam iguais", bens(pc) == bens(cel) and "2:Mesa do celular" in bens(pc), str(bens(pc)))
        ok("versão perdida fica no histórico", len(sql("select 1 from historico where antes->>'descricao'='Mesa do computador'")) >= 1)

        # Editado num aparelho e excluído no outro: não perde a edição
        cel.context.set_offline(True); editar(cel, 4, "Mesa editada"); excluir(pc, 4); sinc(pc)
        cel.context.set_offline(False); sinc(cel); sinc(pc)
        ok("edição vence exclusão", "4:Mesa editada" in bens(pc) and "4:Mesa editada" in bens(cel))

        # ---- Inventário excluído enquanto o outro cadastra nele ----
        novo(pc, "Câmara de São João"); bem(pc, 10); sinc(pc); sinc(cel)
        cel.click("#btnInv"); cel.click(".inv-abrir:has-text('São João')"); cel.context.set_offline(True); bem(cel, 11)
        pc.click("#btnInv"); pc.click("[aria-label='Excluir Câmara de São João']"); pc.click("#invFechar"); sinc(pc)
        cel.context.set_offline(False); sinc(cel); sinc(pc); sinc(cel)
        onde = "(n)=>{const r=__app.getRecords().find(r=>r.plaqueta==n);return r&&__app.getInventarios().find(i=>i.id==r.inventarioId).nome}"
        ok("bem cadastrado em inventário excluído não some nem troca de câmara", cel.evaluate(onde, "11") == "Câmara de São João" == pc.evaluate(onde, "11"))

        # Rascunho na tela não é perdido quando o inventário some
        novo(pc, "Temporário"); sinc(pc); sinc(cel); cel.click("#btnInv"); cel.click(".inv-abrir:has-text('Temporário')"); ir(cel, "cadastro"); cel.fill("#fPlaqueta", "99")
        pc.click("#btnInv"); pc.click("[aria-label='Excluir Temporário']"); pc.click("#invFechar"); sinc(pc); sinc(cel)
        ok("rascunho continua no inventário certo", cel.input_value("#fPlaqueta") == "99" and cel.inner_text("#invNome") == "Temporário")
        cel.fill("#fPlaqueta", ""); sinc(pc)

        # ---- Nuvem fora do ar e falha parcial ----
        fora(True); bem(pc, 5); sinc(pc)
        ok("nuvem fora do ar não atrapalha", "fora do ar" in texto(pc) and "5:Mesa 5" in bens(pc), texto(pc))
        fora(False); sinc(pc); ok("depois envia", len(sql("select 1 from bens where plaqueta='5'")) == 1)
        antes = len(sql("select 1 from bens"))
        novo(pc, "x" * 1500); bem(pc, 6); sinc(pc)
        ok("um registro recusado não trava os outros", "problema" in texto(pc) and len(sql("select 1 from bens")) >= antes, texto(pc))
        pc.click("#btnInv"); pc.click(".inv-lista li:has([aria-current]) .perigo"); pc.click("#invFechar"); sinc(pc)

        # ---- Aparelho perde os dados locais: a nuvem não é apagada ----
        vivos = len(sql("select 1 from bens where not excluido"))
        pc.evaluate("""() => new Promise(ok => { const q=indexedDB.open('tombamento_bens_db'); q.onsuccess=()=>{ const d=q.result, t=d.transaction('bens','readwrite'); t.objectStore('bens').clear(); t.oncomplete=()=>{d.close();ok()} } })""")
        pc.reload(); pronto(pc); espera(pc, "Salvo na nuvem"); sinc(pc)
        ok("sumiço local não apaga a nuvem", len(sql("select 1 from bens where not excluido")) == vivos)

        # ---- Duas abas ----
        pc2 = pc.context.new_page(); pc2.on("dialog", lambda d: d.accept()); pc2.goto(URL); pronto(pc2); espera(pc2, "Salvo na nuvem")
        bem(pc, 20); bem(pc2, 21); assert any(x.startswith("21:") for x in bens(pc2))
        sinc(pc); sinc(pc2); sinc(pc)
        ok("duas abas: nenhuma apaga a outra", all(any(x.startswith(k) for x in bens(pc)) for k in ("20:", "21:")))
        pc2.close()

        # ---- Outra conta ----
        outro = aparelho(b); entrar(outro, "bia@exemplo.test")
        ok("outra conta não vê nada", bens(outro) == [])
        bem(outro, 50); sinc(outro); sinc(cel)
        ok("nem aparece para a primeira", not any(x.startswith("50:") for x in bens(cel)))

        # ---- Backup de antes de entrar, com os mesmos bens ----
        with cel.expect_download() as d:
            ir(cel, "backup"); cel.click("#btnBackupTodos")
        arq = TMP / "todos.json"; d.value.save_as(arq); n_bens = len(bens(cel))
        velho = aparelho(b); velho.set_input_files("#fileRestore", str(arq)); velho.wait_for_function(f"__app.getRecords().length=={n_bens}")
        entrar(velho); ok("restaurar e depois entrar não duplica", len(bens(velho)) == n_bens, f"{len(bens(velho))} de {n_bens}")

        # ---- Sair e trocar senha ----
        velho.click("#btnConta"); velho.click(".conta-senha summary"); velho.fill("#cNova", "outra-senha-2"); velho.click("#frmSenha [type=submit]"); velho.wait_for_selector("#dlgConta", state="hidden")
        velho.click("#btnConta"); velho.click("#btnSair"); velho.wait_for_selector("#frmEntrar", state="visible"); pronto(velho)
        ok("sair volta ao login, limpa o aparelho e mantém a nuvem", na_entrada(velho) and bens(velho) == [] and not velho.evaluate("localStorage.getItem('plaqueta-conta')") and len(sql("select 1 from bens where not excluido")) >= n_bens)
        entrar(velho, senha="outra-senha-2"); ok("entra com a senha nova", len(bens(velho)) == n_bens)

        # ---- Sessão vencida: outra conta não herda os dados ----
        velho.evaluate("localStorage.removeItem('plaqueta-conta')"); velho.reload(); velho.wait_for_selector("#frmEntrar", state="visible")
        ok("sessão vencida pede login sem perder os dados", na_entrada(velho) and "sessão terminou" in velho.inner_text("#entradaAviso") and len(bens(velho)) == n_bens)
        entrar(velho, "bia@exemplo.test", esperar=False); velho.wait_for_function("entrarErro.textContent")
        ok("aparelho com dados de uma conta recusa outra", "ana@exemplo.test" in velho.inner_text("#entrarErro"))
        entrar(velho, senha="outra-senha-2")
        ok("a própria conta volta normalmente", len(bens(velho)) == n_bens)

        # ---- Contas criadas dentro do app ----
        ok("só o administrador vê os usuários", not outro.locator("#secUsuarios").is_visible() and velho.locator("#secUsuarios").is_visible())
        erro = outro.evaluate("Plaqueta.nuvem.contas('criar',{email:'x@exemplo.test',senha:'senha-de-teste-1',tipo:'admin'}).then(()=>'criou',e=>e.message)")
        ok("servidor recusa quem não é administrador", "administrador" in erro and not sql("select 1 from perfis where email='x@exemplo.test'"), erro)
        semlogin = outro.evaluate("fetch('/functions/v1/contas',{method:'POST',body:'{\"acao\":\"listar\"}'}).then(r=>r.status)")
        ok("e quem não entrou", semlogin == 401)

        def criar(usuario, tipo, g=None, mostra=None):
            g = g or velho
            g.click("#btnNovoUsuario"); g.fill("#nEmail", usuario); senha = g.input_value("#nSenha")
            g.check(f"[name=tipo][value={tipo}]"); g.click("#contaSalvar"); g.wait_for_selector("#dlgUsuario", state="hidden")
            g.wait_for_function("e => acessoTexto.textContent.includes('Usuário: '+e+'\\n')", arg=mostra or usuario)
            return senha

        velho.wait_for_selector("#contasLista li")
        s1 = criar("colega@exemplo.test", "equipe"); s2 = criar("cliente@exemplo.test", "proprio")
        ok("mostra link, e-mail e senha para enviar", all(x in velho.inner_text("#acessoTexto") for x in (URL, "cliente@exemplo.test", s2)) and len(s2) == 10 and s1 != s2)
        velho.click("#btnNovoUsuario"); velho.fill("#nEmail", "cliente@exemplo.test"); velho.click("#contaSalvar"); velho.wait_for_function("contaErro.textContent")
        ok("usuário repetido avisa", "Já existe" in velho.inner_text("#contaErro")); velho.click("#usuarioFechar")

        # Usuário sem e-mail e outro administrador
        s4 = criar("João da Silva", "proprio", mostra="joao.da.silva")
        joao = aparelho(b, True); entrar(joao, "João da Silva", s4)
        ok("cria e entra só com nome de usuário, sem e-mail", joao.locator("main").is_visible() and joao.evaluate("contaEmail.textContent") == "joao.da.silva")
        s5 = criar("socio", "admin"); socio = aparelho(b, True); entrar(socio, "socio", s5)
        ok("novo administrador vê os mesmos inventários", bens(socio) == bens(velho) and len(bens(socio)) > 0)
        ir(socio, "usuarios"); socio.wait_for_selector("#contasLista li"); s6 = criar("terceiro", "admin", socio)
        ok("administrador criado também cria administrador", len(sql("select 1 from perfis where papel='admin'")) == 3)
        socio.click("[aria-label='Bloquear terceiro']"); socio.wait_for_selector("[aria-label='Desbloquear terceiro']")
        ok("e bloqueia outro administrador", len(sql("select 1 from perfis where email like 'terceiro@%' and not ativo")) == 1)
        velho.reload(); pronto(velho); velho.wait_for_selector("#contasLista li")
        txt = velho.inner_text("#contasLista")
        ok("lista mostra todos, com tipo e último login", all(x in txt for x in ("socio", "joao.da.silva", "terceiro", "Nunca entrou", "Último login em", "Bloqueado")) and "usuario.invalid" not in txt and "7 usuários" in velho.inner_text("#usuariosTotal"), velho.inner_text("#usuariosTotal"))
        ok("não sobra equipe vazia", len(sql("select 1 from equipes e where not exists (select 1 from perfis p where p.equipe_id=e.id)")) == 0)

        colega = aparelho(b, True); entrar(colega, "colega@exemplo.test", s1)
        ok("colega vê os mesmos inventários", bens(colega) == bens(velho) and len(bens(colega)) > 0)
        cliente = aparelho(b); entrar(cliente, "cliente@exemplo.test", s2)
        ok("cliente começa do zero, isolado", bens(cliente) == []); bem(cliente, 70); sinc(cliente)

        # Bloquear, tentar burlar, desbloquear
        velho.click("[aria-label='Bloquear cliente@exemplo.test']"); velho.wait_for_selector("[aria-label='Desbloquear cliente@exemplo.test']")
        cliente.evaluate("Plaqueta.nuvem.sincronizar()"); cliente.wait_for_selector("#frmEntrar", state="visible")
        ok("bloqueio fecha o app da pessoa", na_entrada(cliente) and "bloqueado" in cliente.inner_text("#entradaAviso"))
        cliente.evaluate("window.piscou=0; new MutationObserver(()=>{ if(!document.body.classList.contains('fechado')) piscou++ }).observe(document.body,{attributes:true})")
        for _ in range(3):
            cliente.evaluate("Plaqueta.nuvem.agendar(0)"); cliente.wait_for_timeout(250)
        ok("não pisca aberto nas novas tentativas", cliente.evaluate("piscou") == 0)
        cliente.reload(); pronto(cliente); ok("nem ao recarregar", na_entrada(cliente))
        entrar(cliente, "cliente@exemplo.test", s2, esperar=False); cliente.wait_for_function("entrarErro.textContent")
        ok("bloqueado não entra", "bloqueado" in cliente.inner_text("#entrarErro"))
        velho.click("[aria-label='Desbloquear cliente@exemplo.test']"); velho.wait_for_selector("[aria-label='Bloquear cliente@exemplo.test']")
        entrar(cliente, "cliente@exemplo.test", s2); ok("desbloqueado volta com os dados", any(x.startswith("70:") for x in bens(cliente)))
        velho.click("[aria-label='Trocar senha de cliente@exemplo.test']"); velho.wait_for_selector("#dlgUsuario", state="visible"); s3 = velho.input_value("#nSenha"); velho.click("#contaSalvar"); velho.wait_for_function("s => acessoTexto.textContent.includes(s)", arg=s3)
        novo_ap = aparelho(b); entrar(novo_ap, "cliente@exemplo.test", s3); ok("administrador redefine a senha", len(bens(novo_ap)) == 1)
        ana = sql("select id from perfis where email='ana@exemplo.test'")[0]["id"]
        bloq = "id=>Plaqueta.nuvem.contas('bloquear',{id:id,ativo:false}).then(()=>'ok',e=>e.message)"
        ok("administrador não se bloqueia sem querer", "sua conta" in velho.evaluate(bloq, ana))
        ok("nem outro administrador derruba a conta principal", "principal" in socio.evaluate(bloq, ana) and socio.evaluate("id=>Plaqueta.nuvem.contas('senha',{id:id,senha:'tomada-de-conta'}).then(()=>'ok',e=>e.message)", ana) != "ok")

        # ---- Já logado, abre sem internet direto no app ----
        campo = aparelho(b, True, "allow"); entrar(campo, "colega@exemplo.test", s1); campo.evaluate("navigator.serviceWorker.ready.then(()=>1)"); campo.reload(); pronto(campo); sinc(campo)
        campo.context.set_offline(True); campo.reload(); pronto(campo)
        ok("sem internet, quem já entrou usa normalmente", campo.locator("main").is_visible() and len(bens(campo)) > 0 and "Sem internet" in texto(campo), texto(campo))
        campo.context.close()
        visita = aparelho(b, True, "allow"); visita.evaluate("navigator.serviceWorker.ready.then(()=>1)"); visita.reload(); pronto(visita); visita.context.set_offline(True); visita.reload(); pronto(visita)
        entrar(visita, "colega@exemplo.test", s1, esperar=False); visita.wait_for_function("entrarErro.textContent")
        ok("sem internet, quem nunca entrou não passa do login", na_entrada(visita) and "conexão" in visita.inner_text("#entrarErro"))
        b.close()
finally:
    srv.kill()
print("TUDO OK" if not falhas else "FALHAS:\n" + "\n".join(map(str, falhas)))
sys.exit(bool(falhas))
