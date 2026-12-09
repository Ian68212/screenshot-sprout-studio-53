"""Exercita a interface em telas de celular e desktop, com respostas fiscais e de OS isoladas."""
import json
from base64 import b64decode
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from os import getenv
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

base = Path(__file__).resolve().parents[1] / "public"
pixel = b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a41AAAAAASUVORK5CYII=")
server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(base)))
Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}/oficina/index.html"
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=getenv("CHROMIUM_EXECUTABLE"))
    for largura in [390, 1366]:
        ctx = browser.new_context(viewport={"width": largura, "height": 850}, has_touch=largura==390)
        page = ctx.new_page()
        os = dict(id=22, maquina=3, plaqueta="RX-0000003", dados={}, fase="Rascunho", versao=1,
                  fotos=[], itens=[], orcamentos=[], materiais=[], ferramentas=[], documentos=[],
                  receber=[], pagar=[], historico=[], visitas=[])
        tentativas = []
        erros=[]
        page.on("pageerror",lambda erro: erros.append(str(erro)))
        cadastro=[]
        def responder(route):
            endpoint = urlsplit(route.request.url).path.split("/api/oficina")[-1]
            if endpoint == "/acesso":
                result = {"acoes":{"ordem-servico":True,"receber": True}, "fases":["Rascunho","Recebida"]}
            elif endpoint == "/painel":
                result = {"ordens":cadastro,"indicadores":{"abertas":len(cadastro)},"total":len(cadastro),"paginas":1}
            elif endpoint == "/ordens":
                cadastro[:] = [dict(id=22, fase="Rascunho",modelo="Prensa de teste",cliente="Oficina")]
                result = [] if route.request.method == "GET" else {"id":22}
            elif endpoint == "/ordens/22":
                result = os
            elif endpoint == "/ordens/22/fotos":
                tentativas.append(1)
                if len(tentativas) == 1:
                    route.abort("failed")
                    return
                result = {"id":len(os["fotos"])+1,"categoria":"Entrada","legenda":"Teste"}
                os["fotos"].append(result)
            elif "/fotos/" in endpoint:
                route.fulfill(body=pixel, content_type="image/png")
                return
            else:
                result = []
            route.fulfill(body=json.dumps(result), content_type="application/json")
        page.route("**/api/oficina/**", responder)
        page.goto(url)
        page.get_by_role("button",name="Receber equipamento",exact=True).click()
        expect(page.get_by_label("Sigla da unidade")).to_be_visible()
        for n in range(4):
            camera = page.get_by_role("button", name="Tirar foto" if n==0 else "Tirar próxima", exact=True)
            with page.expect_file_chooser() as event:
                camera.click()
            chooser = event.value
            assert chooser.element.get_attribute("capture") == "environment"
            chooser.set_files({"name":f"foto{n}.png","mimeType":"image/png","buffer":pixel})
            if n == 0:
                page.get_by_role("button",name="Tentar novamente").click()
            expect(page.locator("figure")).to_have_count(n+1)
        with page.expect_file_chooser() as event:
            page.get_by_role("button",name="Selecionar da galeria").click()
        assert event.value.is_multiple()
        page.reload()
        expect(page.locator("figure")).to_have_count(4)
        assert len(tentativas)==5
        page.get_by_role("button",name="Resumo da OS",exact=True).click()
        expect(page.locator(".metrics .metric")).to_have_count(6)
        expect(page.locator(".tabs button")).to_have_count(8)
        expect(page.locator(".ticket.selected")).to_have_count(1)
        with page.expect_file_chooser() as event:
            page.get_by_role("button",name="Anexar foto",exact=True).click()
        assert event.value.element.get_attribute("capture") == "environment"
        for aba in ["Etapas e execução","Materiais e ferramentas","Notas e financeiro","Relatório ao cliente","Histórico da máquina","Orçamentos e serviços","Resumo da OS"]:
            page.get_by_role("button",name=aba,exact=True).click()
            expect(page.locator(".tabs .active")).to_have_text(aba)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        assert not erros, erros
        if getenv("RODRINOX_CAPTURA"):
            page.screenshot(path=getenv("RODRINOX_CAPTURA")+str(largura)+".png")
        ctx.close()
    browser.close()
server.shutdown()
