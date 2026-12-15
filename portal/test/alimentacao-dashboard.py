from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import json, functools, re
from urllib.parse import urlparse

PUBLIC = Path(__file__).resolve().parents[1] / "public"
class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:")
        super().end_headers()
server = ThreadingHTTPServer(("127.0.0.1",0), functools.partial(Handler,directory=str(PUBLIC)))
Thread(target=server.serve_forever,daemon=True).start()
data={"podeHistoricoPrivado":True,"restaurantes":[{"id":9,"nome":"Fornecedor de teste","ativo":1,"contato_id":7,"pode_pedidos":1,"pode_financeiro":0,"pode_fechar":0,"acesso_ativo":1,"expira_em":"2027-01-11T00:00:00Z"}],"refeicoes":[{"id":10,"restaurante_id":9,"nome":"Refeição de teste","descricao":"Arroz","preco":"20.00","ativo":1,"tem_foto":0}],"cardapios":[],"pedidos":[{"id":11,"usuario_id":2,"refeicao":"Pedido teste","colaborador":"Colaborador teste","status":"entregue","preco":"20.00","restaurante_id":9,"fechamento_id":None},{"id":12,"usuario_id":3,"refeicao":"Pedido fechado","colaborador":"Outro","status":"entregue","preco":"20.00","restaurante_id":9,"fechamento_id":1}],"mimos":[],"fechamentos":[{"id":1,"restaurante_id":9,"total":"20.00","status":"aguardando_pagamento","inicio":"2026-12-12","fim":"2026-12-12"}]}
calls=[]
weekly=[]
cutoff={"id":9,"nome":"Fornecedor de teste","fecharHora":"09:00","fecharHorarioAtivo":1}
def mock(route):
    req=route.request
    p=urlparse(req.url).path
    calls.append((req.method,p))
    if p.endswith("/operacao-dia/horario/9"):
        payload=req.post_data_json
        if "ativo" in payload: cutoff["fecharHorarioAtivo"]=int(payload["ativo"])
        if "hora" in payload: cutoff["fecharHora"]=payload["hora"]
        response={"restauranteId":"9","hora":cutoff["fecharHora"],"ativo":bool(cutoff["fecharHorarioAtivo"])}
    elif p.endswith("/operacao-dia"): response={"dia":"2026-12-13","agora":"08:00","ausenciaLimite":"08:30","pessoas":[],"restaurantes":[cutoff]}
    elif p.endswith("/indicadores"): response={"status":[],"custos":[]}
    elif p.endswith("/catalogo/9"): response={"dia":"2026-12-13","refeicoes":data["refeicoes"],"semana":weekly,"indisponiveis":[]}
    elif p.endswith("/catalogo/9/semana"):
        assert req.post_data_json=={"semana":0,"opcoes":[{"refeicaoId":"10","hora":"10:00"}]}
        weekly[:]=[{"refeicao_id":10,"semana":0,"hora":"10:00"}]
        response={"ok":True}
    elif p.endswith("/conta/9"): response={"conta":None} if req.method=="GET" else {"ok":True}
    elif p.endswith("/credencial/9"): response={"token":"a"*64}
    elif p.endswith("/visibilidade"): response={"ok":True}; data["restaurantes"][0]["pode_financeiro"]=1
    elif p.endswith("/fornecedores"): response={"registros":[{"id":7,"nome":"Fornecedor de teste","documento":"123","versao":1}],"mais":False}
    elif p.endswith("/fechamentos/1/estornar"):
        assert req.post_data_json == {"motivo":"Corrigir pedido","notaRegularizada":True}
        data["pedidos"][0]["fechamento_id"]=None
        data["fechamentos"][0].update(status="estornado",status_anterior="aguardando_pagamento",motivo_estorno="Corrigir pedido")
        response={"ok":True}
    elif p.endswith("/fechamentos/1/excluir"):
        assert req.post_data_json["motivo"] == "Retirar do painel"
        data["fechamentos"]=[]
        response={"ok":True}
    elif p.endswith("/historico"):
        response={"registros":[{"tipo":"fechamento","id":1,"item":"Fechamento estornado","descricao":"Fornecedor de teste","valor":"20.00","data":"2026-12-12","motivo":"Retirar do painel","excluido_em":"2026-12-12","responsavel":"Admin"}],"mais":False}
    elif p.endswith("/pedidos/11/excluir"):
        assert req.post_data_json["motivo"] == "Pedido incorreto"
        data["pedidos"]=[o for o in data["pedidos"] if o["id"]!=11]; response={"ok":True}
    elif p.endswith("/pedidos"): response={"pedidos":data["pedidos"],"mais":False}
    elif p.endswith("/gestao/refeicoes") and req.method=="POST":
        data["refeicoes"].append({"id":20,"restaurante_id":9,"nome":"Novo prato","descricao":"Teste","preco":"25.00","ativo":1,"tem_foto":0}); response={"id":20}
    elif p.endswith("/refeicoes/10/editar"): response={"ok":True}; data["refeicoes"][0]["nome"]="Refeição alterada"
    elif p.endswith("/gestao"): response=data
    else: route.fulfill(status=404,body="{}"); return
    route.fulfill(status=200,content_type="application/json",body=json.dumps(response))
