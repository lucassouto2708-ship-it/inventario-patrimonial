"""Confere o que a suíte original não cobria: dados após recarregar, celular, tema e uso sem internet.
Uso: python testes/teste_front.py [endereço]   (sem endereço, sobe um servidor local sozinho)
"""
import pathlib, sys, tempfile, threading
from PIL import Image
from playwright.sync_api import sync_playwright
import servidor

sys.stdout.reconfigure(encoding="utf-8")
if len(sys.argv) > 1:
    URL = sys.argv[1]
else:
    srv = servidor.criar()
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    URL = f"http://127.0.0.1:{srv.server_port}/"
TMP = pathlib.Path(tempfile.mkdtemp(prefix="plaqueta-"))
FOTO = TMP / "foto.jpg"
Image.new("RGB", (900, 650), (34, 86, 140)).save(FOTO)
falhas = []


def ok(nome, cond, extra=""):
    print(("ok    " if cond else "FALHA ") + nome, extra, flush=True)
    if not cond:
        falhas.append(nome)


def abrir(b, **k):
    c = b.new_context(accept_downloads=True, **k)
    g = c.new_page()
    g.on("dialog", lambda d: d.accept())
    g.on("pageerror", lambda e: falhas.append(f"erro de página: {e}"))
    g.on("console", lambda m: falhas.append(f"console: {m.text}") if m.type == "error" else None)
    g.goto(URL)
    g.wait_for_function("window.__app && document.querySelector('.g-empty')")
    return c, g


def preencher(g, n, foto=True):
    if not g.evaluate("grpSetor.open"):
        g.click("#grpSetor summary")
    g.fill("#fSetor", "Cozinha da Câmara"); g.fill("#fData", "2026-12-02"); g.fill("#fRelatorio", "Inventario 2026")
    g.fill("#fPlaqueta", str(n)); g.fill("#fDescricao", "Armário em aço com 3 gavetas")
    if foto:
        g.set_input_files("#fileFoto", str(FOTO)); g.wait_for_selector(".g-item")


def salvar(g):
    n = qtd(g); g.click("#btnSalvar"); g.wait_for_function(f"window.__app.getRecords().length=={n + 1}"); g.wait_for_timeout(250)


def qtd(g):
    return g.evaluate("window.__app.getRecords().length")


def recarregar(g):
    g.reload(); g.wait_for_function("window.__app && document.querySelector('.g-empty')"); g.wait_for_timeout(200)


# Publicar sem carimbar mistura arquivos de versões diferentes no navegador de quem já usa
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import empacotar
idx = (empacotar.BASE / "index.html").read_text(encoding="utf-8")
ok("versão carimbada no index.html (senão, rode empacotar.py)", idx.count("?v=" + empacotar.versao() + '"') == idx.count('src="js/') + idx.count('href="css/'))

