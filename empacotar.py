"""Junta o site inteiro em um único arquivo (inventario-patrimonial-offline.html), que abre com dois cliques.
Uso: python empacotar.py
"""
import base64
import re
from pathlib import Path

BASE = Path(__file__).parent
ler = lambda p: (BASE / p).read_text(encoding="utf-8")


def main():
    html = ler("index.html")
    fonte = base64.b64encode((BASE / "fontes/inter.woff2").read_bytes()).decode()
    css = ler("css/app.css").replace("../fontes/inter.woff2", "data:font/woff2;base64," + fonte)
    icone = "data:image/svg+xml;base64," + base64.b64encode((BASE / "icones/icone.svg").read_bytes()).decode()

    html = html.replace('<link rel="stylesheet" href="css/app.css">', "<style>\n" + css + "</style>")
    html = html.replace("icones/icone.svg", icone)
    html = re.sub(r'<link rel="(apple-touch-icon|manifest)"[^>]*>\n', "", html)
    html = html.replace('<script src="js/jspdf', '<script>window.PLAQUETA_ARQUIVO_UNICO=true</script>\n<script src="js/jspdf')
    html = re.sub(r'<script src="([^"]+)"></script>', lambda m: "<script>\n" + ler(m[1]) + "\n</script>", html)

    assert not re.search(r'(src|href)="(js|css|icones)/', html), "sobrou arquivo externo"
    (BASE / "inventario-patrimonial-offline.html").write_text(html, encoding="utf-8", newline="\n")
    print("inventario-patrimonial-offline.html:", len(html.encode()) // 1024, "KB")


if __name__ == "__main__":
    main()