try:
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True)
        page=browser.new_page(viewport={"width":1500,"height":950})
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.route(re.compile(r"/api/alimentacao(?:-fornecedor)?(?:/|$)"),mock)
        page.goto(f"http://127.0.0.1:{server.server_port}/alimentacao-gestao.html")
        page.locator(".kpi").first.wait_for()
        assert page.locator(".kpi").count()==6
        assert page.locator(".panel").count()==9
        expect(page.locator("#weeklyAdmin .rp-week-mini-day")).to_have_count(7)
        assert page.locator("#weeklyAdmin").evaluate("(e) => getComputedStyle(e).overflowY !== 'auto' && e.scrollHeight <= e.clientHeight + 2")
        assert page.locator("#weeklyAdmin .rp-week-mini-grid").evaluate("(e) => e.scrollHeight <= e.clientHeight + 2")
        for cell in page.locator("#weeklyAdmin .rp-week-mini-day").all():
            assert cell.is_visible()

        assert page.locator("#weeklyAdmin .rp-week-mini-day button").count()==0
        page.get_by_role("button",name="Abrir edição do cardápio semanal").click()
        expect(page.locator("dialog.rp-expanded-editor[open] .rp-week-editor-day")).to_have_count(7)
        page.locator("dialog.rp-expanded-editor[open] .rp-week-editor-day").first.get_by_role("button",name="Editar dia").click()
        editor=page.locator("dialog.rp-expanded-editor[open]")
        expect(editor).to_be_visible()
        assert editor.bounding_box()["width"]>=900
        editor.get_by_role("searchbox",name="Pesquisar prato").fill("Refeição")
        editor.locator("input[type=checkbox]").first.check()
        editor.locator("input[type=time]").first.fill("10:00")
        page.get_by_role("button",name="Salvar Segunda").click()
        expect(page.locator("#weeklyAdmin .rp-catalog-status")).to_contain_text("Alterações salvas")
        expect(editor).to_have_count(0)
        expect(page.locator("#weeklyAdmin .rp-week-mini-day").first).to_contain_text("Até 10:00")
        page.get_by_role("button",name="Presença, faltas e extras",exact=True).click()
        switch=page.get_by_role("switch",name="Restrição de horário de Fornecedor de teste")
        expect(switch).to_have_attribute("aria-checked","true")
        switch.click()
        expect(switch).to_have_attribute("aria-checked","false")
        page.locator(".daily-close-row input").fill("10:30")
        page.get_by_role("button",name="Salvar horário").click()
        expect(page.locator(".daily-close-row small")).to_contain_text("Fechamento livre")
        expect(switch).to_be_enabled()
        assert cutoff["fecharHora"]=="10:30" and cutoff["fecharHorarioAtivo"]==0
        switch.click()
        expect(switch).to_have_attribute("aria-checked","true")
        expect(page.locator(".daily-close-row small")).to_contain_text("10:30")
        page.locator("#modalBack header button").click()
        page.get_by_role("button",name="+ Cadastrar refeição",exact=True).click()
        expect(page.locator("#mealName")).to_be_visible()
        assert page.locator("#modalBack .modal").bounding_box()["width"]>=900
        page.locator("#mealName").fill("Não salvar")
        page.get_by_role("button",name="Cancelar",exact=True).click()
        expect(page.locator("#modalBack")).to_be_hidden()
        page.set_viewport_size({"width":390,"height":844})
        page.get_by_role("button",name="Abrir edição do cardápio semanal").click()
        page.locator("dialog.rp-expanded-editor[open] .rp-week-editor-day").first.get_by_role("button",name="Editar dia").click()
        expect(editor).to_be_visible()
        assert editor.bounding_box()["width"]<=390
        editor.get_by_role("button",name="Cancelar").click()
        page.set_viewport_size({"width":1500,"height":950})
        page.get_by_role("button",name="+ Cadastrar refeição",exact=True).click()
        page.locator("#mealRest").select_option("9")
        page.locator("#mealName").fill("Novo prato")
        page.locator("#mealPrice").fill("25.00")
        page.get_by_role("button",name="Salvar refeição").click()
        expect(page.locator("#mealRows")).to_contain_text("Novo prato")
        expect(page.locator("#hero")).to_have_js_property("complete", True)
        assert page.locator("#hero").evaluate("el => el.naturalWidth") > 0
        assert page.locator(".kpi strong").first.inner_text()=="2"
        expect(page.get_by_role("button",name="Exclusão bloqueada: pedido vinculado a fechamento financeiro")).to_be_disabled()
        page.get_by_role("button",name="Excluir pedido #11").click()
        page.locator("#excludeReason").fill("Pedido incorreto")
        page.get_by_role("button",name="Confirmar exclusão").click()
        expect(page.locator("#toast")).to_contain_text("Pedido excluído com sucesso")
        expect(page.locator(".kpi strong").first).to_have_text("1")
        page.get_by_role("button",name="Estornar fechamento").click()
        page.locator("#reverseReason").fill("Corrigir pedido")
        page.locator("#nfRegularizada").check()
        page.get_by_role("button",name="Confirmar estorno").click()
        expect(page.locator("#toast")).to_contain_text("Fechamento estornado")
        expect(page.get_by_role("button",name="Excluir pedido #12")).to_be_enabled()
        expect(page.locator("#closingRows")).to_contain_text("Estornado")
        page.get_by_role("button",name="Excluir do painel").click()
        page.locator("#archiveReason").fill("Retirar do painel")
        page.get_by_role("button",name="Confirmar exclusão").click()
        expect(page.locator("#privateHistoryRows")).to_contain_text("Retirar do painel")
        expect(page.locator("#closingRows")).not_to_contain_text("Fechamento #1")
        page.get_by_role("button",name="Fechar",exact=True).click()
        page.get_by_role("button",name="Histórico",exact=True).click()
        expect(page.locator("#privateHistoryRows")).to_contain_text("Retirar do painel")
        page.get_by_role("button",name="Fechar",exact=True).click()
        page.get_by_role("button",name="Visualizar link e credencial").click()
        page.locator("#accessCredential").wait_for()
        assert page.locator("#accessCredential").input_value()=="a"*64
        page.get_by_role("button",name="Fechar",exact=True).click()
        page.get_by_label("Ver financeiro, notas e comprovantes").check()
        page.get_by_role("button",name="Salvar permissões").click()
        expect(page.locator("#toast")).to_contain_text("Permissões salvas")
        assert any(method=="POST" and p.endswith("/visibilidade") for method,p in calls)
        page.locator("#mealRows .meal").filter(has_text="Refeição de teste").get_by_role("button",name="Editar refeição").click()
        assert page.locator("#modalBack .modal").bounding_box()["width"]>=900
        page.locator("#editMealName").fill("Refeição alterada")
        page.get_by_role("button",name="Salvar refeição").click()
        page.locator("#mealRows").get_by_text("Refeição alterada").wait_for()
        expect(page.locator("#modalBack")).to_be_hidden()
        page.get_by_role("button",name="Cadastro de Fornecedores",exact=True).click()
        page.locator("#supList").get_by_text("Fornecedor de teste").wait_for()
        # Com 30 colaboradores, todos os pedidos cabem na área do dashboard
        # sem rolagem interna; a janela ampla permite consultar e pesquisar.
        page.get_by_role("button",name="Fechar",exact=True).click()
        data["pedidos"]=[{
            "id":100+i,"usuario_id":100+i,"refeicao":"Buchada",
            "colaborador":f"Colaborador {i:02d}","status":"registrado",
            "preco":"20.00","restaurante_id":9,"fechamento_id":None
        } for i in range(1,31)]
        page.get_by_role("button",name="Atualizar painel").click()
        expect(page.locator("#orderRows tr")).to_have_count(30)
        assert page.locator("#orders .content").evaluate(
            "(el) => getComputedStyle(el).overflowY !== 'auto' && el.scrollHeight <= el.clientHeight + 2"
        )
        page.get_by_role("button",name="Abrir lista completa de pedidos do dia").click()
        expect(page.locator("#orderList tbody tr")).to_have_count(30)
        expect(page.locator("#ordersModalCount")).to_contain_text("30 pedidos")
        page.locator("#orderSearch").fill("Colaborador 29")
        expect(page.locator("#orderList tbody tr")).to_have_count(1)
        expect(page.locator("#orderList")).to_contain_text("Colaborador 29")
        page.get_by_role("button",name="Fechar",exact=True).click()
        assert not errors, errors
        assert any(p.endswith("/refeicoes/10/editar") for _,p in calls)
        browser.close()
finally:
    server.shutdown()
