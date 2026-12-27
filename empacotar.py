"""Rodar antes de cada publicação. Faz duas coisas:
1. Carimba a versão nos endereços de js e css do index.html (?v=...), para o navegador não misturar versões.
2. Junta o site inteiro em um único arquivo (inventario-patrimonial-offline.html), que abre com dois cliques.
Uso: python empacotar.py
"""
import base64
import hashlib
import re
from pathlib import Path

BASE = Path(__file__).parent
ler = lambda p: (BASE / p).read_text(encoding="utf-8")


CARIMBO = re.compile(r'((?:src|href)="(?:js|css)/[^"?]+)(?:\?v=\w+)?"')


def versao():
    """Impressão do conteúdo de todos os js e css (ignora diferença de fim de linha)."""
    h = hashlib.sha256()
    for p in sorted([*(BASE / "js").glob("*.js"), *(BASE / "css").glob("*.css")]):
        h.update(p.name.encode() + p.read_bytes().replace(b"\r\n", b"\n"))
    return h.hexdigest()[:10]


def main():
    html = CARIMBO.sub(lambda m: f'{m[1]}?v={versao()}"', ler("index.html"))
    (BASE / "index.html").write_text(html, encoding="utf-8", newline="\n")
    html = CARIMBO.sub(r'\1"', html)  # no arquivo único não há endereço para carimbar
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
