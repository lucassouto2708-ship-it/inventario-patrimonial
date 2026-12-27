"""Nuvem: dois aparelhos na mesma conta, sem internet, conflitos, exclusões, troca de conta e segurança dos dados locais.
Usa testes/nuvem-falsa.mjs (Postgres local com as regras reais). Antes: cd testes && npm install
Uso: python testes/teste_nuvem.py
"""
import json, pathlib, socket, subprocess, sys, tempfile, urllib.parse, urllib.request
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


def aparelho(b, celular=False):
    c = b.new_context(accept_downloads=True, service_workers="block", **(dict(viewport={"width": 375, "height": 760}, is_mobile=True, has_touch=True) if celular else dict(viewport={"width": 1280, "height": 900})))
    g = c.new_page()
    g.on("dialog", lambda d: (perguntas.append(d.message), d.accept() if resposta[0] else d.dismiss()))
    g.on("pageerror", lambda e: falhas.append(f"erro de página: {e}"))
    g.goto(URL); pronto(g)
    return g


def pronto(g):
    g.wait_for_function("window.__app && document.querySelector('.g-empty') && !btnConta.hidden")


def texto(g):
    return g.inner_text("#nuvemTexto")


def espera(g, t, ms=20000):
    g.wait_for_function("t => nuvemTexto.textContent.includes(t)", arg=t, timeout=ms)


def sinc(g):
    """Sincroniza até o fim, mesmo que já houvesse um ciclo rodando."""
    for _ in range(2):
        g.evaluate("Plaqueta.nuvem.sincronizar()"); g.wait_for_function("btnConta.dataset.tipo!='trabalhando'")


def entrar(g, email="ana@exemplo.test", senha="senha-de-teste-1", esperar=True):
    g.click("#btnConta"); g.fill("#cEmail", email); g.fill("#cSenha", senha); g.click("#frmEntrar [type=submit]")
    if esperar:
        g.wait_for_selector("#dlgConta", state="hidden"); espera(g, "Salvo na nuvem")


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
        ok("sem conta continua funcionando no aparelho", texto(cel) == "Só neste aparelho")
        novo(cel, "Câmara de Santa Rita"); bem(cel, 1, FOTOS[:2]); bem(cel, 2, FOTOS[:1])
        cel.click("#btnConta"); cel.fill("#cEmail", "ana@exemplo.test"); cel.fill("#cSenha", "errada"); cel.click("#frmEntrar [type=submit]")
        cel.wait_for_function("entrarErro.textContent")
        ok("senha errada avisa", "incorretos" in cel.inner_text("#entrarErro")); cel.click("#contaFechar")
        resposta[0] = False; perguntas.clear(); entrar(cel, esperar=False); cel.wait_for_timeout(500)
        ok("pergunta antes de subir os bens; recusar não sobe", len(perguntas) == 1 and not sql("select 1 from bens") and texto(cel) == "Só neste aparelho")
        resposta[0] = True; cel.click("#contaFechar"); entrar(cel)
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
        velho.click("#btnConta"); velho.click("#btnSair"); velho.wait_for_function("window.__app && nuvemTexto.textContent=='Só neste aparelho'")
        ok("sair limpa o aparelho e mantém a nuvem", bens(velho) == [] and not velho.evaluate("localStorage.getItem('plaqueta-conta')") and len(sql("select 1 from bens where not excluido")) >= n_bens)
        entrar(velho, senha="outra-senha-2"); ok("entra com a senha nova", len(bens(velho)) == n_bens)

        # ---- Sessão vencida: outra conta não herda os dados ----
        velho.evaluate("localStorage.removeItem('plaqueta-conta')"); velho.reload(); pronto(velho); espera(velho, "Entre de novo")
        entrar(velho, "bia@exemplo.test", esperar=False); velho.wait_for_function("entrarErro.textContent")
        ok("aparelho com dados de uma conta recusa outra", "ana@exemplo.test" in velho.inner_text("#entrarErro"))
        velho.fill("#cEmail", "ana@exemplo.test"); velho.fill("#cSenha", "outra-senha-2"); velho.click("#frmEntrar [type=submit]"); espera(velho, "Salvo na nuvem")
        ok("a própria conta volta normalmente", len(bens(velho)) == n_bens)
        b.close()
finally:
    srv.kill()
print("TUDO OK" if not falhas else "FALHAS:\n" + "\n".join(map(str, falhas)))
sys.exit(bool(falhas))
