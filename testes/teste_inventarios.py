"""Vários inventários: separação, backup, restauração, dados de versões anteriores e instalação.
Uso: python testes/teste_inventarios.py [endereço]   (sem endereço, sobe um servidor local sozinho)
"""
import json, pathlib, subprocess, sys, tempfile, threading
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
TMP = pathlib.Path(tempfile.mkdtemp(prefix="inventario-"))
FOTO = TMP / "foto.jpg"
Image.new("RGB", (900, 650), (34, 86, 140)).save(FOTO)
falhas, perguntas = [], []
resposta = [True]


def ok(nome, cond, extra=""):
    print(("ok    " if cond else "FALHA ") + nome, extra, flush=True)
    if not cond:
        falhas.append(nome)


def pronto(g):
    g.wait_for_function("window.__app && document.querySelector('.g-empty')")


def pagina(c, url=URL):
    g = c.new_page()
    g.on("dialog", lambda d: (perguntas.append(d.message), d.accept() if resposta[0] else d.dismiss()))
    g.on("pageerror", lambda e: falhas.append(f"erro de página: {e}"))
    g.goto(url)
    return g


def bem(g, n, setor="Plenário", foto=False):
    if not g.evaluate("grpSetor.open"):
        g.click("#grpSetor summary")
    g.fill("#fSetor", setor); g.fill("#fData", "2026-12-02"); g.fill("#fPlaqueta", str(n)); g.fill("#fDescricao", f"Mesa {n}")
    if foto:
        g.set_input_files("#fileFoto", str(FOTO)); g.wait_for_selector(".g-item")
    t = g.evaluate("window.__app.getRecords().length")
    g.click("#btnSalvar"); g.wait_for_function(f"window.__app.getRecords().length=={t + 1}"); g.wait_for_timeout(200)


def novo(g, nome):
    g.click("#btnInv"); g.fill("#invCampo", nome); g.click("#invSalvar"); g.wait_for_timeout(200)


def abrir(g, nome):
    g.click("#btnInv"); g.click(f".inv-abrir:has-text('{nome}')"); g.wait_for_timeout(150)


def lista(g):
    return g.locator("#recordList .r-plaq").all_text_contents()


def baixar(g, botao, nome):
    with g.expect_download() as d:
        g.click(botao)
    d.value.save_as(TMP / nome)
    return d.value.suggested_filename, TMP / nome


def restaurar(g, arq):
    g.set_input_files("#fileRestore", str(arq)); g.wait_for_timeout(600)