CEL = dict(is_mobile=True, has_touch=True, device_scale_factor=2)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")

    # Perda de dados: gerar PDF, salvar outro bem e recarregar
    c, g = abrir(b)
    preencher(g, 1); salvar(g); preencher(g, 2); salvar(g)
    with g.expect_download():
        g.click("#btnPdfAll")
    preencher(g, 3); salvar(g); recarregar(g)
    ok("dados sobrevivem a PDF + salvar + recarregar", qtd(g) == 3, f"({qtd(g)} de 3)")
    ok("falha ao gravar desfaz tudo e mantém o que havia", g.evaluate("""async () => {
        try { await Plaqueta.banco.salvarTudo([{id:'x', ruim: document.body}], []); return false; } catch(e) {}
        const d = await Plaqueta.banco.carregar(); return d.records.length === 3 && d.inventarios.length === 1; }"""))
    c.close()

    # Arquivo de versão antiga no cache: o app se recupera sozinho
    c = b.new_context(service_workers="block"); g = c.new_page(); vezes = []
    velho = lambda r: (vezes.append(1), r.fulfill(content_type="text/javascript", body="document.getElementById('nao-existe').hidden=true;") if len(vezes) == 1 else r.continue_())
    g.route("**/js/app.js*", velho); g.goto(URL)
    g.wait_for_function("window.Plaqueta && Plaqueta.pronto && !document.body.classList.contains('fechado')")
    ok("recupera sozinho de arquivo de outra versão", len(vezes) >= 2)
    g.unroute("**/js/app.js*"); vezes.clear()
    g.route("**/js/app.js*", lambda r: (vezes.append(1), r.fulfill(content_type="text/javascript", body="nao_existe()"))); g.goto(URL); g.wait_for_timeout(2500)
    ok("se não tiver jeito, não fica recarregando sem parar", len(vezes) <= 4, f"({len(vezes)} buscas)")
    c.close()

    # Larguras de celular
    for larg in (320, 375, 414, 768, 899, 900, 1280):
        cel = larg < 900
        c, g = abrir(b, viewport={"width": larg, "height": 740}, **(CEL if cel else {}))
        preencher(g, "00128/A"); g.fill(".g-desc", "Frente")
        vaza = []
        medir = "document.documentElement.scrollWidth - document.documentElement.clientWidth"
        vaza.append(g.evaluate(medir))
        pequenos = g.evaluate("""() => [...document.querySelectorAll('button,input,textarea,summary')]
            .filter(e => e.offsetParent && e.type!='file' && !e.closest('details[open]>summary'))
            .map(e => [e.id||e.className||e.textContent.trim(), e.getBoundingClientRect().height]).filter(x => x[1] < 44)""")
        salvar(g)
        if cel:
            for aba in ("bens", "backup"):
                g.click(f".abas [data-ir={aba}]"); vaza.append(g.evaluate(medir))
        ok(f"{larg}px sem vazar na lateral", max(vaza) <= 0, str(vaza))
        if cel:
            ok(f"{larg}px botões com 44px ou mais", not pequenos, str(pequenos))
        c.close()

    # Fluxo no celular
    c, g = abrir(b, viewport={"width": 375, "height": 740}, **CEL)
    g.click("#btnSalvar")
    ok("campo vazio é destacado e recebe foco", g.evaluate("document.activeElement.id") == "fData" and g.locator("#f-setor-erro").is_visible())
    preencher(g, 7); salvar(g)
    ok("setor recolhe depois de salvar", not g.evaluate("grpSetor.open") and "Cozinha" in g.inner_text("#resumoSetor"))
    g.click(".abas [data-ir=bens]"); g.click(".record-actions button >> text=Editar")
    ok("editar volta ao cadastro preenchido", g.input_value("#fPlaqueta") == "7" and g.locator("#editBadge").is_visible())
    g.click("#btnCancelEdit")

    # Corte com o dedo/mouse
    preencher(g, 8); g.click(".g-btn.crop"); g.wait_for_timeout(200)
    cx = g.locator("#cropImg").bounding_box()
    g.mouse.move(cx["x"] + 10, cx["y"] + 10); g.mouse.down()
    g.mouse.move(cx["x"] + cx["width"] * .6, cx["y"] + cx["height"] * .6, steps=5); g.mouse.up()
    g.click("#btnCropApply"); g.wait_for_timeout(300); salvar(g)
    ok("corte aplicado no celular", g.evaluate("window.__app.getRecords()[1].fotos[0].crop.w > .4"))

    # Tema
    fundo = "getComputedStyle(document.body).backgroundColor"
    claro = g.evaluate(fundo); g.click("#btnTema"); escuro = g.evaluate(fundo); recarregar(g)
    ok("tema escuro troca e é lembrado", claro != escuro and g.evaluate(fundo) == escuro)
    g.click("#btnTema"); ok("volta ao tema claro", g.evaluate(fundo) == claro)

    # Sem internet
    g.evaluate("navigator.serviceWorker.ready.then(() => 1)"); recarregar(g)
    c.set_offline(True); recarregar(g)
    ok("abre sem internet com os bens", qtd(g) == 2 and g.evaluate("!!window.jspdf"))
    c.close()

    # Câmera (simulada)
    b.close()
    b = p.chromium.launch(channel="chrome", args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
    c, g = abrir(b, viewport={"width": 375, "height": 740}, permissions=["camera"], **CEL)
    g.click("#btnCamera"); g.wait_for_function("camVideo.videoWidth > 0"); g.click("#btnCapturar"); g.wait_for_selector(".g-item", state="attached")
    g.screenshot(path=TMP / "camera.png"); g.click("#btnCancelCam")
    ok("câmera captura e fecha", g.locator(".g-item").count() == 1 and not g.locator("#camModal").is_visible())
    b.close()

print("TUDO OK" if not falhas else "FALHAS:\n" + "\n".join(falhas))
sys.exit(bool(falhas))
