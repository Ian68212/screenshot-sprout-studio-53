from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import json, functools, re
from urllib.parse import urlparse
PUBLIC=Path(__file__).resolve().parents[1]/"public"
class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:")
        super().end_headers()
server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Handler,directory=str(PUBLIC)))
Thread(target=server.serve_forever,daemon=True).start()
token="a"*64
data={"restaurante":"Restaurante de teste","dia":"2026-12-12","podePedidos":True,"podeFinanceiro":True,"podeFechar":True,"fechamentoLiberado":False,"fechamentoHorario":"09:00","avisoFechamento":"Você pode fechar os pedidos a partir das 9h da manhã. Os colaboradores ainda estão escolhendo suas marmitas.","pedidos":[{"id":1,"colaborador":"Pessoa Intermediária A","refeicao":"Buchada","refeicao_id":10,"tem_foto":0,"status":"entregue","preco":"20.00"},{"id":2,"colaborador":"Pessoa B","refeicao":"Buchada 2","refeicao_id":11,"tem_foto":0,"status":"registrado","preco":"20.00"}],"eventos":[{"id":2,"pedido_id":1,"status":"entregue","criado_em":"2026-12-12T13:18:00Z"},{"id":1,"pedido_id":2,"status":"registrado","criado_em":"2026-12-12T12:50:00Z"}],"fechamentos":[{"id":7,"inicio":"2026-12-11","fim":"2026-12-11","total":"40.00","status":"pago","tem_nf":1,"tem_comprovante":1}]}
calls=[]
def mock(route):
    req=route.request
    path=urlparse(req.url).path
    assert req.headers.get("authorization")=="Bearer "+token
    calls.append((req.method,path))
    if path.endswith("/catalogo"):
        result={"dia":"2026-12-12","refeicoes":[{"id":10,"nome":"Buchada","preco":"20.00","tem_foto":0}],"semana":[],"indisponiveis":[]}
    elif path.endswith("/resumo"):
        result={"quantidade":2,"financeiro":{"aberto":20,"pago":40,"periodo":{"pagos":2,"abertos":1,"valorPago":40,"valorAberto":20},"hoje":{"abertos":1,"valorAberto":20},"fechamentoTotais":{"pagos":1,"abertos":int(len(data["fechamentos"])>1)},"pagamentos":{"7":{"valor":40,"aberto":0,"data":"11/12/2026","quantidade":2,"quitado":True}},"pedidos":[{"dia":"2026-12-12","colaborador":"Pessoa Intermediária A","refeicao":"Buchada","preco":"20.00","situacao":"aberto"}],"mais":False}}
    elif path.endswith("/pedidos/fechar-dia"):
        assert req.post_data_json["ids"] == [2]
        data["pedidos"][1]["status"]="transporte"
        result={"quantidade":1}
    elif path.endswith("/pedidos/2/status"):
        data["pedidos"][1]["status"]=req.post_data_json["status"]
        result={"ok":True}
    elif path.endswith("/fechamentos/previa"): result={"quantidade":1,"total":"20.00"}
    elif path.endswith("/fechamentos") and req.method=="POST":
        data["fechamentos"].insert(0,{"id":8,"inicio":"2026-12-12","fim":"2026-12-12","total":"20.00","status":"aguardando_nf"})
        result={"id":8}
    elif path.endswith("/fechamentos/8/detalhes"):
        result={"fechamento":next(c for c in data["fechamentos"] if c["id"]==8),"quantidade":1,"valorPedidos":"20.00","pedidos":[{"id":1,"dia":"2026-12-12","colaborador":"Pessoa Intermediária A","refeicao":"Buchada","preco":"20.00"}],"mais":False}
    elif path.endswith("/fechamentos/8/nf") and req.method=="POST":
        c=next(c for c in data["fechamentos"] if c["id"]==8);c.update(status="aguardando_nf",tem_nf=1)
        result={"status":"aguardando_nf"}
    elif path.endswith("/fechamentos/8/boleto") and req.method=="POST":
        c=next(c for c in data["fechamentos"] if c["id"]==8);c.update(status="aguardando_pagamento",tem_boleto=1)
        result={"status":"aguardando_pagamento"}
    elif path.endswith("/fechamentos/7/pagamento"):
        route.fulfill(status=200,content_type="application/pdf",body="%PDF-1.4\n%%EOF");return
    elif path.endswith("/api/alimentacao-fornecedor"):
        result=dict(data)
        if not data["podePedidos"]:result.update(pedidos=[],eventos=[])
        if not data["podeFinanceiro"]:result.update(fechamentos=[],podeFechar=False)
    else:route.fulfill(status=404,body="{}");return
    route.fulfill(status=200,content_type="application/json",body=json.dumps(result))
