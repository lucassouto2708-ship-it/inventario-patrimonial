"""Relatório em PDF: nada cortado, todas as fotos presentes, continuação identificada e setor de cada bem.
Uso: python testes/teste_relatorio.py   (precisa do PyMuPDF: pip install pymupdf)
"""
import base64, io, json, pathlib, re, sys, tempfile, threading
import pymupdf
from PIL import Image
from playwright.sync_api import sync_playwright
import servidor

sys.stdout.reconfigure(encoding="utf-8")
srv = servidor.criar(); threading.Thread(target=srv.serve_forever, daemon=True).start()
TMP = pathlib.Path(tempfile.mkdtemp(prefix="relatorio-")); falhas = []


def ok(nome, cond, extra=""):
    print(("ok    " if cond else "FALHA ") + nome, extra, flush=True)
    if not cond:
        falhas.append(nome)


def img(w, h):
    b = io.BytesIO(); Image.new("RGB", (w, h), (34, 86, 140)).save(b, "JPEG")
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()


DEITADA, EM_PE = img(400, 300), img(300, 400)


def bem(k, fotos, setor="Copa", desc="Mesa", leg=""):
    return {"id": f"r{k:03}", "relatorio": "Inventário", "data": "2026-12-02", "setor": setor, "plaqueta": f"P{k:03}", "descricao": desc,
            "fotos": [{"src": EM_PE if z % 3 else DEITADA, "desc": leg, "rot": 90 if z == 4 else 0} for z in range(fotos)]}


with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")

    def gerar(bens):
        """Devolve, por página, as palavras e as imagens com posição (em pontos)."""
        c = b.new_context(accept_downloads=True); g = c.new_page(); g.on("pageerror", lambda e: falhas.append(str(e)))
        g.goto(f"http://127.0.0.1:{srv.server_port}/"); g.wait_for_function("window.__app")
        f = TMP / "b.json"; f.write_text(json.dumps({"records": bens}), encoding="utf-8")
        g.set_input_files("#fileRestore", str(f)); g.wait_for_function(f"__app.getRecords().length=={len(bens)}")
        with g.expect_download(timeout=60000) as d:
            g.click("#btnPdfAll")
        d.value.save_as(TMP / "r.pdf"); c.close()
        with pymupdf.open(TMP / "r.pdf") as doc:
            return [([(w[4], *w[:4]) for w in pg.get_text("words")], [i["bbox"] for i in pg.get_image_info()]) for pg in doc]

    def conferir(nome, bens):
        paginas = gerar(bens); mm = 72 / 25.4; limite = 283 * mm
        assert paginas, "PDF sem páginas"
        pgs = [x[0] for x in paginas]; imgs = [i for x in paginas for i in x[1]]
        ruins = [i for i in imgs if i[0] < 13.9 * mm or i[1] < 12 * mm or i[2] > 196.1 * mm or i[3] > 280.1 * mm]
        ok(f"{nome}: nenhuma foto cortada", not ruins and len(imgs) == sum(len(x["fotos"]) for x in bens), f"{len(imgs)} imagens")
        cruza = [1 for _, l in paginas for a in range(len(l)) for c in range(a) if min(l[a][2], l[c][2]) - max(l[a][0], l[c][0]) > 1 and min(l[a][3], l[c][3]) - max(l[a][1], l[c][1]) > 1]
        ok(f"{nome}: nenhuma foto por cima de outra", not cruza)
        sob = [w[0] for ws, l in paginas for w in ws for i in l if w[1] < i[2] - 1 and w[3] > i[0] + 1 and w[2] < i[3] - 1 and w[4] > i[1] + 1]
        ok(f"{nome}: nenhum texto por cima de foto", not sob, str(sob[:5]))
        fora = [w for pg in pgs for w in pg if w[1] < 0 or w[3] > 210 * mm or (w[4] > limite and w[2] < 285 * mm)]
        ok(f"{nome}: nada passa da folha nem invade o rodapé", not fora, str(fora[:3]))
        textos = [" ".join(w[0] for w in pg) for pg in pgs]
        n = sum(len(x["fotos"]) for x in bens); achadas = sum(len(re.findall(r"\bFoto \d+\b(?! de)", t)) for t in textos)
        ok(f"{nome}: todas as fotos estão no relatório", achadas == n, f"{achadas} de {n}, {len(pgs)} página(s)")
        ok(f"{nome}: assinaturas só na última página", ["Conferidor" in t for t in textos] == [False] * (len(pgs) - 1) + [True])
        ok(f"{nome}: páginas numeradas", all(f"Página {i + 1} de {len(pgs)}" in t for i, t in enumerate(textos)))
        ok(f"{nome}: toda página diz de qual bem é", all("Bem " in t or "Conferidor" in t for t in textos))
        return textos

    for n in (0, 1, 5, 6, 7, 10, 11, 31):
        conferir(f"{n} fotos", [bem(1, n)])
    t = conferir("31 fotos com legenda", [bem(1, 31, leg="Detalhe da porta com amassado no canto inferior esquerdo e etiqueta antiga")])
    ok("continuação identificada com o bem e as fotos", all("P001 (continuação)" in x and re.search(r"Fotos? \d+( a \d+)? de 31", x) for x in t[1:-1]), t[1][:140])
    rot = [re.search(r"Fotos (\d+) a (\d+) de 31", x) for x in t[1:]]
    ok("a faixa anuncia exatamente as fotos da página", all(m and {int(x) for x in re.findall(r"\bFoto (\d+)\b", y)} == set(range(int(m[1]), int(m[2]) + 1)) for m, y in zip(rot, t[1:]) if "continuação" in y))

    setores = ["Copa", "Plenário", "Arquivo"]
    t = " ".join(conferir("3 setores com 8 fotos", [bem(k + 1, 8, s) for k, s in enumerate(setores)]))
    ok("cada bem mostra o próprio setor", all(re.search(rf"P00{k + 1} Setor: {s}", t) for k, s in enumerate(setores)))
    conferir("20 bens com quantidades variadas", [bem(k, k % 9, setores[k % 3]) for k in range(20)])
    longa = " ".join(f"palavra{i}" for i in range(1500))
    t = " ".join(conferir("descrição de várias páginas", [bem(1, 5, desc=longa), bem(2, 0, desc=longa)]))
    ok("descrição longa sai inteira", all(t.count(f"palavra{i} ") == 2 for i in (0, 1, 400, 700, 1000, 1499)))
    conferir("setor e plaqueta enormes", [{**bem(1, 7, "Setor de Almoxarifado Central e Arquivo Permanente " * 6), "plaqueta": ", ".join(map(str, range(300)))}])
    b.close()

print("TUDO OK" if not falhas else "FALHAS:\n" + "\n".join(falhas))
sys.exit(bool(falhas))
