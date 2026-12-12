from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlparse,parse_qs
import functools,json,re
PUBLIC=Path(__file__).resolve().parents[1]/"public"
class Handler(SimpleHTTPRequestHandler):
    def translate_path(self,path):
        if path.startswith("/colaborador/"): path=path[len("/colaborador"):]
        return super().translate_path(path)
    def end_headers(self):
        self.send_header("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:")
        super().end_headers()
server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Handler,directory=str(PUBLIC)))
Thread(target=server.serve_forever,daemon=True).start()
data={"dia":"2026-12-12","cardapio":[{"id":10,"refeicao_id":20,"nome":"Frango Grelhado","descricao":"Arroz e feijão","tem_foto":0,"disponivel":1},{"id":11,"refeicao_id":21,"nome":"Carne de Panela","descricao":"Arroz e batata","tem_foto":0,"disponivel":1}],"pedido":None,"mimos":[{"id":5,"nome":"Chocolate","descricao":"Cortesia","aceitou":None}]}
rows=[{"id":8,"dia":"2026-12-10","cardapio_id":8,"nome":"Refeição anterior","status":"entregue","tem_foto":0}]
calls=[]
def mock(route):
    req=route.request
    u=urlparse(req.url)
    calls.append((req.method,u.path,parse_qs(u.query)))
    if u.path.endswith("/minha/pedido"):
        assert req.headers.get("x-portal")=="1"
        assert req.post_data_json["cardapioId"]=="11"
        data["pedido"]={"id":15,"cardapio_id":11,"nome":"Carne de Panela","status":"registrado"}
        rows.insert(0,{"id":15,"dia":data["dia"],"cardapio_id":11,"nome":"Carne de Panela","status":"registrado","tem_foto":0})
        result={"id":15}
    elif u.path.endswith("/minha/mimos/5"):
        data["mimos"][0]["aceitou"]=req.post_data_json["aceitou"]
        result={"aceitou":True}
    elif u.path.endswith("/minha/historico"):result={"registros":rows,"mais":False}
    elif u.path.endswith("/minha"):result=data
    else:route.fulfill(status=404,body="{}");return
    route.fulfill(status=200,content_type="application/json",body=json.dumps(result))
try:
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True)
        page=browser.new_page(viewport={"width":1500,"height":950})
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.route(re.compile(r"/api/alimentacao/minha(?:/|$)"),mock)
        page.goto(f"http://127.0.0.1:{server.server_port}/alimentacao-minha.html")
        expect(page.locator(".meal")).to_have_count(2)
        expect(page.locator("#history-body tr")).to_contain_text("Refeição anterior")
        expect(page.locator("#confirm")).to_be_disabled()
        page.get_by_role("button",name=re.compile("Opção 1: Frango")).click()
        expect(page.locator("#confirm")).to_be_enabled()
        page.locator("#cancel").click()
        expect(page.locator("#confirm")).to_be_disabled()
        page.get_by_role("button",name=re.compile("Opção 2: Carne")).click()
        page.locator("#confirm").click()
        expect(page.locator("#success")).to_be_visible()
        expect(page.locator("#confirmed-name")).to_contain_text("Carne de Panela")
        expect(page.locator(".meal").nth(0)).to_be_disabled()
        page.reload()
        expect(page.locator("#success")).to_be_visible()
        page.locator("#period").select_option("30")
        expect(page.locator("#history-body")).to_contain_text("Refeição anterior")
        page.get_by_role("button",name="Sim, quero").click()
        expect(page.locator("#mimos")).to_contain_text("Você aceitou.")
        page.set_viewport_size({"width":390,"height":844})
        expect(page.locator(".meal").first).to_be_visible()
        assert page.locator("body").evaluate("el=>el.scrollWidth")<=390
        assert any(q.get("periodo")==["30"] for _,_,q in calls)
        assert sum(p.endswith("/minha/pedido") and m=="POST" for m,p,_ in calls)==1
        assert not errors,errors

        # Actual RH click handler and WebView user-agent, with a minimal portal shell.
        shell='<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><nav id="menu"><button data-tab="rh">Meu RH</button></nav><div id="rh"></div><script src="/colaborador/rh.js"></script><script src="/rh-test-init.js"></script></body></html>'
        init='window.openTab=(tab,mode)=>window.renderRh(document.getElementById("rh"),false,mode);window.iniciarAtalhoRh();if(!document.querySelector("#rh").children.length)window.openTab("rh","minhas");'
        def rh_mock(route):
            p=urlparse(route.request.url).path
            result={"configuracao":{"pessoal":True,"assuntos":{},"estados":{}},"status":{"liberado":False},"notificacoes":{"minhas":0,"pendentes":0,"documentos":0},"solicitacoes":{"itens":[],"proxima":False}}.get(p.rsplit("/",1)[-1],{})
            route.fulfill(status=200,content_type="application/json",body=json.dumps(result))
        origin=f"http://127.0.0.1:{server.server_port}"
        def setup_nav(p):
            p.route(re.compile(r"/colaborador/(?:painel/)?(?:oficial|homologacao)/?(?:\?.*)?$"),lambda r:r.fulfill(status=200,content_type="text/html",body=shell))
            p.route("**/rh-test-init.js",lambda r:r.fulfill(status=200,content_type="application/javascript",body=init))
            p.route(re.compile(r"/colaborador/api/rh/"),rh_mock)
            p.route(re.compile(r"/api/alimentacao/minha(?:/|$)"),mock)
        mobile=browser.new_page(viewport={"width":390,"height":844},user_agent="Mozilla/5.0 Android RodrinoxAndroid/1.0")
        setup_nav(mobile)
        mobile.goto(origin+"/colaborador/oficial/")
        meal_button=mobile.locator('[data-rh-do="refeicao"]')
        expect(meal_button).to_be_visible()
        meal_button.click()
        expect(mobile).to_have_url(re.compile(r"/colaborador/alimentacao-minha\.html\?v=mobile-2&origem=colaborador$"))
        expect(mobile.locator(".hero h1")).to_be_visible()
        expect(mobile.locator("#back-to-rh")).to_be_visible()
        assert mobile.evaluate("window.scrollY")==0
        mobile.locator("#back-to-rh").click()
        expect(mobile.locator('[data-rh-do="refeicao"]')).to_be_visible()
        mobile.locator('[data-rh-do="refeicao"]').click()
        expect(mobile.locator("#back-to-rh")).to_be_visible()
        mobile.go_back()
        expect(mobile.locator('[data-rh-do="refeicao"]')).to_be_visible()
        mobile.set_viewport_size({"width":900,"height":420})
        mobile.goto(origin+"/colaborador/painel/oficial/")
        mobile.locator('[data-rh-do="refeicao"]').click()
        expect(mobile).to_have_url(re.compile(r"origem=admin$"))
        mobile.locator("#back-to-rh").click()
        expect(mobile.locator('[data-rh-do="refeicao"]')).to_be_visible()
        desktop=browser.new_page(viewport={"width":1500,"height":950})
        setup_nav(desktop)
        desktop.goto(origin+"/colaborador/oficial/")
        desktop.locator('[data-rh-do="refeicao"]').click()
        expect(desktop.locator('iframe[title="Minha Refeição"]')).to_be_visible()
        expect(desktop).to_have_url(origin+"/colaborador/oficial/")
        expect(desktop.frame_locator('iframe[title="Minha Refeição"]').locator("#back-to-rh")).to_be_hidden()
        browser.close()
finally:
    server.shutdown()
