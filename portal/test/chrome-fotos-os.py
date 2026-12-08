"""Exercise the packaged extension with isolated Bling and portal fixtures."""
import hashlib
import base64
import json
import ssl
import subprocess
import tempfile
import threading
import zipfile
from base64 import b64decode
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from time import monotonic

from playwright.sync_api import sync_playwright

PUBLIC = Path(__file__).resolve().parents[1] / 'public' / 'fotos-os'
IMAGE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/T1sAAAAASUVORK5CYII='
FILENAME = 'OS-101-' + hashlib.sha256(b64decode(IMAGE)).hexdigest()[:32] + '.png'
JOB = dict(tarefa='1', id='23', numero='101', nome=FILENAME, mime='image/png',
           imagem=IMAGE, tentou=False, reserva='synthetic-lease')
ORDER = '''<!doctype html><meta charset="utf-8">
<p class="Profile-name">RODRINOXPRO</p><h1>Ordem de serviço - 101</h1>
<a href="#attachments" id="tab">Anexos</a><button id="botaoSalvar">Salvar</button>
<div id="attachments" hidden><button id="add">Anexar arquivo</button>
<table><tbody><tr><td id="row"></td></tr></tbody></table></div>
<dialog><span class="ui-dialog-title">Anexar</span><input type="file">
<button class="ui-dialog-titlebar-close">Fechar</button></dialog>
<script>
const dialog = document.querySelector('dialog');
dialog.setAttribute('role', 'dialog');
row.textContent = localStorage.saved || 'Nenhum anexo';
tab.onclick = e => { e.preventDefault(); attachments.hidden = false; };
add.onclick = () => dialog.showModal();
dialog.querySelector('input').onchange = e => { row.textContent = e.target.files[0].name; };
dialog.querySelector('button').onclick = () => dialog.close();
botaoSalvar.onclick = () => { localStorage.saved = row.textContent; location.hash = 'list'; };
</script>'''


def validate(browser, profile, extension):
    actions = []
    order_pages = []
    stream_ready = threading.Event()
    received_photo = threading.Event()
    finished = threading.Event()

    # Tabs created by chrome.tabs.create can navigate before Playwright attaches.
    # A private HTTPS fixture also covers their very first navigation.
    class Fixture(BaseHTTPRequestHandler):
        def reply(self, status, mime, payload):
            self.send_response(status)
            self.send_header('Content-Type', mime)
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def do_GET(self):
            host = self.headers.get('Host')
            if host == 'www.bling.com.br' and self.path == '/ordem.servicos.php':
                order_pages.append(self.path)
                return self.reply(200, 'text/html; charset=utf-8', ORDER.encode())
            if host == 'rodrinoxpro.com.br' and self.path.endswith('/fotos-chrome/avisos'):
                self.send_response(200)
                self.send_header('Content-Type', 'text/event-stream')
                self.end_headers()
                self.wfile.write(b": conectado\n\n")
                self.wfile.flush()
                stream_ready.set()
                if received_photo.wait(45):
                    self.wfile.write(b"event: fila\ndata: consultar\n\n")
                    self.wfile.flush()
                    finished.wait(50)
                return
            if host == 'rodrinoxpro.com.br' and self.path == '/colaborador/fotos-os/conexao.html':
                return self.reply(200, 'text/html', (PUBLIC / 'conexao.html').read_bytes())
            self.reply(404, 'text/plain', b'')

        def do_POST(self):
            prefix = '/colaborador/api/bling/ordens-servico/fotos-chrome/'
            if (self.headers.get('Host') != 'rodrinoxpro.com.br' or not self.path.startswith(prefix)
                    or self.headers.get('Origin') != 'https://rodrinoxpro.com.br'):
                return self.reply(403, 'text/plain', b'')
            action = self.path.removeprefix(prefix)
            body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            result = {'ok': True}
            if action == 'proxima':
                result = {'foto': JOB if received_photo.is_set() and '1/confirmar' not in actions else None}
            elif body.get('reserva') != JOB['reserva']:
                return self.reply(409, 'text/plain', b'')
            elif action == '1/confirmar' and (body.get('nome'), body.get('ordem'), body.get('numero')) != (FILENAME, '23', '101'):
                return self.reply(409, 'text/plain', b'')
            actions.append(action)
            self.reply(200, 'application/json', json.dumps(result).encode())

    key = Path(profile) / 'fixture.key'
    cert = Path(profile) / 'fixture.pem'
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
                    '-keyout', str(key), '-out', str(cert), '-subj', '/CN=Rodrinox fixture',
                    '-addext', 'subjectAltName=DNS:rodrinoxpro.com.br,DNS:www.bling.com.br'],
                   check=True, capture_output=True)
    public_key = subprocess.check_output(['openssl', 'pkey', '-in', str(key), '-pubout', '-outform', 'DER'])
    pin = base64.b64encode(hashlib.sha256(public_key).digest()).decode()
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(cert, key)
    server = ThreadingHTTPServer(('127.0.0.1', 0), Fixture)
    server.socket = tls.wrap_socket(server.socket, server_side=True)
    port = server.server_port
    threading.Thread(target=server.serve_forever, daemon=True).start()
    mapping = f'MAP rodrinoxpro.com.br 127.0.0.1:{port},MAP www.bling.com.br 127.0.0.1:{port},MAP * ~NOTFOUND'
    context = browser.launch_persistent_context(
        profile, channel='chromium', headless=True,
        args=[f'--disable-extensions-except={extension}', f'--load-extension={extension}',
              '--disable-background-networking', '--no-proxy-server', f'--host-resolver-rules={mapping}',
              f'--ignore-certificate-errors-spki-list={pin}'],
        ignore_default_args=['--disable-extensions'],
    )
    try:
        worker = next(iter(context.service_workers), None) or context.wait_for_event('serviceworker')
        local = context.new_page()
        local.goto((Path(extension) / 'painel.html').as_uri())
        assert local.get_by_text('Você abriu um arquivo da pasta.', exact=False).is_visible()
        assert not local.get_by_role('button', name='Ativar sincronização').count()
        assert not actions

        activation_url = worker.url.rsplit('/', 1)[0] + '/painel.html'
        deadline = monotonic() + 10
        while all(page.url != activation_url for page in context.pages) and monotonic() < deadline:
            local.wait_for_timeout(100)
        popup = next(page for page in context.pages if page.url == activation_url)
        assert not popup.locator('#instalacao').is_visible()
        popup.get_by_role('button', name='Ativar sincronização').click()
        deadline = monotonic() + 12
        while not (stream_ready.is_set() and 'proxima' in actions) and monotonic() < deadline:
            popup.wait_for_timeout(100)
        assert stream_ready.is_set() and actions == ['proxima']
        received_photo.set()
        deadline = monotonic() + 40
        while '1/confirmar' not in actions and monotonic() < deadline:
            popup.wait_for_timeout(200)
        print('Operações:', actions, 'Abas da OS:', len(order_pages), 'Painel:', popup.locator('#estado').inner_text())
        assert actions[:5] == ['proxima', 'proxima', '1/registrar', '1/revisar', '1/confirmar']
        assert len(order_pages) == 2
        popup.get_by_role('button', name='Pausar').click()
        popup.get_by_role('button', name='Ativar sincronização').wait_for()
    finally:
        finished.set()
        context.close()
        server.shutdown()
        server.server_close()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as extension, tempfile.TemporaryDirectory() as profile:
        with zipfile.ZipFile(PUBLIC / 'rodrinox-fotos-chrome.zip') as archive:
            archive.extractall(extension)
        with sync_playwright() as playwright:
            validate(playwright.chromium, profile, extension)
