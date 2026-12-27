"""Servidor local. O `python -m http.server` recusa conexões com várias páginas abertas; este aceita fila maior.
Uso: python testes/servidor.py   (abre em http://127.0.0.1:8850/)
"""
import functools
import http.server
import pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent


class Pasta(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


class Servidor(http.server.ThreadingHTTPServer):
    request_queue_size = 128


def criar(porta=0):
    return Servidor(("127.0.0.1", porta), functools.partial(Pasta, directory=str(RAIZ)))


if __name__ == "__main__":
    s = criar(8850)
    print("http://127.0.0.1:8850/")
    s.serve_forever()
