from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlparse,parse_qs
import functools,json,re,os
PUBLIC=Path(__file__).resolve().parents[1]/"public"
class Handler(SimpleHTTPRequestHandler):
    def translate_path(self,path):
        for prefix,local in [("/colaborador/painel/oficial/","/painel/homologacao/"),("/colaborador/oficial/","/homologacao/"),("/colaborador/","/")]:
            if path.startswith(prefix):
                path=local+path[len(prefix):]
                break
        return super().translate_path(path)
    def end_headers(self):
        self.send_header("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:")
        super().end_headers()
server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Handler,directory=str(PUBLIC)))
Thread(target=server.serve_forever,daemon=True).start()
data={"dia":"2026-12-12","cardapio":[{"id":10,"refeicao_id":20,"nome":"Frango Grelhado","descricao":"Arroz e feijão","tem_foto":0,"disponivel":1},{"id":11,"refeicao_id":21,"nome":"Carne de Panela","descricao":"Arroz e batata","tem_foto":0,"disponivel":1}],"pedido":None,"mimos":[{"id":5,"nome":"Chocolate","descricao":"Cortesia","aceitou":None}]}
rows=[{"id":8,"dia":"2026-12-10","cardapio_id":8,"nome":"Refeição anterior","status":"entregue","tem_foto":0}]
calls=[]
def portal_shell(route):
    admin="/painel/" in route.request.url
    source=PUBLIC/("painel/homologacao/index.html" if admin else "homologacao/index.html")
    # Use the actual portal shell and styles; unrelated module scripts are outside this test.
    html=re.sub(r"<script\b[^>]*>.*?</script>","",source.read_text(),flags=re.S)
    html=html.replace("</body>",'<script src="/colaborador/rh.js"></script></body>')
    route.fulfill(status=200,content_type="text/html",body=html)

