"""Exercita a interface em telas de celular e desktop, com respostas fiscais e de OS isoladas."""
import json
import re
from base64 import b64decode
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from os import getenv
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright, expect

base = Path(__file__).resolve().parents[1] / "public"
pixel = b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a41AAAAAASUVORK5CYII=")
server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(base)))
Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}/oficina/index.html"
def assinar_retirada(dialog):
    expect(dialog.locator(".page > :first-child > :first-child")).to_have_class("hero")
    expect(dialog.locator(".topline:visible, .hero-art:visible")).to_have_count(0)
    if dialog.page.viewport_size["width"] >= 1000:
        expect(dialog.locator(".machine")).to_have_count(2)
        expect(dialog.locator(".topline, .mini-brand")).to_have_count(0)
        expect(dialog.locator(".machine-thumb svg")).to_have_count(2)
        expect(dialog.locator(".layout")).to_have_css("display", "grid")
        dims = dialog.evaluate("""d => ({width:d.clientWidth, height:d.clientHeight, content:d.scrollHeight, viewport:innerHeight,
            areas:Object.fromEntries(['.hero','.ident','#machines','.term','.sighead','.actions','.side','.canvasbox','.body'].map(sel=>[sel,d.querySelector('#conteudo > div').shadowRoot.querySelector(sel).offsetHeight]))})""")
        assert dims["content"] <= dims["height"] + 1, dims
    dialog.get_by_label("Nome do motorista ou responsável pela retirada").fill("Motorista de teste")
    dialog.get_by_label("CPF de quem retira").fill("12345678909")
    dialog.get_by_role("button",name="Visualizar Termo").click()
    expect(dialog.get_by_role("link", name="Baixar prévia")).to_have_attribute("href", re.compile("^blob:"))
    dialog.get_by_role("button",name="Fechar termo").click()
    canvas = dialog.get_by_label("Assinatura de quem retira")
    canvas.scroll_into_view_if_needed()
    box = canvas.bounding_box()
    mouse = dialog.page.mouse
    mouse.move(box["x"]+10,box["y"]+20)
    mouse.down()
    mouse.move(box["x"]+60,box["y"]+40,steps=8)
    mouse.up()
    dialog.get_by_role("button",name="Confirmar retirada",exact=True).click()

