from playwright.sync_api import sync_playwright
import pathlib, json, subprocess, sys, tempfile, threading
import servidor

# Uso: python testes/teste_sistema.py   (sobe um servidor local com a nuvem desligada)
sys.stdout.reconfigure(encoding="utf-8")

RAIZ = pathlib.Path(__file__).resolve().parent.parent
srv = servidor.criar()
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_port}/"
TMP = pathlib.Path(tempfile.mkdtemp(prefix="plaqueta-"))
IMG = TMP / "foto_teste.jpg"
IMG2 = TMP / "foto_teste2.jpg"

from PIL import Image, ImageDraw
img = Image.new("RGB", (900, 650), (34, 86, 140))
d = ImageDraw.Draw(img)
d.rectangle([60, 60, 840, 590], outline=(255, 255, 255), width=6)
d.text((360, 300), "FOTO 1", fill=(255, 255, 255))
img.save(IMG, quality=85)
img2 = Image.new("RGB", (800, 700), (15, 118, 110))
d2 = ImageDraw.Draw(img2)
d2.rectangle([50, 50, 750, 650], outline=(255, 255, 255), width=6)
d2.text((320, 320), "FOTO 2", fill=(255, 255, 255))
img2.save(IMG2, quality=85)

errors = []
results = {}
def log(m): print(m, flush=True)

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")  # usa o Chrome instalado
    page = browser.new_page(viewport={"width": 1280, "height": 950})
    page.set_default_timeout(9000)
    page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("dialog", lambda d: (log("DIALOG: " + d.message[:45]), d.accept()))

    page.goto(URL)
    page.wait_for_load_state("networkidle")
    try:
        page.wait_for_function("() => !!(window.jspdf && window.jspdf.jsPDF)", timeout=15000)
    except Exception:
        pass
    results["jspdf_carregado"] = page.evaluate("() => !!(window.jspdf && window.jspdf.jsPDF)")
    results["indexeddb_disponivel"] = page.evaluate("() => !!window.indexedDB")
    results["data_sem_autopreenchimento"] = page.evaluate("() => document.getElementById('fData').value === ''")
    log("0) jspdf=" + str(results["jspdf_carregado"]) + " | indexeddb=" + str(results["indexeddb_disponivel"]) + " | data vazia=" + str(results["data_sem_autopreenchimento"]))

    page.click("#btnSalvar")
    page.wait_for_timeout(150)
    results["salvar_vazio_bloqueado"] = page.locator("#recordList .record-item").count() == 0
    log("1) validação bloqueia vazio: " + str(results["salvar_vazio_bloqueado"]))

    # Bem 1: relatório, data, setor, plaqueta, descrição, 2 fotos, desc da foto 1, rotação
    page.fill("#fRelatorio", "Inventario Cozinha Camara")
    page.fill("#fData", "2026-12-02")
    page.fill("#fSetor", "COZINHA DA CAMARA")
    page.fill("#fPlaqueta", "28")
    page.fill("#fDescricao", "Armario em aco com 3 gavetas e 2 portas + pia em inox.")
    page.set_input_files("#fileFoto", [str(IMG), str(IMG2)])
    page.wait_for_timeout(1100)
    results["galeria_2_fotos"] = page.locator("#gallery .g-item").count() == 2
    page.fill(".g-item:nth-child(1) .g-desc", "Gaveteiro do lado esquerdo da pia")
    page.click(".g-item:nth-child(1) .g-btn:not(.crop):not(.del)")
    page.wait_for_timeout(300)
    # Corta a primeira foto arrastando a seleção
    page.click(".g-item:nth-child(1) .g-btn.crop")
    page.wait_for_timeout(250)
    cbox = page.locator("#cropWrap img").bounding_box()
    page.mouse.move(cbox["x"]+8, cbox["y"]+8)
    page.mouse.down()
    page.mouse.move(cbox["x"]+cbox["width"]*0.72, cbox["y"]+cbox["height"]*0.66, steps=8)
    page.mouse.up()
    page.click("#btnCropApply")
    page.wait_for_timeout(400)
    page.click("#btnSalvar")
    page.wait_for_timeout(300)

    recs = page.evaluate("() => window.__app.getRecords()")
    results["bem1_salvo"] = len(recs) == 1
    results["bem1_foto1_rot90"] = recs[0]["fotos"][0].get("rot") == 90
    results["bem1_foto1_desc"] = len(recs[0]["fotos"][0].get("desc", "")) > 5
    results["bem1_foto2_sem_rot"] = recs[0]["fotos"][1].get("rot") == 0
    results["bem1_foto1_crop"] = isinstance(recs[0]["fotos"][0].get("crop"), dict) and recs[0]["fotos"][0]["crop"].get("w",0) > 0.2
    results["bem1_foto1_orig"] = len(recs[0]["fotos"][0].get("orig","")) > 100
    results["campos_compartilhados_mantidos"] = (
        page.input_value("#fRelatorio") == "Inventario Cozinha Camara" and
        page.input_value("#fData") == "2026-12-02" and
        page.input_value("#fSetor") == "COZINHA DA CAMARA" and
        page.input_value("#fPlaqueta") == ""
    )
    log("2) bem1 salvo; rot90=" + str(results["bem1_foto1_rot90"]) +
        " desc=" + str(results["bem1_foto1_desc"]) +
        " mantidos=" + str(results["campos_compartilhados_mantidos"]))

    # Botão Limpar fotos: remove as fotos mantendo os campos do formulário
    page.set_input_files("#fileFoto", str(IMG2))
    page.wait_for_timeout(700)
    results["galeria_antes_limpar"] = page.locator("#gallery .g-item").count() >= 1
    page.click("#btnLimparFotos")
    page.wait_for_timeout(200)
    results["fotos_removidas_pelo_botao"] = page.locator("#gallery .g-item").count() == 0
    results["campos_mantidos_apos_limpar_fotos"] = page.input_value("#fSetor") == "COZINHA DA CAMARA"

    # Bem 2 reaproveitando relatório/setor/data
    page.fill("#fPlaqueta", "29")
    page.fill("#fDescricao", "Armario de parede suspenso com 3 portas e vidros.")
    page.set_input_files("#fileFoto", str(IMG2))
    page.wait_for_timeout(800)
    page.click("#btnSalvar")
    page.wait_for_timeout(300)
    recs = page.evaluate("() => window.__app.getRecords()")
    results["bem2_salvo"] = len(recs) == 2
    results["lista_2_bens"] = page.locator("#recordList .record-item").count() == 2
    results["badge_multiplas"] = page.locator(".r-badge").count() == 1
    page.screenshot(path=str(TMP / "teste-lista.png"), full_page=True)
    log("3) bem2 salvo=" + str(results["bem2_salvo"]) + " badge=" + str(results["badge_multiplas"]))

    # PDF individual do bem 1
    with page.expect_download(timeout=15000) as dl:
        page.locator("#recordList .record-item").first.locator("button", has_text="PDF").first.click()
    path = TMP / "bem1.pdf"
    dl.value.save_as(str(path))
    results["pdf_individual_header"] = path.read_bytes()[:5] == b"%PDF-"
    results["pdf_nome_com_plaqueta"] = "28" in dl.value.suggested_filename
    txt = subprocess.run(["pdftotext", "-enc", "UTF-8", str(path), "-"], capture_output=True, text=True, encoding="utf-8", errors="replace").stdout
    results["pdf_txt_setor"] = "COZINHA DA CAMARA" in txt.upper()
    results["pdf_txt_patrimonio"] = "PATRIM" in txt.upper()
    results["pdf_txt_foto1"] = "FOTO 1" in txt.upper()
    results["pdf_tamanho"] = path.stat().st_size
    log("4) PDF individual: nome=" + dl.value.suggested_filename +
        " setor=" + str(results["pdf_txt_setor"]) + " foto1=" + str(results["pdf_txt_foto1"]))

    # Paginacao: inclui mais bens (sem foto) e gera relatorio consolidado multi-pagina
    for n in range(30, 40):
        page.fill("#fPlaqueta", str(n))
        page.fill("#fDescricao", "Bem extra para teste de paginação, mobiliário diverso do setor.")
        page.click("#btnSalvar")
        page.wait_for_timeout(120)
    results["antes_paginacao"] = page.locator("#recordList .record-item").count() == 12

    with page.expect_download(timeout=15000) as dl2:
        page.click("#btnPdfAll")
    path2 = TMP / "todos.pdf"
    dl2.value.save_as(str(path2))
    results["pdf_todos_header"] = path2.read_bytes()[:5] == b"%PDF-"
    results["pdf_todos_nome_relatorio"] = "inventario" in dl2.value.suggested_filename.lower()
    txt2 = subprocess.run(["pdftotext", "-enc", "UTF-8", str(path2), "-"], capture_output=True, text=True, encoding="utf-8", errors="replace").stdout
    results["pdf_todos_bem2"] = "BEM 2" in txt2.upper()
    pages = int(subprocess.run(["pdfinfo", str(path2)], capture_output=True, text=True, encoding="utf-8", errors="replace").stdout
                .split("Pages:")[1].splitlines()[0].strip())
    results["pdf_todos_paginas_multiplas"] = pages >= 2
    results["pdf_todos_pagina"] = "PÁGINA 2" in txt2.upper() or "PAGINA 2" in txt2.upper()
    log("5) consolidado: nome=" + dl2.value.suggested_filename + " paginas=" + str(pages))

    # Remove os extras, voltando a 2 bens
    for _ in range(10):
        page.locator("#recordList .record-item").last.locator("button", has_text="Excluir").first.click()
        page.wait_for_timeout(100)
    results["limpeza_extras"] = len(page.evaluate("() => window.__app.getRecords()")) == 2

    # Backup
    with page.expect_download(timeout=10000) as dl3:
        page.click("#btnBackup")
    bpath = TMP / "backup.json"
    dl3.value.save_as(str(bpath))
    data = json.loads(bpath.read_text(encoding="utf-8"))
    recsB = data.get("records", [])
    results["backup_estrutura"] = data.get("app", "").startswith("inventario") and len(recsB) == 2
    results["backup_rot_preservada"] = recsB[0]["fotos"][0].get("rot") == 90
    results["backup_desc_preservada"] = len(recsB[0]["fotos"][0].get("desc", "")) > 5
    results["backup_crop_preservado"] = isinstance(recsB[0]["fotos"][0].get("crop"), dict) and recsB[0]["fotos"][0]["crop"].get("w",0) > 0.2
    log("6) backup estrutura=" + str(results["backup_estrutura"]) + " rot=" + str(results["backup_rot_preservada"]))

    # Restaurar
    page.evaluate("() => window.__app.resetBanco()")
    page.wait_for_timeout(300)
    page.set_input_files("#fileRestore", str(bpath))
    page.wait_for_timeout(600)
    recsR = page.evaluate("() => window.__app.getRecords()")
    results["restauracao_2"] = len(recsR) == 2
    results["restauracao_rot"] = recsR[0]["fotos"][0].get("rot") == 90
    results["restauracao_crop"] = isinstance(recsR[0]["fotos"][0].get("crop"), dict) and recsR[0]["fotos"][0]["crop"].get("w",0) > 0.2
    results["restauracao_desc"] = len(recsR[0]["fotos"][0].get("desc", "")) > 5
    results["restauracao_relatorio"] = recsR[0].get("relatorio") == "Inventario Cozinha Camara"
    page.screenshot(path=str(TMP / "teste-restauracao.png"), full_page=True)
    log("7) restaurado=" + str(results["restauracao_2"]) + " rot=" + str(results["restauracao_rot"]))

    # Botão Limpar página: zera campos e fotos, mas mantém bens salvos
    page.fill("#fRelatorio", "Rascunho temporario")
    page.fill("#fSetor", "SETOR TEMPORARIO")
    page.set_input_files("#fileFoto", str(IMG))
    page.wait_for_timeout(700)
    page.click("#btnLimparTudo")
    page.wait_for_timeout(250)
    results["limpa_pagina_campos"] = (
        page.input_value("#fRelatorio") == "" and page.input_value("#fSetor") == ""
        and page.input_value("#fPlaqueta") == "" and page.input_value("#fDescricao") == ""
        and page.locator("#gallery .g-item").count() == 0
    )
    results["limpa_pagina_mantem_salvos"] = len(page.evaluate("() => window.__app.getRecords()")) == 2

    # Câmera (headless trata erro sem quebrar)
    page.click("#btnCamera")
    page.wait_for_timeout(2500)
    if page.locator("#btnCancelCam").is_visible():
        page.click("#btnCancelCam")
    results["camera_sem_erro"] = len(errors) == 0
    log("8) camera ok=" + str(results["camera_sem_erro"]))

    # Excluir
    page.locator("#recordList .record-item").first.locator("button", has_text="Excluir").first.click()
    page.wait_for_timeout(300)
    results["exclusao"] = len(page.evaluate("() => window.__app.getRecords()")) == 1
    log("9) exclusão=" + str(results["exclusao"]))

    # 10) Limpar bens salvos
    page.click("#btnLimparRegistros")
    page.wait_for_timeout(250)
    results["limpar_bens_salvos"] = len(page.evaluate("() => window.__app.getRecords()")) == 0
    results["lista_vazia"] = page.locator("#recordList .record-item").count() == 0
    log("10) limpar bens salvos=" + str(results["limpar_bens_salvos"]))

    browser.close()

log("=== RESULTADOS ===")
for k, v in results.items():
    log(f"{k}: {v}")
log("=== ERROS DE CONSOLE ===")
for e in errors:
    log(e)

failed = [k for k, v in results.items() if v is False]
if failed or errors:
    log("FALHAS: " + ", ".join(failed))
    sys.exit(1)
log("TUDO OK")