def portal_navigation(browser,admin):
    page=browser.new_page(viewport={"width":1366,"height":768})
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    pending=[]
    notifications={"minhas":0,"minhas_revisao":"0","equipe":0,"documentos":0,"pendentes":0}
    hold_list=[True]
    def rh_mock(route):
        path=urlparse(route.request.url).path
        if path.endswith("/configuracao"):result={"pessoal":True,"equipe":False,"assuntos":[],"estados":{}}
        elif path.endswith("/ponto/status"):result={"liberado":False}
        elif path.endswith("/notificacoes"):result=notifications
        elif path.endswith("/solicitacoes"):
            if hold_list[0]:pending.append(route);return
            result={"itens":[],"proxima":False}
        else:result={}
        route.fulfill(status=200,content_type="application/json",body=json.dumps(result))
    page.route(re.compile(r"/api/alimentacao/minha(?:/|$)"),mock)
    page.route(re.compile(r"/colaborador/api/rh/"),rh_mock)
    page.route(re.compile(r"/colaborador/(?:painel/)?oficial/$"),portal_shell)
    url=f"http://127.0.0.1:{server.server_port}/colaborador/"+("painel/" if admin else "")+"oficial/"
    page.goto(url)
    page.evaluate("""async () => {
      // acesso.js normally reveals the authenticated administrator shell.
      document.body.style.visibility='visible';
      document.querySelector('#hero').hidden=true;
      document.querySelector('#home').hidden=true;
      document.querySelector('#details').hidden=false;
      await window.renderRh(document.querySelector('#items'),false,'minhas');
    }""")
    if folder:=os.environ.get("ALIMENTACAO_SCREENSHOT_DIR"):
        Path(folder).mkdir(parents=True,exist_ok=True)
        page.screenshot(path=str(Path(folder)/("rh-admin-before.png" if admin else "rh-before.png")),full_page=True)
    page.get_by_role("button",name="Minha Refeição",exact=False).click()
    frame=page.frame_locator(".rh-meal-frame")
    expect(frame.locator(".meal")).to_have_count(2)
    expect(page.locator(".rh-personal-services")).to_have_count(0)
    expect(page.locator(".side")).to_be_visible()
    expect(page.get_by_role("button",name="‹ Voltar ao Meu RH",exact=True)).to_be_visible()
    # A slow RH request and a notification must not replace the meal screen.
    hold_list[0]=False
    for route in pending:route.fulfill(status=200,content_type="application/json",body='{"itens":[],"proxima":false}')
    notifications.update({"minhas":1,"minhas_revisao":"1"})
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    def fitted():
        page.wait_for_function("""() => {
          const f=document.querySelector('.rh-meal-frame'),d=f?.contentDocument,a=d?.querySelector('.app');
          return a && f.clientHeight>0 && Math.abs(f.clientHeight-a.getBoundingClientRect().height)<=1
            && d.documentElement.scrollHeight<=f.clientHeight+1
            && d.documentElement.scrollWidth<=f.clientWidth;
        }""")
    fitted()
    assert page.locator(".rh-meal-frame").bounding_box()["y"]<120
    assert frame.locator("h1").evaluate("e=>parseFloat(getComputedStyle(e).fontSize)")<=32
    assert frame.locator(".meal h3").first.evaluate("e=>parseFloat(getComputedStyle(e).fontSize)")<=22
    if admin:
        extra=[{**rows[-1],"id":100+i} for i in range(18)]
        rows.extend(extra)
        height=page.locator(".rh-meal-frame").bounding_box()["height"]
        frame.locator("#period").select_option("30")
        expect(frame.locator("#history-body tr")).to_have_count(len(rows))
        fitted()
        assert page.locator(".rh-meal-frame").bounding_box()["height"]>height
        del rows[-len(extra):]
        frame.locator("#period").select_option("7")
        expect(frame.locator("#history-body tr")).to_have_count(len(rows))
        fitted()
        for width in [1920,1000,390,320]:
            page.set_viewport_size({"width":width,"height":900})
            fitted()
        page.set_viewport_size({"width":1366,"height":768})
        fitted()
        page.evaluate("""() => {
          document.querySelector('#details').scrollTop=0;
          document.querySelector('main').scrollTop=0;
          window.scrollTo(0,0);
        }""")
        if folder:=os.environ.get("ALIMENTACAO_SCREENSHOT_DIR"):
            Path(folder).mkdir(parents=True,exist_ok=True)
            page.screenshot(path=str(Path(folder)/"minha-refeicao-desktop.png"),full_page=True)
    page.get_by_role("button",name="‹ Voltar ao Meu RH",exact=True).click()
    expect(page.locator(".rh-personal-services")).to_be_visible()
    expect(page.locator(".rh-meal-frame")).to_have_count(0)
    expect(page.locator('[data-rh-do="refeicao"]')).to_be_focused()
    assert not errors,errors
    page.close()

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
        mobile=browser.new_page(viewport={"width":390,"height":844},user_agent="Mozilla/5.0 Android RodrinoxAndroid/1.0")
        mobile.route(re.compile(r"/api/alimentacao/minha(?:/|$)"),mock)
        mobile.goto(f"http://127.0.0.1:{server.server_port}/alimentacao-minha.html?app=1&retorno=admin")
        expect(mobile.locator("#back-rh")).to_be_visible()
        expect(mobile.locator("#back-rh")).to_have_attribute("href",re.compile(r"/colaborador/painel/oficial/\?rh=minhas$"))
        expect(mobile.locator("#success")).to_be_visible()
        assert mobile.locator("body").evaluate("el=>el.scrollWidth")<=390
        expect(page.locator("#back-rh")).to_be_hidden()
        portal_navigation(browser,True)
        portal_navigation(browser,False)
        if folder:=os.environ.get("ALIMENTACAO_SCREENSHOT_DIR"):
            Path(folder).mkdir(parents=True,exist_ok=True)
            mobile.screenshot(path=str(Path(folder)/"minha-refeicao-app.png"),full_page=True)
        browser.close()
finally:
    server.shutdown()