def conferir_enquadramento(page, largura, altura):
    page.set_viewport_size({"width": largura, "height": altura})
    local = f"http://127.0.0.1:{server.server_port}"
    for pasta in ["homologacao", "painel/homologacao"]:
        # Carrega o HTML e os estilos reais do portal. O login e os serviços
        # externos ficam fora deste teste de dimensões.
        html = (base / pasta / "index.html").read_text()
        html = re.sub(r"<script\b[^>]*>.*?</script>", "", html, flags=re.S | re.I)
        alvo = f"{local}/{pasta}/index.html"
        page.route(alvo, lambda route: route.fulfill(body=html, content_type="text/html"))
        def recursos(route):
            arq = urlsplit(route.request.url).path.removeprefix("/colaborador/")
            if arq.startswith("api/"):
                route.fallback()
            else:
                route.continue_(url=local + "/" + arq)
        page.route("**/colaborador/**", recursos)
        page.goto(alvo)
        page.evaluate("""() => {
            document.body.style.visibility='visible';
            for(const id of ['home','hero']) document.getElementById(id).hidden=true;
            document.getElementById('details').hidden=false;
            const area=document.getElementById('items'), frame=document.createElement('iframe');
            frame.title='Ordem de Serviço';
            frame.src='/colaborador/oficina/ordens.html';
            frame.style.cssText='width:100%;height:84vh;border:0;grid-column:1/-1';
            area.replaceChildren(frame);
            document.getElementById('sectionTitle').textContent='Ordem de Serviço';
        }""")
        modulo=page.frame_locator("#items > iframe")
        if largura<=850:
            modulo.get_by_role("button",name="Nova Ordem de Serviço",exact=True).click()
            modulo.get_by_role("button",name="Consultar ordens de serviço",exact=True).click()
        expect(modulo.get_by_role("button",name="Abrir recebimento",exact=True)).to_be_visible()
        expect(page.locator("#details > .back")).to_be_hidden()
        expect(page.locator("#sectionTitle")).to_be_hidden()
        botoes=modulo.get_by_role("group",name="Ações da ordem").get_by_role("button")
        expect(botoes).to_have_count(7)
        assert botoes.evaluate_all("""botoes=>botoes.every((b,i)=>{if(!i)return true;const a=botoes[i-1].getBoundingClientRect(),r=b.getBoundingClientRect();return r.left-a.right>=3 || r.top-a.bottom>=3})""")
        def limites():
            return page.evaluate("""() => {
              const f=document.querySelector('#items > iframe'), r=f.getBoundingClientRect(),
                d=f.contentDocument, a=d.querySelector('#detail .v8-footer > .actions'),
                btn=d.querySelector('#body .galeria-compacta .acoes button'),
                top=document.querySelector('.work > .top').getBoundingClientRect();
              return {top:r.top,header:top.bottom,base:r.bottom,altura:innerHeight,
                largura:innerWidth,excesso:document.scrollingElement.scrollHeight-innerHeight,
                extraX:d.documentElement.scrollWidth-f.clientWidth,
                rodape:a?.getBoundingClientRect().bottom,foto:btn?.getBoundingClientRect().bottom,
                interna:f.clientHeight, rolagem:d.scrollingElement.scrollHeight-f.clientHeight};
            }""")
        m=limites()
        if getenv("RODRINOX_CAPTURA"):
            page.screenshot(path=getenv("RODRINOX_CAPTURA")+pasta.replace("/","-")+str(largura)+".png")
        assert abs(m["top"]-m["header"])<2 and abs(m["base"]-m["altura"])<2,m
        assert m["excesso"]<=1 and m["extraX"]<=1,m
        if largura>850:
            expect(modulo.locator(".ticket")).to_have_count(8)
            expect(modulo.get_by_role("button",name="Próxima ›")).to_be_in_viewport()
            assert m["rodape"] <= m["interna"]+1 and m["rolagem"] <= 1,m
            modulo.get_by_role("button",name="Próxima ›").click()
            expect(modulo.locator(".ticket")).to_have_count(1)
            expect(modulo.locator("#pager")).to_contain_text("2 / 2")
            modulo.get_by_role("button",name="‹ Anterior").click()
            expect(modulo.locator(".ticket")).to_have_count(8)
        else:
            seletor=modulo.get_by_role("button",name="Ver lista")
            seletor.click()
            expect(modulo.locator(".ticket").first).to_be_visible()
            modulo.locator(".ticket").first.click()
            expect(seletor).to_be_visible()
        modulo.get_by_role("button",name="Abrir recebimento",exact=True).click()
        expect(modulo.get_by_label("Sigla do restaurante de origem")).to_be_hidden()
        modulo.get_by_label("Tipo de atendimento").select_option("rede")
        expect(modulo.get_by_label("Sigla do restaurante de origem")).to_be_visible()
        modulo.get_by_role("button",name="Salvar alterações",exact=True).scroll_into_view_if_needed()
        assert page.evaluate("document.scrollingElement.scrollTop===0")
        page.evaluate("""()=>document.querySelector('#items > iframe').src='/colaborador/oficina/clientes.html'""")
        expect(modulo.get_by_role("heading",name="Cadastro de clientes")).to_be_visible()
        expect(page.locator("#details > .back")).to_be_hidden()
        expect(page.locator("#sectionTitle")).to_be_hidden()
        assert modulo.locator("body").evaluate("(b)=>b.scrollWidth<=innerWidth+1")
        page.evaluate("""() => {
          document.querySelector('#items > iframe').remove();
          document.getElementById('sectionTitle').textContent='Estoque';
        }""")
        expect(page.locator("#sectionTitle")).to_be_visible()
        expect(page.locator("#details > .back")).to_be_visible()
        page.unroute("**/colaborador/**", recursos)
        page.unroute(alvo)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=getenv("CHROMIUM_EXECUTABLE"))
    for largura in [390, 1366]:
        ctx = browser.new_context(viewport={"width": largura, "height": 850}, has_touch=largura==390)
        page = ctx.new_page()
        os = dict(id=22, maquina=3, plaqueta="RX-0000003", dados={"tipo":"Máquina de sorvete","modelo":"A3"}, fase="Rascunho", versao=1,
                  fotos=[], itens=[], orcamentos=[], materiais=[], ferramentas=[], documentos=[],
                  receber=[], pagar=[], historico=[], visitas=[])
        tentativas = []
        os["recebidoEm"] = "2026-12-11T02:59:59Z"
        excluidas=[]
        pode_excluir=True
        erros=[]
        page.on("pageerror",lambda erro: erros.append(str(erro)))
        cadastro=[]
        def responder(route):
            endpoint = urlsplit(route.request.url).path.split("/api/oficina")[-1]
            if endpoint == "/acesso":
                result = {"acoes":{"cadastro-clientes":True,"criarCliente":True,"editarCliente":True,"ordem-servico":True,"receber": True,"excluir":pode_excluir,"executar":True,"configurar":True,"emissorAdministrativo":True,"emitir":True,"orcamento":True,"contas-receber":True}, "fases":["Rascunho","Recebida","Em diagnóstico","Em orçamento","Em execução","Em teste","Evidência Técnica Pós-Manutenção (ETPM)","Concluída","Entregue"]}
            elif endpoint in ["/busca-clientes","/clientes"]:
                result = {"registros":[dict(id=31,nome="Cliente de teste",fantasia="",documento="0001",codigo="C1")],"mais":False}
            elif endpoint == "/clientes/31":
                result = dict(id=31,nome="Cliente de teste",documento="0001",pessoa="Pessoa Jurídica",papel="Cliente",versao=2,ie="001234",observacoes="Observação histórica",regime="SN",arquivos=[])
            elif endpoint == "/equipamentos/tipos":
                result = [dict(id=3,nome="Máquina de sorvete")]
            elif endpoint == "/equipamentos/produtos":
                result = [dict(id=41,nome="Equipamento modelo A3",codigo="A3")] if "busca=A3" in route.request.url else []
            elif endpoint == "/equipamentos/produtos/41":
                result = dict(id=41,nome="Equipamento modelo A3",codigo="A3",depositos=[dict(nome="Oficina",saldo="2")])
            elif endpoint == "/rede/acessos":
                result = [dict(id=7,nome="Teste",caminho="/colaborador/oficina/rede.html#7." + "a"*64)]
            elif endpoint == "/painel":
                pagina = int(parse_qs(urlsplit(route.request.url).query).get("pagina", ["1"])[0])
                result = {"ordens":cadastro[(pagina-1)*8:pagina*8],"indicadores":{"abertas":len(cadastro)},"total":len(cadastro),"paginas":(len(cadastro)+7)//8}
            elif endpoint == "/unidades":
                result = [dict(id=78,sigla="XYZ",unidade="Restaurante XYZ",cliente="Adquirente XYZ",cnpj="12345678000195")]
            elif endpoint == "/ordens/22/recebimento":
                dados = route.request.post_data_json
                assert dados["sigla"] == "XYZ" and dados["serieFabricante"] == "001-A"
                assert dados["canal"] == "rede" and str(dados["unidadeId"]) == "78"
                assert dados["romaneio"] == "000742-A"
                os["dados"].update(canal="rede",serieFabricante="001-A",romaneio=dados["romaneio"])
                assert dados["tipo"] == "Cilindro de teste"
                assert dados["estado"] == "Recebido com cabo partido"
                assert dados["conferido"]
                os.update(sigla="XYZ",unidade_id=78,fase="Recebida")
                cadastro[0]["fase"]="Recebida"
                result = {"ok":True}
            elif endpoint == "/ordens/22/pedido-destino":
                params = parse_qs(urlsplit(route.request.url).query)
                assert params["unidadeId"] == ["78"]
                if "numero" in params:
                    assert params["numero"] == ["00648"]
                    result = {"pedido":dict(id=91,numero="00648",restaurante="Restaurante XYZ",status="novo")}
                else:
                    result = {"pedidos":[dict(id=92,numero="00649",restaurante="Restaurante XYZ",status="novo")]}
            elif endpoint == "/entregas/pendentes":
                result = [dict(id=22,versao=1,tipo="Cilindro",plaqueta="RX-0000022",cliente="Teste",serie="001-A"), dict(id=23,versao=1,tipo="Máquina de sorvete",plaqueta="RX-0000023",cliente="Teste",serie="002")]
            elif endpoint == "/entregas/previa":
                assert b'Motorista de teste' in route.request.post_data_buffer
                route.fulfill(body=b"%PDF-1.4", content_type="application/pdf")
                return
            elif endpoint == "/entregas":
                dados = route.request.post_data_buffer
                assert b'Motorista de teste' in dados and b'name="assinatura"' in dados and b'name="cpf"' in dados
                assert b'"id":22' in dados
                assert b'name="motivo"' not in dados
                os["fase"] = cadastro[0]["fase"] = "Entregue"
                result = {"ok":True}
            elif endpoint == "/ordens/22/reabrir-etapa":
                d = route.request.post_data_json
                assert os["fase"] == "Entregue" and d["fase"] == "Concluída"
                assert d["motivo"] == "Corrigir pedido"
                os.update(fase=d["fase"])
                cadastro[0]["fase"] = d["fase"]
                result = {"para":d["fase"]}
            elif endpoint == "/ordens/22/etapa":
                d = route.request.post_data_json
                if d["fase"] == "Concluída":
                    assert d["resultado"] == "Aprovado" and d["condicao"] == "Reprovado"
                    assert "precoFinal" not in d
                else:
                    assert d["fase"] == "Entregue"
                    if d["finalizacao"] == "com-nota":
                        assert os["documentos"][0]["estado"] == "Autorizado"
                    else:
                        assert d["finalizacao"] == "sem-nota" and d["motivo"] == "Teste de reabertura"
                os.update(fase=d["fase"])
                cadastro[0]["fase"] = d["fase"]
                result = {"para": d["fase"]}
            elif endpoint == "/ordens/22/anexar-nota":
                dados = route.request.post_data_buffer
                assert b'NFS-e' in dados and b'VERIFICA70' in dados and b'%PDF-' in dados
                os["documentos"].append(dict(id=57,estado="Autorizado",tipo="NFS-e",dados=dict(numero="70",conferencia="manual"),chave_oficial="NFSE:TESTE",protocolo="VERIFICA70",arquivo="nota-os-57.pdf"))
                result = {"id":57,"estado":"Autorizado","conferencia":"manual"}
            elif endpoint == "/ordens/22/conciliar":
                assert route.request.post_data_json["chaveFiscal"] == nf["chave"]
                os["documentos"][0].update(estado="Autorizado",protocolo=nf["protocolo"])
                result = {"estado":"Autorizado"}
            elif endpoint == "/ordens/22/destino":
                d = route.request.post_data_json
                assert d["unidadeId"] == 78 and not d["cadastrar"] and d["baixar"]
                if d["pedidoId"] == 92:
                    assert d["cancelarAnterior"]
                else:
                    assert d["pedidoId"] == 91
                os["dados"]["destino"] = dict(unidadeId=78,sigla="XYZ",unidade="Restaurante XYZ",cliente="Adquirente XYZ",documento="12345678000195",pedido=dict(id=d["pedidoId"],numero=d["numero"],baixado=True))
                result = {"destino":os["dados"]["destino"]}
            elif endpoint == "/recebimentos":
                result = {"resumo":dict(hoje=0,andamento=0,coleta=0,entregues=0,todos=0),"ordens":[],"proxima":False}
            elif endpoint == "/lixeira":
                result = {"ordens": excluidas, "proxima": False}
            elif endpoint == "/ordens/excluir-lote":
                assert route.request.post_data_json["ordens"] == [{"id":21,"versao":2},{"id":20,"versao":2}]
                cadastro[:] = [r for r in cadastro if r["id"] not in (21,20)]
                result = {"ordens":[{"id":i,"excluida":True} for i in (21,20)]}
            elif endpoint == "/ordens/22/excluir":
                assert json.loads(route.request.post_data)["versao"] == 1
                excluidas.append(dict(cadastro.pop(),versao=2,excluida_em="2026-12-09"))
                result = {"id":22,"excluida":True}
            elif endpoint == "/ordens/22/restaurar":
                assert json.loads(route.request.post_data)["versao"] == 2
                cadastro.append(excluidas.pop())
                result = {"id":22,"excluida":False}
            elif endpoint == "/ordens":
                cadastro[:] = [dict(id=22, fase="Rascunho",cliente="Oficina",**os["dados"])]
                result = [] if route.request.method == "GET" else {"id":22}
            elif re.fullmatch(r"/ordens/\d+",endpoint):
                result = dict(os,id=int(endpoint.rsplit("/",1)[1]))
            elif endpoint == "/ordens/22/fotos":
                tentativas.append(re.search(br'name="categoria"\r\n\r\n([^\r]+)', route.request.post_data_buffer).group(1).decode())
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
        if largura<=850:
            expect(page.get_by_role("heading",name="Ordem de Serviço",exact=True)).to_be_visible()
            expect(page.locator("#tools")).to_be_hidden()
            page.get_by_role("button",name="Nova Ordem de Serviço",exact=True).click()
            page.get_by_role("button",name="Recebimento rápido",exact=True).click()
            campos=page.locator(".recepcao-principal")
            campos.get_by_label("Tipo de atendimento").select_option("rede")
            sigla=campos.get_by_label("Sigla do restaurante de origem")
            sigla.fill("xyz")
            expect(sigla).to_have_value("XYZ")
            campos.get_by_label("Número do romaneio",exact=True).fill("000742-A")
            campos.get_by_label("Número de série do fabricante").fill("001-A")
            campos.get_by_label("Tipo de equipamento",exact=True).fill("Cilindro de teste")
            condicao=campos.get_by_label("Condição de chegada",exact=True)
            descricao=campos.get_by_label("Descrição da condição de chegada",exact=True)
            condicao.select_option(label="Equipamento usado com solicitação de reparo")
            expect(descricao).to_be_hidden()
            condicao.select_option(label="Descrever")
            page.get_by_role("button",name="Confirmar recebimento",exact=True).click()
            expect(page.locator(".recepcao-rapida")).to_contain_text("Descreva a condição de chegada")
            descricao.fill("Recebido com cabo partido")
            expect(campos).to_contain_text("Restaurante XYZ")
            expect(page.locator("#tools")).to_be_hidden()
            expect(page.get_by_role("button",name="Tirar foto",exact=True)).to_be_visible()
            page.get_by_role("button",name="Confirmar recebimento",exact=True).click()
            expect(page.locator("#title")).to_contain_text("Recebida")
            page.get_by_role("button",name="Abrir recebimento",exact=True).click()
            expect(page.get_by_label("Número do romaneio",exact=True)).to_have_value("000742-A")
            page.get_by_role("button",name="Fechar recebimento",exact=True).click()
            # Abre outra OS completa usando a mesma fixture de equipamento.
            os.update(fase="Rascunho",sigla="",unidade_id=None)
            os["dados"].pop("canal",None)
            page.locator("#nova").click()
            page.get_by_role("button",name="Nova OS completa",exact=True).click()
        else:
            page.get_by_role("button",name="Receber equipamento",exact=True).click()
        page.get_by_role("button",name="Abrir recebimento",exact=True).click()
        expect(page.get_by_label("Sigla do restaurante de origem")).to_be_hidden()
        page.get_by_label("Tipo de atendimento").select_option("franquia")
        expect(page.get_by_label("Sigla do restaurante de origem")).to_be_visible()
        page.get_by_label("Tipo de atendimento").select_option("direto")
        expect(page.get_by_label("Sigla do restaurante de origem")).to_be_hidden()
        expect(page.get_by_label("Pedido conferido no romaneio")).to_have_count(0)
        expect(page.get_by_label("Tipo de equipamento",exact=True)).to_have_value("Máquina de sorvete")
        expect(page.get_by_label("Marca e modelo",exact=True)).to_have_value("A3")
        catalogo = page.locator("#recebimento-completo-modal .catalogo-equipamento details")
        if catalogo.get_attribute("open") is None:
            catalogo.locator("summary").click()
        expect(catalogo).to_have_attribute("open", "")
        expect(catalogo.get_by_label("Tipos cadastrados")).to_be_visible()
        catalogo.get_by_label("Tipos cadastrados").select_option(label="Máquina de sorvete")
        page.get_by_label("Buscar produto por nome ou código").fill("A3")
        page.get_by_role("button",name="Buscar produto",exact=True).click()
        page.get_by_role("button",name="A3 · Equipamento modelo A3").click()
        expect(page.get_by_text("Oficina · Saldo 2")).to_be_visible()
        page.get_by_text("Consultar catálogo",exact=True).click()
        campo_cliente = page.get_by_label("Cliente / razão social",exact=True)
        campo_cliente.fill("Cliente")
        page.locator(".busca-cliente-resultados").get_by_role("button",name=re.compile("Cliente de teste")).click()
        expect(campo_cliente).to_have_value("Cliente de teste")
        expect(page.get_by_label("CPF / CNPJ",exact=True)).to_have_value("0001")
        page.get_by_role("button",name="Buscar cliente cadastrado").click()
        expect(page.locator(".busca-cliente-resultados")).to_contain_text("Cliente de teste")
        page.get_by_role("button",name="Buscar cliente cadastrado").click()
        expect(page.get_by_label("Tipo de equipamento",exact=True)).to_be_visible()
        expect(page.get_by_label("Marca e modelo",exact=True)).to_be_visible()
        expect(page.locator(".v8-opening")).to_contain_text("Tipo de equipamento: Máquina de sorvete")
        expect(page.locator(".ticket.selected p")).to_have_text("Tipo de equipamento: Máquina de sorvete · Marca e modelo: A3")
        dias = page.get_by_label("Prazo em dias corridos")
        previsao = page.get_by_label("Previsão para coleta",exact=True)
        dias.fill("40")
        expect(previsao).to_have_value("2027-01-19")
        previsao.fill("2027-01-20")
        expect(dias).to_have_value("")
        vista = page.get_by_label("Vista da foto")
        expect(vista.locator("option").first).to_have_text("Evidência Técnica de Recebimento (ETR)")
        expect(vista).to_have_value("Evidência Técnica de Recebimento (ETR)")
        for n in range(4):
            if n == 1:
                vista.select_option("Plaqueta")
            camera = page.get_by_role("button", name="Tirar foto" if n==0 else "Tirar próxima", exact=True)
            with page.expect_file_chooser() as event:
                camera.click()
            chooser = event.value
            assert chooser.element.get_attribute("capture") == "environment"
            chooser.set_files({"name":f"foto{n}.png","mimeType":"image/png","buffer":pixel})
            if n == 0:
                page.get_by_role("button",name="Tentar novamente").click()
            expect(page.locator("#recebimento-completo-modal figure")).to_have_count(n+1)
        with page.expect_file_chooser() as event:
            page.get_by_role("button",name="Selecionar da galeria").click()
        assert event.value.is_multiple()
        page.reload()
        expect(page.locator(".v8-opening figure")).to_have_count(2)
        page.get_by_role("button",name="Abrir recebimento",exact=True).click()
        expect(page.locator("#recebimento-completo-modal figure")).to_have_count(4)
        page.get_by_role("button",name="Fechar recebimento",exact=True).click()
        assert tentativas == ["Evidência Técnica de Recebimento (ETR)"] * 5,tentativas
        expect(page.locator(".metrics .metric")).to_have_count(6)
        expect(page.locator(".tabs button")).to_have_count(5)
        expect(page.locator(".v8-timeline .v8-step")).to_have_count(7)
        expect(page.locator(".ticket.selected")).to_have_count(1)
        page.get_by_role("button",name="Abrir recebimento",exact=True).click()
        with page.expect_file_chooser() as event:
            page.locator("#recebimento-completo-modal").get_by_role("button",name=re.compile("Tirar foto|Tirar próxima")).click()
        assert event.value.element.get_attribute("capture") == "environment"
        page.get_by_role("button",name="Fechar recebimento",exact=True).click()
        for aba in ["Produção","Destino","Faturamento","Orçamentos e serviços","Abertura / Recebimento"]:
            page.locator(".tabs").get_by_role("button",name=aba,exact=True).click()
            expect(page.locator(".tabs .active")).to_have_text(aba)
        page.locator("#title").get_by_role("button",name="Relatório ao Cliente",exact=True).click()
        expect(page.locator("#relatorio-cliente-modal")).to_be_visible()
        page.get_by_role("button",name="Fechar relatório ao cliente",exact=True).click()
        page.locator("#title").get_by_role("button",name="Histórico da máquina",exact=True).click()
        expect(page.get_by_role("heading",name="Histórico da máquina")).to_be_visible()
        page.locator(".tabs").get_by_role("button",name="Abertura / Recebimento",exact=True).click()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        assert not erros, erros
        if getenv("RODRINOX_CAPTURA"):
            page.screenshot(path=getenv("RODRINOX_CAPTURA")+str(largura)+".png")
        page.get_by_role("button", name="Excluir",exact=True).click()
        dialog = page.get_by_role("dialog")
        expect(dialog).to_contain_text("Excluir OS RX-000022?")
        dialog.get_by_role("button",name="Cancelar").click()
        assert not excluidas
        page.get_by_role("button",name="Excluir",exact=True).click()
        dialog.get_by_role("button",name="Excluir ordem").click()
        expect(page.locator(".ticket")).to_have_count(0)
        page.locator("header").get_by_role("button", name="Recebimentos", exact=True).click()
        expect(dialog.get_by_role("button", name="Recebidos hoje (0)")).to_be_visible()
        expect(dialog).to_contain_text("Nenhum equipamento nesta consulta.")
        dialog.get_by_role("button",name="Gerenciar acessos da rede").click()
        expect(dialog.get_by_role("link",name="Acessar link")).to_have_attribute("href",re.compile(r"rede.html#7\."))
        expect(dialog.get_by_role("button",name="Copiar link")).to_be_visible()
        dialog.get_by_role("button",name="Fechar",exact=True).click()
        atalho_lixeira = page.locator("#tools").get_by_role("button",name="Lixeira",exact=True)
        expect(atalho_lixeira.locator("svg")).to_be_visible()
        atalho_lixeira.click()
        expect(dialog).to_contain_text("OS RX-000022")
        dialog.get_by_role("button",name="Restaurar OS RX-000022").click()
        expect(dialog).to_contain_text("Nenhuma ordem na lixeira.")
        dialog.get_by_role("button",name="Fechar",exact=True).click()
        expect(page.locator(".ticket.selected")).to_have_count(1)
        page.get_by_role("button",name="◷ Histórico").click()
        dialog.get_by_role("button",name="Lixeira de ordens").click()
        expect(dialog).to_contain_text("Nenhuma ordem na lixeira.")
        dialog.get_by_role("button",name="Fechar",exact=True).click()
        pode_excluir=False
        os["dados"].pop("tipo")
        page.reload()
        expect(page.get_by_role("button",name="Abrir recebimento",exact=True)).to_be_visible()
        expect(page.locator(".v8-opening")).to_contain_text("Tipo de equipamento: —")
        expect(page.get_by_role("button",name="Excluir",exact=True)).to_have_count(0)
        expect(atalho_lixeira).to_have_count(0)
        pode_excluir=True
        os["dados"].pop("canal",None)
        os.update(sigla="",unidade_id=None)
        # Uma primeira página cheia e a paginação precisam caber junto com o resumo.
        cadastro[:] = [dict(id=i, versao=2, fase="Rascunho", tipo="Prensa hidráulica", modelo="PH-100", cliente="Rodrinox Oficina", foto=1) for i in range(22,13,-1)]
        cadastro[0].update(tipo="Equipamento hidráulico de manutenção industrial", cliente="Unidade de manutenção industrial Rodrinox Pro")
        for registro in cadastro[1:]:
            registro.update(tipo="", modelo="", cliente="")
        if largura > 850:
            conferir_enquadramento(page, 1911, 919)
            conferir_enquadramento(page, 1440, 760)
            conferir_enquadramento(page, 1280, 650)
        conferir_enquadramento(page, largura, 660 if largura>850 else 800)
        page.goto(url.replace("index.html","ordens.html"))
        if largura<=850:
            page.get_by_role("button",name="Nova Ordem de Serviço",exact=True).click()
            page.get_by_role("button",name="Consultar ordens de serviço",exact=True).click()
        page.get_by_role("button",name="Selecionar OS",exact=True).click()
        expect(page.get_by_role("checkbox",name="Marcar OS RX-000021")).to_be_visible()
        page.get_by_role("checkbox",name="Marcar todas desta página").check()
        expect(page.locator("#totalMarcadas")).to_have_text("8 OS selecionadas")
        page.get_by_role("checkbox",name="Marcar todas desta página").uncheck()
        for id in (21,20):
            page.get_by_role("checkbox",name=f"Marcar OS RX-{id:06d}",exact=True).check()
        page.get_by_role("button",name="Mover para a lixeira",exact=True).click()
        expect(dialog.locator("li")).to_have_text(["OS RX-000021","OS RX-000020"])
        dialog.get_by_role("button",name="Cancelar",exact=True).click()
        expect(page.locator(".ticket")).to_have_count(8)
        page.get_by_role("button",name="Mover para a lixeira",exact=True).click()
        dialog.get_by_role("button",name="Confirmar envio à lixeira",exact=True).click()
        expect(page.locator(".ticket")).to_have_count(7)
        expect(page.locator(".ticket[data-os='22']")).to_be_visible()
        os.update(fase="Evidência Técnica Pós-Manutenção (ETPM)",sigla="ROM",entrada=True)
        os["dados"].update(canal="rede",unidade="Restaurante ROM")
        page.goto(url.replace("index.html","ordens.html"))
        if largura<=850:
            page.get_by_role("button",name="Nova Ordem de Serviço",exact=True).click()
            page.get_by_role("button",name="Consultar ordens de serviço",exact=True).click()
        page.locator(".v8-footer").get_by_role("button",name=re.compile("Avançar para")).click()
        expect(dialog.get_by_role("combobox",name="Etapa",exact=True)).to_have_value("Concluída")
        expect(dialog.get_by_label("Preço final a cobrar (R$)")).to_have_count(0)
        dialog.get_by_label("Resultado do teste").select_option("Aprovado")
        dialog.get_by_label("Condição final").select_option("Reprovado")
        dialog.get_by_role("button",name="Registrar andamento").click()
        expect(dialog).not_to_be_visible()
        expect(page.locator("#title")).to_contain_text("Concluída · aguardando coleta")
        page.locator(".tabs").get_by_role("button",name="Destino",exact=True).click()
        page.get_by_role("button",name="Abrir destino",exact=True).click()
        expect(dialog.get_by_label("Tipo de destinatário")).to_have_value("rede")
        dialog.get_by_label("Sigla do restaurante de destino").fill("XYZ")
        expect(dialog.get_by_role("combobox",name="Restaurante de destino",exact=True)).to_have_value("78")
        dialog.get_by_label("Número do pedido informado pela Arcos Dourados").fill("00648")
        dialog.get_by_role("button",name="Consultar pedido na Central").click()
        expect(dialog).to_contain_text("Pedido 00648")
        dialog.get_by_role("button",name="Confirmar destino").click()
        expect(dialog).not_to_be_visible()
        expect(page.get_by_text("Restaurante de origem · ROM · Restaurante ROM")).to_be_visible()
        expect(page.get_by_text("Destinatário · Adquirente XYZ · 12345678000195")).to_be_visible()
        page.get_by_role("button",name="Finalizar entrega",exact=True).click()
        expect(dialog.get_by_label("Nome do motorista ou responsável pela retirada")).to_be_visible()
        assinar_retirada(dialog)
        expect(page.locator("#title")).to_contain_text("Entregue")
        page.locator(".tabs").get_by_role("button",name="Destino",exact=True).click()
        expect(page.locator(".tabs .active")).to_have_text("Destino")
        expect(page.get_by_text("Emissão de notas e financeiro", exact=True)).to_have_count(0)
        page.get_by_role("button",name="Reabrir coleta para editar destino",exact=True).click()
        dialog.get_by_label("Motivo do retorno").fill("Corrigir pedido")
        dialog.get_by_role("button",name="Confirmar retorno").click()
        expect(page.locator(".v8-timeline [aria-current=step]")).to_contain_text("Aguardando Coleta")
        page.locator(".tabs").get_by_role("button",name="Destino",exact=True).click()
        page.get_by_role("button",name="Abrir destino",exact=True).click()
        expect(dialog.get_by_role("combobox",name="Restaurante de destino",exact=True)).to_have_value("78")
        dialog.get_by_role("button",name="Listar pedidos do restaurante").click()
        dialog.get_by_role("combobox",name="Pedidos existentes na Central",exact=True).select_option("92")
        expect(dialog).to_contain_text("Será concluído na Central ao confirmar.")
        dialog.get_by_role("checkbox",name=re.compile("Cancelar o pedido anterior nº 00648")).check()
        dialog.get_by_role("button",name="Confirmar destino").click()
        expect(page.get_by_text("Pedido do McDonald’s · 00649 · Baixado na Central")).to_be_visible()
        nf = dict(chave="8"*44, hash="9"*64, serie=1, numero=1, destinatario="Adquirente XYZ", documento="12345678000195", natureza="Venda teste", valor="10.00", itens=["Anel industrial"], estado="rascunho", protocolo=None)
        def emissor(route):
            endpoint = urlsplit(route.request.url).path.split("/producao")[-1]
            if endpoint == "/rascunhos":
                assert b'name="oficina"' in route.request.post_data_buffer
                os["documentos"][:] = [dict(id=55,estado="Rascunho",tipo="NF-e",dados=dict(numero="1"),chave_oficial=nf["chave"])]
                result = {"chave":nf["chave"],"documentoOficina":55}
            elif endpoint == "/operar/autorizar":
                assert b"name=\"certificado\"" in route.request.post_data_buffer
                nf.update(estado="autorizada", codigo="100", protocolo="135000000000000")
                result = {"codigo":"100","mensagem":"Autorizado em teste isolado","protocolo":nf["protocolo"]}
            else:
                result = nf
            route.fulfill(json=result)
        page.route("**/api/erp-historico/fiscal/producao/**", emissor)
        page.locator(".tabs").get_by_role("button",name="Faturamento",exact=True).click()
        page.get_by_role("button",name="Emitir nota de produto (NF-e)",exact=True).click()
        dialog.get_by_label("XML fiscal da operação",exact=False).set_input_files({"name":"teste.xml","mimeType":"application/xml","buffer":b"<mock/>"})
        dialog.get_by_label("Forma de pagamento").fill("PIX")
        dialog.get_by_label("Vencimentos",exact=False).fill("2026-12-10")
        dialog.get_by_role("button",name="Salvar rascunho e revisar").click()
        expect(dialog).to_contain_text("Anel industrial")
        dialog.get_by_label("Certificado A1",exact=True).set_input_files({"name":"teste.pfx","mimeType":"application/x-pkcs12","buffer":b"fake"})
        dialog.get_by_label("Senha do A1").fill("senha-de-teste")
        page.once("dialog",lambda confirm: confirm.accept())
        dialog.get_by_role("button",name="Autorizar NF-e em produção").click()
        expect(dialog).to_contain_text("135000000000000")
        dialog.get_by_role("button",name="Fechar",exact=True).click()
        page.get_by_role("button",name="Finalizar entrega",exact=True).click()
        assinar_retirada(dialog)
        expect(page.locator("#title")).to_contain_text("Entregue")
        page.locator(".tabs").get_by_role("button",name="Faturamento",exact=True).click()
        for titulo in ["1. Remessa recebida", "2. Nota fiscal de retorno", "3. Nota fiscal de serviço", "4. Nota fiscal de produto"]:
            expect(page.get_by_role("heading",name=titulo,exact=True)).to_be_visible()
        expect(page.get_by_role("button",name="Emitir nota de produto (NF-e)",exact=True)).to_be_visible()
        page.get_by_role("button",name="Emitir nota de serviço (NFS-e)",exact=True).click()
        expect(dialog.get_by_role("button",name="Autorizar NFS-e em produção")).to_be_visible()
        dialog.get_by_role("button",name="Fechar",exact=True).click()
        page.get_by_role("button",name="Anexar nota de serviço já emitida",exact=True).click()
        expect(dialog.get_by_role("combobox",name="Tipo da nota principal",exact=True)).to_have_value("NFS-e")
        expect(dialog.get_by_label("Senha do A1")).to_be_hidden()
        dialog.get_by_label("Arquivo da nota já emitida").set_input_files({"name":"servico.pdf","mimeType":"application/pdf","buffer":b"%PDF-teste"})
        for label,value in [
            ("Número da NFS-e","70"),("Chave ou código de verificação","VERIFICA70"),
            ("CNPJ do prestador na nota","00000000000191"),("CPF ou CNPJ do tomador na nota","12345678000195"),
            ("Valor da nota (R$)","10,00"),("Data de emissão","2026-12-10"),
            ("Forma de pagamento","PIX"),("Vencimentos (um por linha, AAAA-MM-DD)","2026-12-10")
        ]:
            dialog.get_by_label(label,exact=True).fill(value)
        dialog.get_by_role("checkbox",name="Conferi a autenticidade, o tomador e o valor no portal oficial").check()
        dialog.get_by_role("button",name="Conferir e vincular nota",exact=True).click()
        expect(page.get_by_text(re.compile("Conferida no portal pelo operador"))).to_be_visible()
        expect(page.locator("#title")).to_contain_text("2 notas principais emitidas")
        def consultar_rede(route):
            assert route.request.headers["authorization"] == "Bearer " + "a" * 64
            linha = dict(id=35,documento="/colaborador/api/acompanhamento-os/rede/documentos/7/35/"+"f"*64,plaqueta="RX-0000102",sigla="ABC",unidade="Unidade teste",tipo="Cilindro",modelo="",recebido="2026-12-09T12:00:00Z",fase="Em diagnóstico",previsao="2027-01-19",entregue="",pedido="0051",destino="DEF · Destino de teste")
            route.fulfill(json={"resumo":dict(hoje=1,andamento=1,coleta=0,entregues=0,todos=1),"ordens":[linha],"proxima":False})
        page.route("**/api/acompanhamento-os/rede/painel?**",consultar_rede)
        page.goto(url.replace("index.html","rede.html")+"#"+"a"*64)
        expect(page.get_by_role("cell",name="DEF · Destino de teste")).to_be_visible()
        expect(page.locator("thead th").get_by_text("Previsão para coleta",exact=True)).to_be_visible()
        expect(page.get_by_role("cell",name="19/01/2027")).to_be_visible()
        expect(page.get_by_role("link",name="Cilindro · RX-0000102")).to_have_attribute("href",re.compile("/documentos/7/35/"))
        expect(page.get_by_role("button",name="Recebidos hoje (1)")).to_be_visible()
        expect(page.get_by_role("button",name="Gerenciar acessos da rede")).to_have_count(0)
        page.goto(url.replace("index.html","clientes.html"))
        page.get_by_role("button",name="Abrir Cliente de teste").click()
        expect(page.get_by_label("Nome / razão social")).to_have_value("Cliente de teste")
        expect(page.get_by_role("button",name="Salvar")).to_be_visible()
        expect(page.get_by_label("Inscrição estadual",exact=True)).to_have_value("001234")
        page.get_by_role("tab",name="Fiscal e comercial").click()
        expect(page.get_by_label("Regime tributário")).to_have_value("SN")
        page.get_by_role("tab",name="Observações e arquivos").click()
        expect(page.get_by_label("Observações",exact=True)).to_have_value("Observação histórica")
        page.get_by_label("Escolher imagem").set_input_files({"name":"logo.png","mimeType":"image/png","buffer":pixel})
        expect(page.get_by_role("img",name="Foto ou logo do cliente")).to_be_visible()
        expect(page.get_by_role("button",name="Remover foto")).to_be_visible()
        page.get_by_role("button",name="Remover foto").click()
        expect(page.get_by_role("button",name="Remover foto")).to_be_hidden()
        expect(page.locator("#excluir")).to_be_hidden()
        page.get_by_role("button",name="Fechar",exact=True).click()
        page.get_by_role("button",name="Novo cliente").click()
        expect(page.get_by_label("Nome / razão social")).to_have_value("")
        assert not erros, erros
        ctx.close()
    browser.close()
server.shutdown()