with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    c = b.new_context(accept_downloads=True, viewport={"width": 1280, "height": 900})
    g = pagina(c); pronto(g)

    novo(g, "Câmara de Santa Rita"); bem(g, 1, foto=True); bem(g, 2)
    novo(g, "Câmara de São João"); bem(g, 1, "Copa")
    ok("cada inventário tem a sua lista", lista(g) == ["Nº 1"] and g.inner_text("#recordCount") == "1 bem")
    abrir(g, "Santa Rita")
    ok("trocar de inventário traz os bens dele", lista(g) == ["Nº 1", "Nº 2"])
    ok("nome do inventário vai para o relatório", g.input_value("#fRelatorio") == "Câmara de Santa Rita")

    _, pdf = baixar(g, "#btnPdfAll", "a.pdf")
    txt = subprocess.run(["pdftotext", "-enc", "UTF-8", str(pdf), "-"], capture_output=True).stdout.decode("utf-8")
    ok("relatório só com os bens do inventário aberto", "2 bem(ns)" in txt and "Copa" not in txt)

    nome, um = baixar(g, "#btnBackup", "um.json")
    d = json.loads(um.read_text(encoding="utf-8"))
    ok("backup do inventário aberto", nome.startswith("backup-camara-de-santa-rita-") and len(d["records"]) == 2 and len(d["inventarios"]) == 1, nome)
    _, todos = baixar(g, "#btnBackupTodos", "todos.json")
    d = json.loads(todos.read_text(encoding="utf-8"))
    ok("backup de todos", len(d["records"]) == 3 and len(d["inventarios"]) == 3)

    g.reload(); pronto(g); g.wait_for_timeout(200)
    ok("reabre no mesmo inventário", g.inner_text("#invNome") == "Câmara de Santa Rita" and lista(g) == ["Nº 1", "Nº 2"])

    # Rascunho não se perde sem aviso
    g.fill("#fPlaqueta", "99"); perguntas.clear(); resposta[0] = False
    g.click("#btnInv"); g.click(".inv-abrir:has-text('São João')")
    ok("avisa antes de sair com bem não salvo", len(perguntas) == 1 and g.input_value("#fPlaqueta") == "99" and "Santa Rita" in g.inner_text("#invNome"))
    resposta[0] = True; g.click("#invFechar"); g.fill("#fPlaqueta", "")

    # Limpar e excluir atingem só o inventário certo
    g.click("#btnLimparRegistros"); g.wait_for_timeout(200)
    ok("limpar bens não toca nos outros", lista(g) == [] and g.evaluate("window.__app.getRecords().length") == 1)
    restaurar(g, um)
    ok("backup volta para o inventário dele", lista(g) == ["Nº 1", "Nº 2"] and g.evaluate("window.__app.getInventarios().length") == 3)
    perguntas.clear(); resposta[0] = False; restaurar(g, um); resposta[0] = True
    ok("pergunta antes de substituir", len(perguntas) == 1 and "Santa Rita" in perguntas[0])

    g.click("#btnInv"); g.click("[aria-label='Renomear Câmara de São João']"); g.fill("#invCampo", "Câmara de <b>São João</b>"); g.click("#invSalvar")
    ok("renomear mostra o texto como foi digitado", g.locator(".inv-abrir b", has_text="<b>São João</b>").count() == 1)
    g.click("[aria-label^='Excluir Câmara de <b>']"); g.wait_for_timeout(200); g.keyboard.press("Escape")
    ok("excluir inventário leva só os bens dele", lista(g) == ["Nº 1", "Nº 2"] and g.evaluate("window.__app.getRecords().length") == 2)
    ok("Esc fecha a janela", not g.locator("#dlgInv").is_visible())

    # Backup antigo (versão 3) no inventário aberto, com ids que já existem em outro
    antigo = TMP / "v3.json"
    recs = [{k: v for k, v in r.items() if k != "inventarioId"} for r in d["records"] if r["setor"] == "Plenário"]
    antigo.write_text(json.dumps({"app": "inventario-tombamento", "versao": 3, "records": recs}), encoding="utf-8")
    novo(g, "Câmara Nova"); restaurar(g, antigo)
    n_aqui = lista(g); abrir(g, "Santa Rita")
    ok("backup antigo entra sem apagar o outro inventário", n_aqui == ["Nº 1", "Nº 2"] and lista(g) == ["Nº 1", "Nº 2"])
    g.reload(); pronto(g); g.wait_for_timeout(200)
    ok("tudo continua após recarregar", g.evaluate("window.__app.getRecords().length") == 4)
    c.close()

    # Aparelho novo recebe o backup de todos
    c = b.new_context(viewport={"width": 1280, "height": 900}); g = pagina(c); pronto(g)
    restaurar(g, todos)
    ok("backup de todos em aparelho novo", g.evaluate("window.__app.getRecords().length") == 3 and g.evaluate("window.__app.getInventarios().filter(i=>i.nome.startsWith('Câmara')).length") == 2)

    # Banco da versão anterior (só a tabela de bens)
    c2 = b.new_context(viewport={"width": 1280, "height": 900}); g = c2.new_page()
    g.route("**/js/app.js", lambda r: r.abort()); g.goto(URL)
    g.evaluate("""() => new Promise((ok, erro) => { const q = indexedDB.open('tombamento_bens_db', 1);
        q.onupgradeneeded = e => e.target.result.createObjectStore('bens', {keyPath:'id'});
        q.onerror = erro; q.onsuccess = e => { const db = e.target.result, t = db.transaction('bens','readwrite');
          t.objectStore('bens').put({id:'velho', relatorio:'Inventário da Câmara', data:'2026-12-01', setor:'Copa', plaqueta:'77', descricao:'Fogão', fotos:[]});
          t.oncomplete = () => { db.close(); ok(); }; }; })""")
    g.unroute("**/js/app.js"); g.goto(URL); pronto(g); g.wait_for_timeout(300)
    ok("dados da versão anterior aparecem", lista(g) == ["Nº 77"] and g.inner_text("#invNome") == "Inventário da Câmara")
    c2.close(); c.close()

    # Celular e instalação
    for larg in (320, 375):
        c = b.new_context(viewport={"width": larg, "height": 740}, is_mobile=True, has_touch=True, device_scale_factor=2)
        g = pagina(c); pronto(g); novo(g, "Câmara Municipal de Conceição do Mato Dentro e Região")
        g.evaluate("window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'),{prompt(){window.pediu=1}}))")
        ok(f"{larg}px aviso de instalar aparece", g.locator("#avisoInstalar .btn-instalar").is_visible())
        g.click("#btnInv"); g.wait_for_timeout(150)
        cabe = g.evaluate("[document.documentElement.scrollWidth-document.documentElement.clientWidth, dlgInv.scrollWidth-dlgInv.clientWidth]")
        ok(f"{larg}px janela de inventários cabe", max(cabe) <= 0, str(cabe))
        g.click("#invFechar"); g.click("#avisoInstalar .btn-instalar")
        ok(f"{larg}px botão chama a instalação", g.evaluate("window.pediu===1") and not g.locator("#avisoInstalar").is_visible())
        c.close()
    ip = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
    c = b.new_context(viewport={"width": 375, "height": 740}, user_agent=ip, is_mobile=True, has_touch=True); g = pagina(c); pronto(g)
    ok("iPhone recebe a orientação", "Tela de Início" in g.inner_text("#avisoInstalar"))
    b.close()

print("TUDO OK" if not falhas else "FALHAS:\n" + "\n".join(falhas))
sys.exit(bool(falhas))
