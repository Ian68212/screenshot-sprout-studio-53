"""Exercise the packaged extension with isolated Bling and portal fixtures."""
import hashlib
import tempfile
import zipfile
from base64 import b64decode
from pathlib import Path
from time import monotonic
from urllib.parse import urlparse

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

    def serve(route):
        url = urlparse(route.request.url)
        if url.hostname == 'www.bling.com.br' and url.path == '/ordem.servicos.php':
            order_pages.append(url.path)
            return route.fulfill(content_type='text/html', body=ORDER)
        if url.hostname == 'rodrinoxpro.com.br' and url.path == '/colaborador/fotos-os/conexao.html':
            return route.fulfill(path=PUBLIC / 'conexao.html', content_type='text/html')
        prefix = '/colaborador/api/bling/ordens-servico/fotos-chrome/'
        if url.hostname == 'rodrinoxpro.com.br' and url.path.startswith(prefix):
            action = url.path.removeprefix(prefix)
            assert route.request.method == 'POST'
            assert route.request.headers.get('origin') == 'https://rodrinoxpro.com.br'
            actions.append(action)
            if action == 'proxima':
                return route.fulfill(json={'foto': JOB})
            body = route.request.post_data_json
            assert body['reserva'] == JOB['reserva']
            if action == '1/confirmar':
                assert (body['nome'], body['ordem'], body['numero']) == (FILENAME, '23', '101')
            return route.fulfill(json={'ok': True})
        if url.scheme == 'chrome-extension':
            return route.continue_()
        return route.abort()

    context = browser.launch_persistent_context(
        profile, channel='chromium', headless=True,
        args=[f'--disable-extensions-except={extension}', f'--load-extension={extension}',
              '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
        ignore_default_args=['--disable-extensions'],
    )
    try:
        context.route('**/*', serve)
        worker = next(iter(context.service_workers), None) or context.wait_for_event('serviceworker')
        popup = context.new_page()
        popup.goto(worker.url.rsplit('/', 1)[0] + '/painel.html')
        popup.get_by_role('button', name='Ativar sincronização').click()
        deadline = monotonic() + 50
        while '1/confirmar' not in actions and monotonic() < deadline:
            popup.wait_for_timeout(200)
        print('Operações:', actions, 'Abas da OS:', len(order_pages), 'Painel:', popup.locator('#estado').inner_text())
        assert actions == ['proxima', '1/registrar', '1/revisar', '1/confirmar']
        assert len(order_pages) == 2
        popup.get_by_role('button', name='Pausar').click()
        popup.get_by_role('button', name='Ativar sincronização').wait_for()
    finally:
        context.close()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as extension, tempfile.TemporaryDirectory() as profile:
        with zipfile.ZipFile(PUBLIC / 'rodrinox-fotos-chrome.zip') as archive:
            archive.extractall(extension)
        with sync_playwright() as playwright:
            validate(playwright.chromium, profile, extension)
