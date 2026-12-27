"""Servidor local, com a nuvem desligada: o app abre direto, sem login, e nada do teste vai para o Supabase.
O `python -m http.server` recusa conexões com várias páginas abertas; este aceita fila maior.
Uso: python testes/servidor.py   (abre em http://127.0.0.1:8850/)
"""
import functools
import http.server
import pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent


class Pasta(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path.split("?")[0] != "/js/config.js":
            return super().do_GET()
        corpo = b"window.Plaqueta=window.Plaqueta||{};window.Plaqueta.config={url:'',chave:''};"
        self.send_response(200)
        self.send_header("Content-Type", "text/javascript")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)


class Servidor(http.server.ThreadingHTTPServer):
    request_queue_size = 128


def criar(porta=0):
    return Servidor(("127.0.0.1", porta), functools.partial(Pasta, directory=str(RAIZ)))


if __name__ == "__main__":
    s = criar(8850)
    print("http://127.0.0.1:8850/")
    s.serve_forever()