try:
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True)
        page=browser.new_page(viewport={"width":1500,"height":950})
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.route(re.compile(r"/api/alimentacao-fornecedor(?:/|$)"),mock)
        base=f"http://127.0.0.1:{server.server_port}/alimentacao-restaurante.html"
        page.goto(base+"#acesso="+token)
        expect(page.locator("#dashboard")).to_be_visible()
        expect(page.locator("#restaurantName")).to_have_text("RESTAURANTE DE TESTE")
        expect(page.locator(".metric")).to_have_count(4)
        expect(page.locator("#pct")).to_have_text("50%")
        expect(page.locator("#mealList .meal")).to_have_count(2)
        expect(page.locator("#activities .activity")).to_have_count(2)
        assert page.locator(".hero-photo").evaluate("el => el.naturalWidth")>0
        page.get_by_role("button",name="Marcar como visualizado").click()
        expect(page.get_by_role("button",name="Iniciar produção")).to_be_visible()
        page.reload()
        expect(page.locator("#dashboard")).to_be_visible()
        expect(page.get_by_role("button",name="Iniciar produção")).to_be_visible()
        page.get_by_role("button",name="Ver pedidos do dia").click()
        page.locator("#search").fill("Pessoa B")
        expect(page.locator("#orderRows tr")).to_have_count(1)
        page.get_by_role("button",name="Limpar").click()
        expect(page.locator("#summaryPeriodValue")).to_have_text("2")
        expect(page.locator("#summaryPaidValue")).to_contain_text("40,00")
        expect(page.locator("#summaryTodayOpenValue")).to_contain_text("20,00")
        expect(page.locator("#summaryDeliveredValue")).to_have_text("1")
        expect(page.locator("#dailyList")).to_contain_text("Pessoa A")
        expect(page.locator("#dailyList")).not_to_contain_text("Intermediária")
        expect(page.locator("#periodOrderRows")).to_contain_text("Em aberto")
        page.locator("#summaryStart").fill("2026-12-10")
        page.locator("#summaryForm button").click()
        expect(page.locator("#summaryPaidCountValue")).to_have_text("2")
        expect(page.locator("#closeScheduleNote")).to_contain_text("a partir das 9h")
        page.get_by_role("button",name="Fechar pedidos",exact=True).click()
        expect(page.locator("#modalContent")).to_contain_text("Os colaboradores ainda estão escolhendo")
        assert not any(path.endswith("/pedidos/fechar-dia") for _,path in calls)
        page.locator("#modal [data-close]").click()
        data["fechamentoHorario"]="10:30"
        page.get_by_role("button",name="Atualizar",exact=True).click()
        expect(page.locator("#closeScheduleNote")).to_contain_text("10h30")
        data["fechamentoLiberado"]=True
        page.get_by_role("button",name="Atualizar",exact=True).click()
        expect(page.locator("#closeScheduleNote")).to_contain_text("Horário de fechamento liberado")
        data["fechamentoHorarioAtivo"]=False
        page.get_by_role("button",name="Atualizar",exact=True).click()
        expect(page.locator("#closeScheduleNote")).to_contain_text("Fechamento livre")
        page.get_by_role("button",name="Fechar pedidos",exact=True).click()
        page.locator("#confirmDaily").click()
        expect(page.locator("#orderRows")).to_contain_text("Aguardando entrega")
        expect(page.locator("#closeDaily")).to_be_disabled()
        page.get_by_role("button",name="Gerar fechamento",exact=True).click()
        expect(page.locator("#confirmClosing")).to_be_visible()
        page.locator("#confirmClosing").click()
        expect(page.locator("#closingList")).to_contain_text("Fechamento #8")
        expect(page.locator("#closingList")).to_contain_text("Aguardando nota fiscal e boleto")
        c=next(c for c in data["fechamentos"] if c["id"]==8)
        c.update(status="aguardando_nf",tem_nf=0,quantidade=1)
        page.get_by_role("button",name="Atualizar",exact=True).click()
        expect(page.locator("#closingList")).to_contain_text("Para a Rodrinox efetuar o pagamento, envie a nota fiscal e o boleto bancário.")
        expect(page.locator("#closingList .nf-waiting-status")).to_have_count(2)
        expect(page.locator("#closingList").get_by_role("button",name="Baixar nota fiscal")).to_have_count(0)
        page.get_by_role("button",name="Ver marmitas do fechamento 8").click()
        expect(page.locator(".closing-detail-table")).to_contain_text("Pessoa A")
        expect(page.locator(".closing-detail-table")).to_contain_text("Buchada")
        expect(page.locator(".closing-detail-table tbody tr")).to_have_count(1)
        expect(page.locator(".closing-detail-view")).to_contain_text("20,00")
        with page.expect_file_chooser() as chooser:
            page.locator("#modal").get_by_role("button",name="Anexar nota fiscal").click()
        chooser.value.set_files({"name":"nota.pdf","mimeType":"application/pdf","buffer":b"%PDF-1.4\n%%EOF"})
        expect(page.locator("#closingList")).to_contain_text("Aguardando boleto")
        expect(page.locator("#closingList")).not_to_contain_text("Aguardando nota fiscal do restaurante")
        expect(page.locator("#closingList .nf-sent-status")).to_have_text("Nota fiscal já enviada para Rodrinox")
        expect(page.locator("#closingList").get_by_role("button",name="Baixar nota fiscal")).to_be_visible()
        expect(page.locator("#closingList").get_by_role("button",name="Anexar nota fiscal")).to_have_count(0)
        page.get_by_role("button",name="Ver marmitas do fechamento 8").click()
        expect(page.locator("#modal .nf-sent-status")).to_have_text("Nota fiscal já enviada para Rodrinox")
        expect(page.locator("#modal").get_by_role("button",name="Baixar nota fiscal")).to_be_visible()
        with page.expect_file_chooser() as chooser:
            page.locator("#modal").get_by_role("button",name="Anexar boleto").click()
        chooser.value.set_files({"name":"boleto.pdf","mimeType":"application/pdf","buffer":b"%PDF-1.4\n%%EOF"})
        expect(page.locator("#closingList")).to_contain_text("Nota fiscal e boleto recebidos.")
        expect(page.locator("#closingList")).to_contain_text("Aguardando pagamento")
        expect(page.locator("#closingList").get_by_role("button",name="Baixar boleto")).to_be_visible()
        page.locator("#tabPaid").click()
        expect(page.locator("#closingList")).to_contain_text("Fechamento #7")
        expect(page.locator("#closingList")).to_contain_text("11/12/2026")
        expect(page.locator("#closingList")).not_to_contain_text("Fechamento #8")
        with page.expect_download() as event:
            page.get_by_role("button",name="Baixar comprovante").click()
        assert event.value.suggested_filename=="pagamento-7.pdf"
        data.update(podePedidos=False,podeFinanceiro=False,podeFechar=False)
        page.get_by_role("button",name="Atualizar",exact=True).click()
        expect(page.locator("#metrics")).to_be_hidden()
        expect(page.locator(".finance")).to_be_hidden()
        expect(page.locator("#orderRows")).to_be_empty()
        expect(page.locator("#periodPanel")).to_be_hidden()
        page.get_by_role("button",name="Sair",exact=True).click()
        page.locator("[data-confirm-logout]").click()
        page.get_by_text("Usar link ou credencial antiga",exact=True).click()
        expect(page.locator("#loginForm")).to_be_visible()
        page.locator("#credential").fill(token)
        page.get_by_role("button",name="Acessar portal").click()
        expect(page.locator("#dashboard")).to_be_visible()
        data.update(podeCardapio=True)
        page.get_by_role("button",name="Atualizar",exact=True).click()
        catalog=page.locator("#restaurantCatalog")
        expect(catalog.locator(".rp-week-tabs button")).to_have_count(7)
        catalog.get_by_role("button",name="Segunda",exact=True).click()
        editor=page.locator("dialog.rp-expanded-editor[open]")
        expect(editor).to_be_visible()
        assert editor.bounding_box()["width"]>=900
        editor.get_by_role("button",name="Cancelar").click()
        catalog.get_by_role("button",name="+ Cadastrar refeição",exact=True).click()
        expect(editor.get_by_label("Nome do prato")).to_be_visible()
        assert editor.bounding_box()["width"]>=900
        editor.get_by_role("button",name="Cancelar").click()
        assert not errors,errors
        browser.close()
finally:
    server.shutdown()
