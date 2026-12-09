"use strict";
window.renderGestaoEmpresarial = () => '<section id="ge-portal-access" class="ge-wrap" role="status">Verificando permissões da Gestão Empresarial…</section>';
let geAccess;
let geRequestedServiceOrder;
const geCan = action => geAccess?.permissions["bling." + action] === true;
const geCanView = resource => geAccess?.resources.includes(resource) === true;

async function geLoadAccess(shell) {
 if (shell.dataset.loading) return;
 shell.dataset.loading = "true";
 try {
   const access = await geBlingJson("acessos");
   if (!shell.isConnected) return;
   if (!access.resources?.length) {
     shell.textContent = "Seu usuário está sem acesso à Gestão Empresarial.";
     return;
   }
   geAccess = access;
   if (shell.hasAttribute("data-service-orders")) {
     if (!geCanView("ordensServico")) {
       shell.textContent = "Seu perfil precisa de acesso à consulta de ordens de serviço.";
       return;
     }
     shell.outerHTML = '<section id="ge-live" class="ge-os-shortcut"><div class="ge-panel" hidden></div></section>';
   } else shell.outerHTML = geRenderModule();
 } catch (error) {
   if (shell.isConnected) shell.textContent = error.message;
 }
}

function geRenderModule() {
 return '<style>body:has(#ge-live) #ge-live{box-sizing:border-box;width:100%;max-width:100%;min-width:0;display:flex;flex-direction:column;height:100%;min-height:0;padding:8px!important;gap:8px}#ge-live [hidden]{display:none!important}#ge-live .ge-layout{flex:none;margin:0}#ge-live .ge-panel{display:flex;flex-direction:column;flex:1;min-height:0;min-width:0;margin:0;padding:8px}#ge-live .ge-panel h4,#ge-live .ge-panel p{margin:4px 0}#ge-live .ge-workspace{flex:1;min-height:0;min-width:0;display:flex;gap:10px;overflow:hidden}#ge-live #ge-results{flex:1;min-width:0;min-height:0;max-height:none!important;overflow:auto!important}#ge-live .ge-summary{flex:0 0 170px;overflow:auto;min-height:0}#ge-live .ge-data-table th{position:sticky;top:0;z-index:1;background:#eaf0f5}#ge-live .ge-data-table td{padding:4px 6px!important}#ge-live .ge-data-table td:last-child{white-space:nowrap}#ge-live .ge-toolbar{flex-wrap:wrap;flex:none;margin:3px 0}@media(max-width:700px){#ge-live .ge-workspace{flex-direction:column}#ge-live .ge-summary{flex:0 0 auto;max-height:25vh}}#ge-live .ge-summary{flex:0 0 205px;box-sizing:border-box;padding:12px!important;font-size:12px;line-height:1.4;background:white}#ge-live .ge-summary h4{font-size:13px;margin:12px 0 6px!important}#ge-live .ge-summary p{margin:5px 0!important}#ge-live .ge-summary button:not(:first-child){width:100%;text-align:left;border:0;border-bottom:1px solid #e4e9ef;border-radius:0;background:transparent;padding:8px 2px;color:#236c42;white-space:normal}#ge-live .ge-summary button:disabled{opacity:.5}#ge-live .ge-summary strong{color:#25884b}@media(max-width:700px){#ge-live .ge-summary{flex:0 0 auto}}#ge-live.ge-payables #ge-dates label:last-child{display:none}#ge-live .pay-filter{flex:0 0 clamp(145px,12vw,225px);padding:12px;background:white;overflow:auto;box-sizing:border-box}.pay-filter label,.pay-filter select,.pay-filter input{display:block;width:100%;box-sizing:border-box;margin:6px 0 12px}.pay-filter button{margin:6px}.pay-menu[open]{position:relative;background:white;padding:5px}.pay-menu summary{cursor:pointer;text-align:center}.pay-menu button{display:block;width:100%;text-align:left}#ge-live.ge-payables .ge-data-table td{padding:10px 7px!important}#ge-live.ge-payables #ge-results{min-width:0} @media(max-width:700px){#ge-live .pay-filter{flex:0 0 auto;max-height:32vh}}#ge-live.ge-payables .pay-filter{align-self:stretch;display:grid;grid-template-columns:1fr 1fr;align-content:start;gap:10px;padding:16px;border-radius:10px;box-shadow:0 2px 12px #1e354415}.pay-filter>h3,.pay-filter>label,.pay-filter>button{grid-column:1/-1}.pay-filter>label:nth-last-of-type(-n+2){grid-column:auto;min-width:0}#ge-live .pay-filter label{font-size:13px;margin:0}#ge-live .pay-filter :is(input,select){height:39px;padding:0 8px;background:white;border:1px solid #cdd6d2;border-radius:8px;color:#233238;margin:6px 0 2px}#ge-live .pay-filter>button{justify-self:center;color:#278951;font-weight:650;background:white;border:0;padding:8px 14px;margin:0}#ge-live .pay-filter>button[type=submit]{margin-top:25px;border:1px solid #33985d;border-radius:8px;min-width:110px}.pay-filter h3 button{float:right;border:0;background:none;color:#289354;font-size:19px}.pay-account{width:max-content;max-width:100%;color:#278b52;font-weight:bold;border:0;background:transparent}.pay-table-tools{display:flex;justify-content:flex-end;gap:6px;padding:6px}.pay-table-tools button{border:1px solid #cdd8d2;border-radius:7px;background:white;color:#289152;font-size:18px}.pay-table-tools button:disabled{color:#aeb9c0}.ge-payables #ge-summary [data-icon]:before{content:attr(data-icon);margin-right:10px}.ge-payables input[type=checkbox]{accent-color:#30985a;width:16px;height:16px}#ge-live.ge-payables #ge-dates{display:none!important}#ge-live .pay-period{display:inline-flex;align-items:center;gap:8px;color:#278951;background:white;border:1px solid #cdd6d2;border-radius:8px;padding:8px 12px}.ge-payables .pay-filter{grid-template-columns:repeat(2,minmax(0,1fr))!important;overflow-x:hidden}.ge-payables .pay-filter label,.ge-payables .pay-filter input,.ge-payables .pay-filter select{min-width:0!important;max-width:100%!important;box-sizing:border-box!important}.ge-payables .pay-view-tools{display:flex;justify-content:flex-end;gap:8px;padding:8px}.pay-view-tools button{background:transparent;border:0;color:#36945b;cursor:pointer}.pay-view-tools button:first-child{color:#899396}.pay-table-tools button{min-width:38px;height:34px}.ge-payables #ge-summary button svg{vertical-align:middle;margin-right:8px}.pay-extra{margin-top:12px}.pay-extra summary{cursor:pointer}#ge-live.ge-payables .pay-compact .ge-data-table td{padding:3px 5px!important}#ge-live.ge-payables .ge-workspace{overflow-y:scroll;overflow-x:hidden;scrollbar-gutter:stable;scrollbar-color:#819098 #eef2f3;align-items:flex-start}#ge-live.ge-payables #ge-results{flex:1 0 0;overflow-x:auto!important;align-self:flex-start}#ge-live.ge-payables .ge-summary{max-height:none;overflow:visible}#ge-live.ge-payables .pay-filter{align-self:flex-start;max-height:none}#ge-live.ge-payables #ge-message:empty{display:none}#ge-live.ge-payables #ge-filter{padding-right:36px;background-image:url("data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%23279a59%22 stroke-width=%222.5%22%3E%3Ccircle cx=%2210%22 cy=%2210%22 r=%226.5%22/%3E%3Cpath d=%22m15 15 6 6%22/%3E%3C/svg%3E");background-size:18px;background-position:right 10px center;background-repeat:no-repeat}@media(max-width:700px){#ge-live.ge-payables .ge-workspace>*{flex:none;width:100%;box-sizing:border-box}}#ge-live.ge-payables .ge-data-table td:last-child,#ge-live.ge-payables .ge-data-table th:last-child{background:white;min-width:28px}.pay-menu>summary{list-style:none;font-size:20px;color:#405865}.pay-settle.ge-operation-dialog{position:fixed;inset:0 0 0 auto;margin:0;width:min(960px,95vw);height:100dvh;max-height:100dvh;box-sizing:border-box;overflow:auto;border:0;border-radius:0;padding:24px}.pay-settle section{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px}.pay-settle fieldset{border:1px solid #d7dedc;padding:16px;margin:16px 0}.pay-settle label{display:block}.pay-settle select,.pay-settle textarea,.pay-settle input:not([type=checkbox]){width:100%;box-sizing:border-box}.pay-settle form>strong{display:block;margin-top:18px}.pay-overlay:popover-open{position:fixed;inset:auto;margin:0;padding:8px;background:white;border:1px solid #e1e7e4;border-radius:9px;box-shadow:0 5px 22px #203c4926;width:min(244px,92vw)}.pay-overlay button{display:flex;align-items:center;gap:10px;width:100%;padding:10px 8px;color:#455561;background:white;border:0;text-align:left}.pay-overlay button:hover{background:#edf6f0}.pay-settle.ge-operation-dialog{width:min(80vw,1540px);display:flex;flex-direction:column;overflow:hidden}.pay-settle.ge-operation-dialog>div{flex:1;min-height:0;overflow:auto}.pay-settle footer{display:flex;justify-content:flex-end;gap:12px;border-top:1px solid #e1e6e4;padding:12px 0;background:white}.pay-settle footer button{border:1px solid #319b61;background:white;color:#23844e;border-radius:7px;padding:9px 24px}.pay-settle footer button[type=submit]{background:#299659;color:white}.pay-settle form section{align-items:end;margin:12px 0;gap:14px}.pay-settle label :is(input,select,textarea){padding:8px;border:1px solid #d3dcd7;border-radius:6px}.pay-settle .pay-info{color:#177994}.pay-settle fieldset{border-radius:6px}.pay-settle input[readonly]{background:#f2f5f4}@media(max-width:720px){.pay-settle.ge-operation-dialog{width:100vw}}.pay-settle.ge-operation-dialog{padding:clamp(16px,2vw,32px);gap:8px;max-width:100vw}.pay-settle.ge-operation-dialog>div{min-width:0;overflow-x:hidden}.pay-settle .pay-dismiss{position:absolute;right:14px;top:10px;background:transparent;border:0;color:#81909b;font-size:24px}.pay-settle form,.pay-settle form *{box-sizing:border-box;min-width:0}.pay-settle form section.pay-switches{display:flex;flex-wrap:wrap;gap:clamp(16px,3vw,52px);margin:30px 0}.pay-settle .pay-switches label{display:grid;grid-template-columns:36px auto;align-items:center;gap:6px}.pay-settle .pay-switches label:before{content:none}.pay-settle .pay-switches input[type=checkbox]{grid-column:1;appearance:none;width:34px;height:18px;min-width:34px;margin:0;border:0;border-radius:12px;background:radial-gradient(circle at 9px 9px,white 6px,transparent 7px),#a0abb4;padding:0}.pay-settle .pay-switches input:checked{background:radial-gradient(circle at 25px 9px,white 6px,transparent 7px),#2caa65}.pay-settle .pay-switches small{grid-column:2}.pay-settle form section.pay-general,.pay-settle .pay-title-meta{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}.pay-settle .pay-title-meta{padding:12px;background:#f5f7f8}.pay-settle .pay-title-meta span{overflow-wrap:anywhere}.pay-settle article{border:1px solid #dee5e3;margin:8px 0}.pay-settle article section{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1.7fr) repeat(5,minmax(0,1fr));padding:12px}.pay-settle select,.pay-settle input:not([type=checkbox]),.pay-settle textarea{display:block;min-width:0!important;max-width:100%!important}.pay-settle textarea{min-height:70px}.pay-settle form details>summary{font-weight:650;cursor:pointer;margin:25px 0 10px}.pay-settle footer{flex:none}.pay-settle form small{color:#687780}@media(max-width:1050px){.pay-settle article section{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:650px){.pay-settle form section.pay-general,.pay-settle .pay-title-meta,.pay-settle article section{grid-template-columns:repeat(2,minmax(0,1fr))}}.pay-settle.ge-operation-dialog{font:14px/1.45 Arial,sans-serif;color:#273c47}.pay-settle.ge-operation-dialog>div>p:first-child{font-size:16px;color:#43545f;margin:0 0 22px}.pay-settle.ge-operation-dialog .pay-switches{justify-content:flex-start;align-items:start;gap:clamp(28px,3.5vw,68px)}.pay-settle.ge-operation-dialog .pay-switches label{display:grid;grid-template-columns:40px auto;justify-content:start;gap:7px 9px;margin:0;font-size:16px}.pay-settle.ge-operation-dialog .pay-switches input[type=checkbox]{display:block;width:40px!important;height:24px!important;margin:0!important;border-radius:20px;background:radial-gradient(circle at 12px center,white 9px,transparent 10px),#99a7b2}.pay-settle.ge-operation-dialog .pay-switches input:checked{background:radial-gradient(circle at 28px center,white 9px,transparent 10px),#32a86b}.pay-settle.ge-operation-dialog .pay-switches small{align-self:center;font-size:15px}.pay-settle .pay-general{column-gap:clamp(12px,2vw,38px)!important}.pay-settle.ge-operation-dialog label{margin:0;font-weight:400}.pay-settle.ge-operation-dialog :is(select,input:not([type=checkbox])){height:40px;font:inherit;border-radius:9px;margin:3px 0 0}.pay-settle.ge-operation-dialog textarea{min-height:84px;font:inherit}.pay-settle .pay-title-meta{padding:12px 0;text-align:center;background:#f7f9fa;border-bottom:1px solid #e1e6e8;gap:0}.pay-settle .pay-title-meta span{padding:0 14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-right:1px solid #e2e7eb}.pay-settle .pay-title-meta span:last-child{border:0}.pay-settle article{border-radius:6px;overflow:hidden}.pay-settle form article section{grid-template-columns:minmax(0,3.4fr) minmax(0,3.4fr) repeat(4,minmax(0,1fr)) minmax(0,2.2fr);gap:clamp(8px,1vw,20px);padding:22px clamp(12px,1.6vw,30px);margin:0}.pay-settle form article input[readonly]{background:white}.pay-settle.ge-operation-dialog footer button{margin:0;height:40px}.pay-settle.ge-operation-dialog footer{gap:20px}@media(max-width:1050px){.pay-settle form article section{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:650px){.pay-settle form article section{grid-template-columns:repeat(2,minmax(0,1fr))}.pay-settle.ge-operation-dialog .pay-switches{gap:16px}.pay-settle .pay-title-meta span{white-space:normal}}#ge-live.ge-payables tr.pay-selected td{background:#e5edf1}#ge-selection-count ul{padding-left:17px;margin:5px 0;overflow-wrap:anywhere}#ge-live.ge-payables .ge-data-table{--pay-actions-width:38px}#ge-live.ge-payables .ge-data-table :is(th,td):last-child{box-sizing:border-box;width:var(--pay-actions-width);min-width:var(--pay-actions-width);max-width:var(--pay-actions-width);padding-inline:0!important;text-align:center}#ge-live.ge-payables .ge-data-table [data-pay-column=situacao]{background:#fff;min-width:9ch;width:1%;white-space:nowrap;text-align:center}#ge-live.ge-payables .ge-data-table th[data-pay-column=situacao]{z-index:3;background:#edf2f6}#ge-live.ge-payables .ge-data-table tr.pay-selected [data-pay-column=situacao]{background:#e5edf1}#ge-live.ge-payables .ge-data-table [data-pay-column=contato],#ge-live.ge-payables .ge-data-table [data-pay-column=historico]{min-width:0;overflow-wrap:anywhere}#ge-live.ge-payables #ge-results{container-type:inline-size;border:0;border-radius:8px;background:#fff}#ge-live.ge-payables .ge-workspace{gap:clamp(8px,1vw,18px)}#ge-live.ge-payables .ge-data-table{width:100%;table-layout:auto;border-spacing:0}#ge-live.ge-payables .ge-data-table th{white-space:normal;font-weight:500;background:#f6f8f9;color:#455462;line-height:1.25}#ge-live.ge-payables .ge-data-table [data-pay-column=valor]{width:1%;min-width:12ch;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;overflow:visible}#ge-live.ge-payables .ge-data-table [data-pay-column=desconto]{width:1%;white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}#ge-live.ge-payables .ge-data-table [data-pay-column=formaPagamento],#ge-live.ge-payables .ge-data-table [data-pay-column=categoria]{overflow-wrap:anywhere}#ge-live.ge-payables .ge-summary{flex-basis:clamp(168px,12vw,225px);border-color:#e3e8e6;border-radius:9px}#ge-live.ge-payables .ge-summary button:not(:first-child){padding:9px 4px;border-bottom-color:#e7ebe9;color:#405449}#ge-live.ge-payables .ge-summary button:hover:enabled{background-color:#eff7f2}#ge-live.ge-payables .pay-filter{flex-basis:clamp(150px,12vw,230px);padding:clamp(10px,1vw,16px);box-shadow:0 1px 5px #23382d12}#ge-live.ge-payables .pay-table-tools button{background:white;border:1px solid #dce4df;border-radius:8px;padding:6px;line-height:1}#ge-live.ge-payables .pay-table-tools button:hover:enabled,#ge-live.ge-payables .pay-view-tools button:hover{background:#eff7f2}#ge-live.ge-payables .pay-table-tools button:disabled{color:#a6afb0}#ge-live.ge-payables .pay-view-tools{padding:4px 8px;gap:5px}@container(max-width:1050px){#ge-live.ge-payables .ge-data-table :is(th,td){padding-inline:4px!important}}@media(max-width:900px){#ge-live.ge-payables .ge-workspace>*{flex:0 0 auto;width:100%;box-sizing:border-box}} @container (max-width: 849px) {  #ge-live.ge-payables #ge-results .ge-data-table, #ge-live.ge-payables #ge-results .ge-data-table tbody, #ge-live.ge-payables #ge-results .ge-data-table thead {display:block;width:100%!important;min-width:0!important}  #ge-live.ge-payables #ge-results .ge-data-table tr {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));gap:8px 12px;padding:12px;border-bottom:1px solid #dce3e6}  #ge-live.ge-payables #ge-results .ge-data-table tr :is(th,td) {position:static!important;min-width:0!important;max-width:none!important;width:auto!important;height:auto!important;overflow:visible!important;white-space:normal!important;text-align:start!important;border:0;overflow-wrap:anywhere}  #ge-live.ge-payables #ge-results .ge-data-table thead th:not(:first-child) {display:none}  #ge-live.ge-payables #ge-results .ge-data-table td[data-label]::before {display:block;content:attr(data-label);font-size:.85em;font-weight:600;color:#526570;margin-bottom:3px}  #ge-live.ge-payables #ge-results .ge-data-table td[data-pay-column=valor], #ge-live.ge-payables #ge-results .ge-data-table td[data-pay-column=situacao] {font-variant-numeric:tabular-nums} } @media(max-width:900px){#ge-live.ge-payables .ge-workspace{flex-direction:column}}@container (min-width:850px){  #ge-live.ge-payables #ge-results .ge-data-table {table-layout:auto!important;width:100%;min-width:0}  #ge-live.ge-payables #ge-results .ge-data-table :is(th,td){min-width:0;position:static!important;white-space:normal;padding-inline:4px!important}  #ge-live.ge-payables #ge-results .ge-data-table [data-pay-column]{overflow-wrap:break-word}  #ge-live.ge-payables #ge-results .ge-data-table :is([data-pay-column=contato],[data-pay-column=historico],[data-pay-column=categoria]){width:17%;overflow-wrap:anywhere}  #ge-live.ge-payables #ge-results .ge-data-table :is([data-pay-column=valor],[data-pay-column=situacao],[data-pay-column=vencimento],[data-pay-column=competencia],[data-pay-column=desconto]){width:1%;max-width:none;white-space:nowrap;overflow:visible}  #ge-live.ge-payables #ge-results .ge-data-table :is(th,td):last-child{width:32px;min-width:32px;text-align:center} }#ge-live .pay-search{position:relative;display:inline-flex;flex:0 1 420px;min-width:0}#ge-live .pay-search #ge-filter{width:100%;box-sizing:border-box;background-image:none}#ge-live .pay-search button{position:absolute;inset:0 0 0 auto;width:36px;border:0;background:transparent;color:#269556;display:grid;place-items:center;cursor:pointer}#ge-live .pay-search .pay-suggestions{position:absolute;z-index:12;top:100%;left:0;right:0;min-width:min(250px,80vw);max-height:320px;overflow:auto;padding:6px;background:white;border:1px solid #d4ded7;border-radius:7px;box-shadow:0 5px 16px #22362a24}#ge-live .pay-search .pay-suggestions button{position:static;display:block;text-align:left;width:100%;height:auto;padding:8px;color:#304352;border-bottom:1px solid #edf0ee}#ge-live .pay-suggestions button:is(:hover,:focus){background:#edf6ef}#ge-live .pay-suggestions small{display:block}</style><div class="ge-wrap" id="ge-live"><header class="ge-heading" hidden><div><span class="ge-eyebrow">RODRINOXPRO · GESTÃO EMPRESARIAL</span><h3>Central empresarial</h3><p>Gestão integrada ao ERP ERP · consultas e edição de contatos.</p></div><span class="ge-status" id="ge-status">Verificar conexão</span></header><div class="ge-layout" aria-label="Seções da Gestão Empresarial">'+geMenus()+'</div><section class="ge-panel"><h4 id="ge-title">Registros do ERP</h4><p id="ge-message" role="status">Selecione um módulo.</p><div class="ge-toolbar"><input id="ge-filter" type="search" placeholder="Pesquisar registros" aria-label="Pesquisar registros"><button type="button" data-ge-action="prev">Anterior</button><button type="button" data-ge-action="next">Próxima</button><button type="button" data-ge-action="refresh">Atualizar</button><button type="button" data-ge-action="catalog-add" hidden></button><button type="button" data-ge-action="order-add" hidden></button><button type="button" data-ge-action="catalog-search" hidden>Pesquisar no ERP</button></div><div id="ge-order-filters" class="ge-toolbar" hidden><label>Pedidos de <input type="date" id="ge-order-from"></label><label>até <input type="date" id="ge-order-to"></label><button type="button" data-ge-action="order-period">Consultar período</button></div><div id="ge-nfe-filters" class="ge-toolbar" hidden><label>Emissão de <input type="date" id="ge-nfe-from"></label><label>até <input type="date" id="ge-nfe-to"></label><label>Situação <select id="ge-nfe-state"><option value="">Todas</option></select></label><button type="button" data-ge-action="nfe-period">Consultar emissão</button></div><div id="ge-report-dates" class="ge-toolbar" hidden><label>De <input type="date" id="ge-report-from"></label><label>até <input type="date" id="ge-report-to"></label><button type="button" data-ge-action="report-period">Consultar período</button></div><div id="ge-dates" class="ge-toolbar" hidden><label>Vencimento de <input type="date" id="ge-from"></label><label>até <input type="date" id="ge-to"></label><span><button type="button" data-ge-action="period">Consultar período</button></span><label>Situação <select id="ge-state-filter"><option value="open">Com saldo em aberto</option><option value="1">Em aberto e atrasadas</option><option value="3">Parciais</option><option value="all">Todas</option><option value="2">Pagas / recebidas</option></select></label></div><div class="ge-workspace"><div id="ge-results" style="overflow:auto"></div><aside id="ge-summary" class="ge-summary" hidden></aside></div></section><div class="ge-notice" hidden>Alterações de contatos são enviadas ao ERP após confirmação. Inclusão de contas disponível; outras operações financeiras permanecem em consulta.</div></div>';
};
let geSelected=new Set();
let geComplete=false;
let geHasMore=false;
const geReports = Object.freeze({ relatorioMensal: "mes", relatorioDiario: "dia", relatorioCanal: "canal", relatorioCaixas: "caixas" });
const geSalesReport = resource => Object.hasOwn(geReports,resource);
const geOpenFinance = row => [1, 3, 6].includes(Number(row.situacao?.id ?? row.situacao));
const geCanSettle = row => row._geDone && [1, 3].includes(Number(row.situacao?.id ?? row.situacao)) && Number.isFinite(Number(row.saldo)) && Number(row.saldo) > 0;
let geRoot,geResource,gePage=1,geRows=[],geSeq=0;
const payRefs={categorias:new Map(),portadores:new Map(),formas:new Map()};
let payAccount="";
async function loadPayReferences(panel){
 for(const [key,map] of Object.entries(payRefs)){
   try{
     for(let page=1;;page++){
       const {data}=await geBlingJson("consulta/"+key+"?limite=100&pagina="+page);
       const before=map.size;
       for(const ref of data)map.set(String(ref.id),ref);
       if(data.length<100||map.size===before)break;
     }
   }catch{continue;}
 }
 if(panel.isConnected&&geResource==="pagar"){panel.refreshAccounts();geDraw();}
}
function payRefLabel(ref,map){
 const record=map.get(String(ref?.id??ref));
 return record?.descricao||record?.nome||ref?.descricao||ref?.nome||"";
}
function payCategoryName(ref){
 const id=String(ref?.id??ref??0);
 if(id==="0")return "Sem categoria";
 const seen=new Set(),parts=[];
 let entry=payRefs.categorias.get(id)||ref;
 while(entry&&!seen.has(String(entry.id))){
   seen.add(String(entry.id));const name=entry.descricao||entry.nome;if(name)parts.unshift(name);
   entry=payRefs.categorias.get(String(entry.categoriaPai?.id??entry.idCategoriaPai));
 }
 return parts.join(" / ")||"Categoria não identificada";
}
function payCSV(text){
 const sep=text.split(/\r?\n/,1)[0].includes(";")?";":",";
 const rows=[];let row=[],value="",quoted=false;
 for(let i=0;i<text.length;i++){
   const c=text[i];
   if(c==='"'){if(quoted&&text[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}
   else if(c===sep&&!quoted){row.push(value.trim());value="";}
   else if(c==="\n"&&!quoted){row.push(value.trim());if(row.some(Boolean))rows.push(row);row=[];value="";}
   else value+=c;
 }
 if(quoted)throw Error("Campo entre aspas incompleto.");
 row.push(value.trim());if(row.some(Boolean))rows.push(row);return rows;
}
function payImport(){
 const {body,note}=geWorkDialog("Importação de registros financeiros");
 const input=document.createElement("input"),list=document.createElement("div");
 input.type="file";input.accept=".csv,text/csv";body.append("CSV com colunas contato (ID), vencimento (AAAA-MM-DD), valor, historico e numeroDocumento. Revise cada conta antes de incluir.",input,list);
 input.onchange=async()=>{
   list.replaceChildren();note.textContent="";
   try{const [keys,...rows]=payCSV(await input.files[0].text());
     if(!["contato","vencimento","valor"].every(k=>keys?.includes(k)))throw Error("Confira os cabeçalhos obrigatórios.");
     for(const [i,values] of rows.entries()){
       const item=Object.fromEntries(keys.map((k,j)=>[k,values[j]]));item.valor=String(item.valor).replace(",",".");
       const b=payButton("Revisar linha "+(i+2)+" · "+(item.historico||item.numeroDocumento||item.contato),()=>geCreateFinance("pagar",item,()=>{b.disabled=true;b.textContent="Linha "+(i+2)+" incluída";}));
       list.append(b);
     }
   }catch(e){note.textContent=e.message;}
 };
}

const payColumns={contato:"Fornecedor",historico:"Histórico",formaPagamento:"Forma de pagamento",categoria:"Categoria",vencimento:"Vencimento",competencia:"Competência",desconto:"Descontos",valor:"Valor",situacao:"Situação"};
const payHidden=new Set();
let payFilters={};
function payValue(row,key){
 if(key==="categoria")return payCategoryName(row.categoria);
 if(key==="formaPagamento")return payRefLabel(row.formaPagamento,payRefs.formas)||"Não informada";
 if(key==="tipoPagamento")return String(row.tipoPagamento??payRefs.formas.get(String(row.formaPagamento?.id??row.formaPagamento))?.tipoPagamento??"");
 const value=row[key];
 return typeof value==="object"&&value!==null?String(value.descricao??value.nome??value.id??""):String(value??"");
}
function payMatches(row){
 return (!payAccount||String(row.portador?.id??row.portador)===payAccount)&&Object.entries(payFilters).every(([key,value])=>!value||(key==="valor"?Number(row.valor)===Number(value):payValue(row,key)===value));
}
function payButton(text,fn){
 const b=document.createElement("button");b.type="button";b.textContent=text;b.onclick=fn;return b;
}
// Attachment metadata exported by Rodrinox on 04/12/2026.
const payImportedClips={27611486484:1,27611952876:1,27611982684:1,27611997261:1,27612007080:1,27612017275:1,27612026086:1,27612036851:1,27612046268:1,27612054782:1,26785369987:2,27367063120:2};
async function payAccountDrawer(row, status) {
 const {dialog,body,note,close}=geWorkDialog("Conta a pagar");
 dialog.classList.add("pay-account-drawer");
 const style=document.createElement("style");
 style.textContent=`
 dialog.pay-account-drawer{box-sizing:border-box;position:fixed;inset:0 0 0 auto;margin:0;width:min(60vw,1100px);min-width:min(615px,100vw);height:100dvh;max-height:100dvh;max-width:100vw;border:0;border-radius:0;padding:0;color:#42515c;background:white;font:15px/1.4 Arial,sans-serif}
 .pay-account-drawer[open]{display:flex;flex-direction:column}.pay-account-drawer::backdrop{background:#18253155}
 .pay-account-drawer h3,.pay-account-drawer footer{margin:0;padding:20px 24px}.pay-account-drawer h3 span{margin-left:14px;font-size:13px}
 .pay-account-drawer>div{flex:1;overflow:auto;padding:8px 24px}.pay-account-drawer form{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
 .pay-account-drawer label{display:grid;align-content:start;gap:5px}.pay-account-drawer :is(input,select,textarea){box-sizing:border-box;width:100%;font:inherit;padding:9px;border:1px solid #d3dad7;border-radius:7px;background:white}
 .pay-account-drawer form>nav,.pay-account-drawer .full{grid-column:1/-1}.pay-account-drawer nav{display:flex;gap:14px;border-bottom:1px solid #ddd}
 .pay-account-drawer button{cursor:pointer;padding:8px 14px;background:white;color:#258851;border:1px solid #bfd5c8;border-radius:7px}.pay-account-drawer nav button{border:0;border-radius:0}.pay-account-drawer nav [aria-pressed=true]{border-bottom:3px solid #31a667}.pay-account-drawer footer{display:flex;justify-content:flex-end;gap:10px;border-top:1px solid #e5e9e7}.pay-account-drawer footer button:last-child:not(:first-child){background:#2c995c;color:white}.pay-account-drawer>button{position:absolute;top:12px;right:12px}.pay-account-drawer [role=status]{margin:0 24px}.pay-account-drawer button:disabled{opacity:.55}.pay-account-drawer [hidden]{display:none!important}
 @media(max-width:560px){.pay-account-drawer form{grid-template-columns:1fr}.pay-account-drawer form>label{grid-column:1!important}.pay-account-drawer footer{padding:10px;flex-wrap:wrap}}
 `;
 dialog.append(style);close.textContent="×";close.setAttribute("aria-label","Fechar");
 if(status){const badge=status.cloneNode(true);badge.style.cssText="font-size:13px;border-radius:1em;padding:3px 9px;background:"+getComputedStyle(status).backgroundColor;dialog.querySelector("h3").append(badge)}
 const footer=document.createElement("footer");dialog.append(footer);footer.append(payButton("Cancelar",()=>dialog.close()));
 note.textContent="Carregando lançamento…";
 const path="financeiro/pagar/"+row.id;
 try{
   const {data}=await geBlingJson("consulta/pagar/"+row.id);
   let edit,reason="";
   if(geCan("financeiro.editar")){try{edit=await geBlingJson(path+"/editar")}catch(e){reason=e.message}}
   if(!dialog.open)return;
   const form=document.createElement("form"),inputs=new Map(),initial=new Map();
   body.append(form);
   function field(key,title,type,value,editable=false){
     const label=document.createElement("label"),input=document.createElement(type==="select"?"select":type==="textarea"?"textarea":"input");
     if(input.tagName==="INPUT")input.type=type;
     if(type==="select")input.append(new Option(payRefLabel(data[key],payRefs[{formaPagamento:"formas",portador:"portadores",categoria:"categorias"}[key]])||String(value||"Sem vínculo"),value||""));
     input.value=value??"";input.disabled=!edit||!editable;label.append(title,input);form.append(label);
     if(editable){inputs.set(key,input);initial.set(key,input.value)}return input;
   }
   const supplier=field("contato","Fornecedor","text",data.contato?.nome||row.contato?.nome);supplier.parentElement.style.gridColumn="span 2";
   const amount=field("valor","Valor (R$)","number",edit?.data.valor??data.valor,true);amount.step="0.01";amount.min="0.01";amount.required=true;
   const bankNote=document.createElement("aside");bankNote.className="full";bankNote.hidden=true;bankNote.style.cssText="background:#def3fb;color:#096887;border-radius:10px;padding:15px 20px;white-space:pre-line";form.append(bankNote);
   const contactId=data.contato?.id??row.contato?.id;
   if(contactId)geBlingJson("consulta/contatos/"+encodeURIComponent(contactId)).then(({data:contact})=>{
     const details=contact?.informacoesContato;
     if(typeof details==="string"&&details.trim()){bankNote.textContent="ⓘ   "+details.trim();bankNote.hidden=false}
   }).catch(()=>{bankNote.textContent="Informações do favorecido indisponíveis para consulta.";bankNote.hidden=false});
   for(const [key,title] of [["dataEmissao","Emissão"],["competencia","Competência"],["vencimento","Vencimento"]])field(key,title,"date",edit?.data[key]??data[key],key==="vencimento");
   const history=field("historico","Histórico","textarea",edit?.data.historico??data.historico,true);history.parentElement.className="full";history.rows=4;history.maxLength=2000;const counter=document.createElement("small");const count=()=>counter.textContent=history.value.length+" de 2.000 caracteres";history.addEventListener("input",count);count();history.parentElement.append(counter);
   const nav=document.createElement("nav");form.append(nav);const panels=[];
   function tab(title){const panel=document.createElement("section");panel.className="full";panel.style.cssText="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:12px";const button=payButton(title,()=>{for(const [p,b] of panels){p.hidden=p!==panel;b.setAttribute("aria-pressed",String(p===panel))}});nav.append(button);form.append(panel);panels.push([panel,button]);return panel}
   const payment=tab("Pagamento"),occurrence=tab("Ocorrência"),attachments=tab("Anexos");panels[0][1].click();
   for(const [key,title,group] of [["formaPagamento","Forma de pagamento","formas"],["portador","Conta financeira","portadores"],["categoria","Categoria","categorias"]]){
     const value=edit?.data[key]??data[key]?.id??"";
     const input=field(key,title,"select",value,true);payment.append(input.parentElement);
     if(edit){(async()=>{try{let page=1,result;do{result=await geBlingJson("consulta/"+group+"?limite=100&pagina="+page++);for(const item of result.data){if(String(item.id)===String(value))input.options[0].textContent=item.descricao||item.nome||String(value);else input.append(new Option(item.descricao||item.nome||String(item.id),item.id))}}while(result.hasMore&&dialog.open)}catch(e){input.title=e.message}})()}
   }
   payment.append(field("numeroDocumento","Número do documento","text",edit?.data.numeroDocumento??data.numeroDocumento,true).parentElement);
   const kind=data.ocorrencia?.tipo;
   const occ=field("ocorrencia","Ocorrência","text",Number(kind)===1?"Única":data.ocorrencia?.descricao??(kind==null?"Não informada":String(kind)));occurrence.append(occ.parentElement);
   for(const [key,title] of [["juros","Juros mensal (%)"],["multa","Multa (%)"]]){
     const rate=data[key]?.percentual??data[key+"Percentual"];payment.append(field(key,title,"text",rate==null?"—":Number(rate).toLocaleString("pt-BR",{minimumFractionDigits:2})).parentElement)
   }
   const totals=document.createElement("section");totals.className="full";totals.style.cssText="display:flex;flex-wrap:wrap;gap:18px;justify-content:space-between;background:#f8fafb;border:1px solid #e2e6e8;border-radius:8px;padding:18px";
   const currency=n=>n==null||!Number.isFinite(Number(n))?"—":Number(n).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
   for(const [title,val] of [["Vencimento original",(data.vencimentoOriginal||data.vencimento||"").slice(0,10).split("-").reverse().join("/")],["Valor original",currency(data.valorOriginal??data.valor)],["Juros",currency(data.valorJuros??data.juros?.valor)],["Multa",currency(data.valorMulta??data.multa?.valor)],["Valor total",currency(data.valorTotal)]]){
     const item=document.createElement("div"),label=document.createElement("strong");label.textContent=title;item.append(label,document.createElement("br"),val);totals.append(item)
   }
   form.append(totals);
   const files=data.anexos??data.attachments;let shown=0;
   for(const item of Array.isArray(files)?files:[]){const line=document.createElement("div"),name=item?.nome||item?.nomeArquivo||"Documento";let url;try{url=new URL(item?.url??item?.link??item)}catch{}if(url?.protocol==="https:"){const link=document.createElement("a");link.href=url.href;link.target="_blank";link.rel="noopener noreferrer";link.textContent=name;line.append(link)}else line.textContent=name;attachments.append(line);shown++}
   if(!shown)attachments.textContent=payClip(row)?"Há indicação de anexo neste lançamento. O ERP não forneceu o arquivo para abertura.":"O ERP não retornou anexos para este lançamento.";
   const filePath=path+"/arquivos",localFiles=document.createElement("div"),fileNote=document.createElement("small");attachments.append(localFiles,fileNote);
   function addFile(file){const line=document.createElement("div"),link=document.createElement("a");line.style.cssText="display:flex;align-items:center;justify-content:space-between;background:#eef0f1;padding:12px;overflow-wrap:anywhere";link.href="/colaborador/api/bling/"+filePath+"/"+encodeURIComponent(file.id);link.textContent=file.nome;line.append(link);localFiles.append(line);
     if(geCan("financeiro.editar")&&geCan("financeiro.excluir"))line.append(payButton("Excluir",async()=>{if(!confirm("Excluir este anexo do portal?"))return;try{await geBlingJson(filePath+"/"+file.id,{method:"DELETE"});line.remove()}catch(e){fileNote.textContent=e.message}}))}
   geBlingJson(filePath).then(r=>r.data.forEach(addFile)).catch(e=>fileNote.textContent=e.message);
   if(geCan("financeiro.editar")){
     const input=document.createElement("input"),drop=payButton("Solte seus arquivos aqui ou clique para adicionar",()=>input.click());input.type="file";input.hidden=true;input.multiple=true;drop.style.cssText="border:2px dashed #999;padding:25px;color:#536471";attachments.append(input,drop);
     async function upload(files){if(drop.disabled)return;drop.disabled=true;try{for(const file of files){const payload=new FormData();payload.append("arquivo",file);const response=await fetch("/colaborador/api/bling/"+filePath,{method:"POST",headers:{"X-Portal":"1"},body:payload});const result=await response.json();if(!response.ok)throw Error(result.erro||"Falha no envio.");addFile(result)}fileNote.textContent="Anexo salvo no portal."}catch(e){fileNote.textContent=e.message}finally{input.value="";drop.disabled=false}}
     input.onchange=()=>upload(Array.from(input.files));drop.ondragover=e=>e.preventDefault();drop.ondrop=e=>{e.preventDefault();upload(Array.from(e.dataTransfer.files))};
   }
   note.textContent=reason||"";if(!edit)return;
   let busy=false;
   async function save(settle){
     if(busy||!form.reportValidity())return;
     busy=true;const buttons=[...footer.querySelectorAll("button"),close];buttons.forEach(b=>b.disabled=true);
     const block=e=>e.preventDefault();dialog.addEventListener("cancel",block);
     try{
       const changes={};for(const [key,input] of inputs)if(input.value!==initial.get(key))changes[key]=key==="valor"?Number(input.value):input.value;
       if(Object.keys(changes).length){await geBlingJson(path,{method:"PUT",body:{revision:edit.revision,changes}});for(const [key,input] of inputs)initial.set(key,input.value)}
       if(settle){const fresh=await geBlingJson("consulta/pagar/"+row.id);dialog.close();geSettleFinance("pagar",fresh.data,"total")}else dialog.close();
       if(geResource==="pagar")geLoad("pagar",1,true);
     }catch(e){note.textContent=e.message}finally{busy=false;buttons.forEach(b=>b.disabled=false);dialog.removeEventListener("cancel",block)}
   }
   if(geCan("financeiro.baixar")&&geCanSettle(row))footer.append(payButton("Salvar e dar baixa",()=>save(true)));
   footer.append(payButton("Salvar",()=>save(false)));form.onsubmit=e=>{e.preventDefault();save(false)};
 }catch(e){note.textContent=e.message}
}
function payClip(row){
 const reported=row.numAttachments??row.numattachments??row.quantidadeAnexos;
 const files=row.anexos??row.attachments;
 const live=reported!=null&&/^\d+$/.test(String(reported))?Number(reported):Array.isArray(files)?files.length:null;
 const count=live??payImportedClips[row.id];
 if(!(count>0))return null;
 const icon=payIcon("paperclip"),title=document.createElementNS(icon.namespaceURI,"title");
 title.textContent=count+(count===1?" arquivo em anexo":" arquivos em anexo")+(live===null?" (exportação de 04/12/2026)":"");
 icon.prepend(title);icon.removeAttribute("aria-hidden");icon.setAttribute("role","img");icon.setAttribute("aria-label",title.textContent);
 icon.style.cssText="width:14px;height:14px;vertical-align:middle;margin-inline-start:4px;color:#495663";return icon;
}
function payIcon(name){
 const paths={
   paperclip:"M21 11l-9 9a6 6 0 0 1-8.5-8.5l10-10a4 4 0 0 1 5.7 5.7l-10 10a2 2 0 0 1-2.8-2.8l9-9",
   print:"M6 8V3h12v5 M6 17H3v-7h18v7h-3 M6 14h12v7H6z M17 11h1",
   trash:"M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 9v9 M14 9v9",
   list:"M8 5h13 M8 12h13 M8 19h13 M3 5h1 M3 12h1 M3 19h1",
   switches:"M5 3h14a3 3 0 0 1 0 6H5a3 3 0 0 1 0-6z M5 15h14a3 3 0 0 1 0 6H5a3 3 0 0 1 0-6z M6 5v2 M18 17v2",
   calendar:"M3 5h18v16H3z M3 10h18 M7 2v5 M17 2v5 M7 14h2 M12 14h2 M7 17h2",
   check:"M3 12l6 6L21 5",bookmark:"M6 3h12v18l-6-4-6 4z"
 };
 const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");
 for(const [key,value] of Object.entries({viewBox:"0 0 24 24",width:18,height:18,fill:"none",stroke:"currentColor","stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"}))svg.setAttribute(key,value);
 path.setAttribute("d",paths[name]);svg.append(path);return svg;
}
function payPeriod(root){
 const start=root.querySelector("#ge-from"),end=root.querySelector("#ge-to");
 const {dialog,body}=geWorkDialog("Período de vencimento");
 const form=document.createElement("form");
 const fields=[start,end].map((source,i)=>{const l=document.createElement("label"),input=document.createElement("input");input.type="date";input.required=true;input.value=source.value;l.textContent=i?"Até":"De";l.append(input);form.append(l);return input;});
 fields[0].oninput=()=>fields[1].min=fields[0].value;fields[0].oninput();
 const submit=document.createElement("button");submit.textContent="Aplicar período";form.append(submit);body.append(form);
 form.onsubmit=e=>{e.preventDefault();start.value=fields[0].value;end.value=fields[1].value;dialog.close();root.querySelector("[data-ge-action=period]").click();};
}
function payManage(recurring){
 const {body,note}=geWorkDialog(recurring?"Gerenciar contas recorrentes":"Gerenciar pagamentos");
 const rows=geRows.filter(r=>!recurring||Number(r.ocorrencia?.tipo)>1);
 note.textContent=rows.length?"Contas do período consultado.":"Nenhuma conta identificada no período consultado.";
 for(const r of rows){const line=document.createElement("p");line.append(payButton([r.numeroDocumento,r.contato?.nome,r.historico,r.vencimento].filter(Boolean).join(" · ")||String(r.id),()=>geDetail("pagar",r.id)));
 if(geCan("financeiro.baixar")&&geCanSettle(r))line.append(payButton("Registrar baixa",()=>geSettleFinance("pagar",r)));body.append(line);}
}

function mountPaySearch(root) {
 const input=root.querySelector("#ge-filter");
 if(input.closest(".pay-search"))return;
 const box=document.createElement("span"), list=document.createElement("div");
 box.className="pay-search";
 input.before(box);box.append(input);
 list.className="pay-suggestions";list.hidden=true;
 let selected=null, generation=0;
 function closeList(){generation++;list.hidden=true;}
 function choice(contact){
   const pick=payButton("",()=>{
     selected=String(contact.id);input.value=contact.nome;
     closeList();geSelected.clear();lookup();
   });
   const name=document.createElement("strong"),meta=document.createElement("small");
   name.textContent=contact.nome;
   meta.textContent=[contact.numeroDocumento,contact.situacao==="A"?"Ativo":contact.situacao==="I"?"Inativo":"", "Cadastro "+contact.id].filter(Boolean).join(" · ");
   pick.append(name,meta);return pick;
 }
 async function suggest(page=1){
   const seq=++generation, term=input.value.trim();
   if(!term){closeList();return;}
   list.hidden=false;
   if(page===1)list.textContent="Buscando cadastros…";
   try{
     const result=await geBlingJson("financeiro/pagar/sugestoes?"+new URLSearchParams({pesquisa:term,pagina:page}));
     if(seq!==generation||!box.isConnected)return;
     if(page===1){
       list.replaceChildren();
     }
     list.querySelector(".pay-more")?.remove();
     list.append(...result.data.map(choice));
     if(result.hasMore){const more=payButton("Mostrar mais",()=>suggest(page+1));more.className="pay-more";list.append(more);}
     if(!list.childElementCount)list.textContent="Nenhum cadastro encontrado.";
   }catch(error){if(seq===generation){list.querySelector(".pay-more")?.remove();const retry=payButton("Tentar novamente",()=>suggest(page));retry.className="pay-more";if(page===1)list.replaceChildren();list.append(document.createTextNode(error.message+" "),retry);}}
 }
 const outside=e=>{if(!box.contains(e.target))closeList();};
 document.addEventListener("pointerdown",outside);
 const matches=new Map();let timer,version=0;
 box.matchesContact=row=>matches.has(String(row.contato?.id??row.contato));
 let remote=null;
 const context=()=>JSON.stringify([input.value.trim(),root.querySelector("#ge-from").value,root.querySelector("#ge-to").value,root.querySelector("#ge-state-filter").value]);
 box.searchRows=rows=>{
   if(selected)rows=rows.filter(row=>String(row.contato?.id??row.contato)===selected);
   if(!remote||remote.key!==context())return rows;
   const joined=new Map(rows.map(row=>[String(row.id),row]));
   for(const row of remote.rows){
     const previous=joined.get(String(row.id));
     joined.set(String(row.id),{...previous,...row});
   }
   return [...joined.values()].sort((a,b)=>String(a.vencimento).localeCompare(String(b.vencimento)));
 };
 const current=token=>version===token&&box.isConnected&&geResource==="pagar";
 async function lookup(refresh=false){
   clearTimeout(timer);
   const token=++version,term=input.value.trim();
   matches.clear();
   remote=null;
   const state=root.querySelector("#ge-state-filter").value;
   const paid=state==="2"&&term.length>=2;
   if(refresh&&!paid)geLoad("pagar",1,true);
   if(!term)return;
   try{
     if(paid){
       const key=context();
       const params=new URLSearchParams({termo:term,from:root.querySelector("#ge-from").value,to:root.querySelector("#ge-to").value});
       if(selected)params.set("idContato",selected);
       const result=await geBlingJson("financeiro/pagar/pesquisa?"+params);
       if(!current(token)||key!==context())return;
       for(const contact of result.contatos)matches.set(String(contact.id),contact);
       remote={key,rows:result.data};
     }else{
     let page=1,result;
     do{
       result=await geBlingJson("consulta/contatos?"+new URLSearchParams({pesquisa:term,pagina:page,limite:100}));
       if(!current(token))return;
       for(const contact of result.data||[]){
         if(contact.id!=null)matches.set(String(contact.id),contact);
       }
       page++;
     }while(result.hasMore&&result.data?.length);
     }
     
     geDraw();
   }catch(error){if(current(token))root.querySelector("#ge-message").textContent=error.message||"Falha ao pesquisar contatos.";}
 }
 const button=payButton("",()=>lookup(true));
 button.setAttribute("aria-label","Pesquisar contas a pagar");button.title="Pesquisar contas a pagar";
 button.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg>';
 const typing=()=>{version++;generation++;selected=null;remote=null;matches.clear();clearTimeout(timer);if(!input.value.trim()){closeList();return;}timer=setTimeout(()=>suggest(),250);};
 const submit=e=>{if(e.key==="Escape")closeList();if(e.key==="ArrowDown"&&!list.hidden){e.preventDefault();list.querySelector("button")?.focus();}if(e.key==="Enter"){e.preventDefault();closeList();lookup(true);}};
 input.addEventListener("input",typing);input.addEventListener("keydown",submit);
 box.runSearch=()=>lookup(false);
 box.append(button,list);
 box.cleanup=()=>{version++;closeList();document.removeEventListener("pointerdown",outside);clearTimeout(timer);input.removeEventListener("input",typing);input.removeEventListener("keydown",submit);input.removeAttribute("list");box.replaceWith(input);};
}
function payPanel(root){
 const active=geResource==="pagar";
 root.classList.toggle("ge-payables",active);
 const existing=root.querySelector(".pay-filter");
 if(!active){root.querySelector(".pay-search")?.cleanup();root.querySelector(".pay-period")?.remove();existing?.remove();root.querySelector(".pay-account")?.remove();root.querySelector(".pay-toggle")?.remove();return;}
 let period=root.querySelector(".pay-period");
 if(!period){period=payButton("",()=>payPeriod(root));period.className="pay-period";root.querySelector("#ge-filter").after(period);}
 mountPaySearch(root);
 const fmt=id=>root.querySelector(id).value.split("-").reverse().join("/");
 period.replaceChildren(payIcon("calendar"),document.createTextNode(fmt("#ge-from")+" até "+fmt("#ge-to")));
 if(existing)return;
 const panel=document.createElement("form");panel.className="pay-filter";
 const bar=root.querySelector(".ge-toolbar");
 const toggle=payButton("☷ Filtrar",()=>{panel.hidden=!panel.hidden;toggle.setAttribute("aria-expanded",String(!panel.hidden));});
 toggle.className="pay-toggle";toggle.setAttribute("aria-expanded","true");bar.prepend(toggle);
 const heading=document.createElement("h3");heading.textContent="Filtrar";panel.append(heading);
 const closeFilters=payButton("×",()=>toggle.click());closeFilters.setAttribute("aria-label","Fechar filtros");heading.append(closeFilters);
 const accounts=document.createElement("select");accounts.className="pay-account";accounts.setAttribute("aria-label","Conta financeira");
 root.querySelector("#ge-title").after(accounts);
 panel.refreshAccounts=()=>{accounts.replaceChildren(new Option("Todas as contas financeiras",""),...Array.from(payRefs.portadores.values(),r=>new Option(r.descricao||r.nome||String(r.id),String(r.id))));accounts.value=payAccount;};
 panel.refreshAccounts();accounts.onchange=()=>{payAccount=accounts.value;geSelected.clear();geDraw();};
 const fields={};
 for(const [key,title] of [["state","Opção"],["categoria","Categoria"],["tipoPagamento","Tipo de pagamento"],["formaPagamento","Forma de pagamento"],["valor","Valor"],["numeroDocumento","Nº documento"]]){
   const label=document.createElement("label");label.textContent=title;
   const list=!["valor","numeroDocumento"].includes(key);
   const input=document.createElement(list?"select":"input");fields[key]=input;
   if(key==="state"){for(const op of root.querySelector("#ge-state-filter").options)input.append(op.cloneNode(true));input.value=root.querySelector("#ge-state-filter").value;}
   else if(list){input.append(new Option("Todas",""));const sync=()=>{const old=input.value||payFilters[key]||"";const vals=[...new Set(geRows.map(r=>payValue(r,key)).filter(Boolean))].sort();input.replaceChildren(new Option(key==="categoria"?"Todas categorias":"Todas",""),...vals.map(v=>new Option(v,v)));input.value=old;};sync();input.onfocus=sync;}
   else{input.type=key==="valor"?"number":"text";if(key==="valor")input.step="0.01";input.value=payFilters[key]||"";}
   label.append(input);panel.append(label);
 }
 const apply=document.createElement("button");apply.textContent="Filtrar";apply.type="submit";
 panel.append(apply,payButton("Limpar filtros",()=>{panel.reset();fields.state.value="all";panel.requestSubmit();}));
 panel.onsubmit=e=>{e.preventDefault();root.querySelector("#ge-state-filter").value=fields.state.value;payFilters=Object.fromEntries(Object.entries(fields).filter(([k])=>k!=="state").map(([k,i])=>[k,i.value]));geSelected.clear();geDraw();root.querySelector(".pay-search")?.runSearch();};
 root.querySelector(".ge-workspace").prepend(panel);void loadPayReferences(panel);
}
async function payCategory(rows){
 const {body,note,close}=geWorkDialog("Alterar categorias");
 const pick=document.createElement("select");pick.append(new Option("Selecione uma categoria",""));body.append(pick);
 try{const list=await geBlingJson("consulta/categorias?limite=100");for(const c of list.data)pick.append(new Option(c.descricao||c.nome||String(c.id),String(c.id)));}catch(e){note.textContent=e.message;return;}
 const apply=payButton("Aplicar às contas selecionadas",async()=>{
   if(!pick.value||!confirm("Alterar a categoria de "+rows.length+" conta(s)?"))return;
   apply.disabled=pick.disabled=close.disabled=true;let done=0;
   try{for(const row of rows){const path="financeiro/pagar/"+row.id;const {revision}=await geBlingJson(path+"/editar");await geBlingJson(path,{method:"PUT",body:{revision,changes:{categoria:pick.value}}});done++;}note.textContent=done+" conta(s) atualizada(s).";}
   catch(e){note.textContent=done+" de "+rows.length+" atualizadas. "+e.message;}
   finally{close.disabled=false;if(geResource==="pagar")geLoad("pagar",1);}
 });body.append(apply);
}
async function payReceipts(rows){
 const {dialog,body,note}=geWorkDialog("Gerar recibos");let count=0;
 for(const row of rows){if(!dialog.open)return;
   try{const {data}=await geBlingJson("consulta/pagar/"+row.id);for(const b of data.borderos||[]){const id=b.id??b;body.append(payButton("Documento "+(row.numeroDocumento||row.id)+" · Baixa "+id,()=>gePaymentDetails("pagar",row.id,id,dialog)));count++;}}
   catch(e){body.append(document.createTextNode("Conta "+row.id+": "+e.message));}
 }note.textContent=count?"Selecione a baixa para conferir e imprimir o recibo.":"Nenhuma baixa confirmada disponível para impressão.";
}
function payColumnPicker(){
 const {body}=geWorkDialog("Colunas visíveis");
 for(const [key,title] of Object.entries(payColumns)){const l=document.createElement("label"),cb=document.createElement("input");cb.type="checkbox";cb.checked=!payHidden.has(key);cb.onchange=()=>{if(cb.checked)payHidden.delete(key);else payHidden.add(key);geDraw();};l.append(cb,document.createTextNode(title));body.append(l);}
}

function geDraw(){
 const root=geRoot;if(!root?.isConnected)return;
 const report=geSalesReport(geResource);root.querySelector("#ge-report-dates").hidden=!report;
 const term=root.querySelector("#ge-filter").value.toLocaleLowerCase("pt-BR");
 const createButton = root.querySelector("[data-ge-action=catalog-add]");
 const searchButton = root.querySelector("[data-ge-action=catalog-search]");
 createButton.hidden = !geCan("cadastros.criar") || !["contatos","produtos"].includes(geResource);
 searchButton.hidden = !["contatos","fornecedores","produtos"].includes(geResource);
 createButton.textContent = geResource === "produtos" ? "+ Incluir produto ou serviço" : "+ Incluir contato";
 const order = geIsOrder(geResource);
 const orderButton = root.querySelector("[data-ge-action=order-add]");
 orderButton.hidden = !order || !geCan(geResource === "vendas" ? "vendas.criar" : "estoque.criar");
 orderButton.textContent = geResource === "vendas" ? "+ Incluir pedido de venda" : "+ Incluir pedido de compra";
 root.querySelector("#ge-order-filters").hidden = !order;
 const out=root.querySelector("#ge-results");const scrollTop=out.scrollTop,scrollLeft=out.scrollLeft;out.replaceChildren();
 payPanel(root);const financeFilter=["pagar","receber"].includes(geResource);root.querySelector("#ge-dates").hidden=!financeFilter;const from=root.querySelector("#ge-from").value,to=root.querySelector("#ge-to").value;const stateFilter=root.querySelector("#ge-state-filter").value;const nf=["notas","notasEntrada","nfce","nfse"].includes(geResource),nfFilters=root.querySelector("#ge-nfe-filters");nfFilters.hidden=!nf;const nfState=root.querySelector("#ge-nfe-state"),previous=nfState.value;const states=[...new Set(geRows.map(x=>String(x.situacao?.id??x.situacao??"")).filter(Boolean))];nfState.replaceChildren(new Option("Todas",""),...states.map(v=>new Option(v,v)));nfState.value=states.includes(previous)?previous:"";const nfFrom=root.querySelector("#ge-nfe-from").value,nfTo=root.querySelector("#ge-nfe-to").value;const displayRows=geResource==="pagar"?root.querySelector(".pay-search").searchRows(geRows):geRows;const rows=displayRows.filter(x=>geResource!=="pagar"||payMatches(x)).filter(x=>!nf||((!nfFrom||String(x.dataEmissao??"").slice(0,10)>=nfFrom)&&(!nfTo||String(x.dataEmissao??"").slice(0,10)<=nfTo)&&(!nfState.value||String(x.situacao?.id??x.situacao??"")===nfState.value))).filter(x=>(JSON.stringify(x).toLocaleLowerCase("pt-BR").includes(term.trim())||(geResource==="pagar"&&root.querySelector(".pay-search")?.matchesContact(x)))&&(!financeFilter||stateFilter==="all"||(stateFilter==="open"?geOpenFinance(x):Number(x.situacao?.id??x.situacao)===Number(stateFilter)))&&(!financeFilter||((!from||String(x.vencimento||"")>=from)&&(!to||String(x.vencimento||"")<=to))));
 const labels={id:geResource==="funcionarios"?"Cadastro":"ID ERP",periodo:"Período",pedidos:"Pedidos",lancamentos:"Lançamentos",creditos:"Créditos",debitos:"Débitos",movimentoLiquido:"Movimento líquido",incompletos:"Valores incompletos",semValor:"Pedidos sem valor informado",debCred:"Crédito / débito",contaFinanceira:"Conta financeira",saldoFisicoTotal:"Saldo físico",saldoVirtualTotal:"Saldo virtual",depositos:"Depósitos",dataPrevisaoInicio:"Início previsto",dataPrevisaoFinal:"Fim previsto",nome:"Nome / razão social",numeroDocumento:"CPF / CNPJ",situacao:"Situação",codigo:"Código",preco:"Preço",numero:"Número",data:"Data",valor:"Valor",total:"Total",contato:"Contato",fornecedor:"Fornecedor"};
 const finance=["pagar","receber"].includes(geResource);root.classList.toggle("ge-finance",finance);for(const b of root.querySelectorAll("[data-ge-action=prev],[data-ge-action=next]"))b.hidden=finance||report;
 root.querySelector("[data-ge-action=prev]").disabled=gePage<=1;
 root.querySelector("[data-ge-action=next]").disabled=!geHasMore;
 const summary=root.querySelector("#ge-summary");summary.hidden=!finance&&!nf;summary.replaceChildren();if(nf){const heading=document.createElement("h4");heading.textContent="Notas fiscais";const count=document.createElement("p");count.textContent=rows.length+" registros exibidos nesta página";const total=document.createElement("strong");const values=rows.map(r=>r.valorNota??r.valor);total.textContent=values.length&&values.every(v=>v!=null&&v!==""&&Number.isFinite(Number(v)))?values.reduce((a,b)=>a+Number(b),0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"Total indisponível";const note=document.createElement("p");note.textContent="Total dos registros filtrados nesta página.";const refresh=document.createElement("button");refresh.type="button";refresh.className="ge-detail-button";refresh.textContent="Atualizar notas";refresh.onclick=()=>geLoad(geResource,gePage);summary.append(heading,count,total,note,refresh);}
 if(finance){const include=document.createElement("button");include.type="button";include.className="ge-detail-button";include.textContent="+ Incluir conta";include.style.cssText="background:#25884b;color:white;border:0;width:100%;padding:9px;font-weight:600;margin-bottom:10px";include.onclick=()=>geCreateFinance(geResource);if(geCan("financeiro.incluir"))summary.append(include);const batch=document.createElement("button");batch.type="button";batch.textContent="Baixar selecionados";const chosen=(geResource==="pagar"?geRows:rows).filter(r=>geSelected.has(String(r.id)));batch.disabled=!geComplete||!chosen.length||chosen.some(r=>!geCanSettle(r));batch.onclick=()=>geBatchSettle(geResource,chosen);if(geCan("financeiro.baixar"))summary.append(batch);if(geResource==="pagar"){for(const [name,permission,run] of [["Alterar categorias","financeiro.editar",payCategory],["Gerar recibos","financeiro.exportar",payReceipts]]){if(!geCan(permission))continue;const button=payButton(name,()=>run(chosen));button.disabled=!geComplete||!chosen.length;summary.append(button);}}const heading=document.createElement("h4");heading.textContent="Informações";summary.append(heading);const count=document.createElement("p");count.textContent=geComplete?rows.length+" registros exibidos":"Sincronizando registros…";summary.append(count);const amounts=rows.map(r=>stateFilter==="open"?r.saldo:r.valor).filter(v=>v!=null&&v!==""&&Number.isFinite(Number(v)));const total=document.createElement("strong");total.textContent=amounts.length===rows.length&&rows.length?amounts.reduce((a,b)=>a+Number(b),0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):geComplete&&rows.length===0?"R$ 0,00":"—";total.style.cssText="display:block;font-size:18px;white-space:nowrap;margin:4px 0";summary.append(total);const note=document.createElement("p");note.textContent=geComplete?(stateFilter==="open"?"Saldo em aberto dos registros filtrados.":"Valor original dos registros filtrados."):"Aguardando sincronização completa.";summary.append(note);const selection=document.createElement("p");selection.id="ge-selection-count";selection.textContent="Selecionados: "+chosen.length;
 if(geResource==="pagar"&&chosen.length){
   const list=document.createElement("ul");for(const r of chosen){const item=document.createElement("li");item.textContent=[r.contato?.nome,r.numeroDocumento].filter(Boolean).join(" · ")||r.historico||"Título selecionado";list.append(item);}
   selection.append(list,payButton("Limpar seleção",()=>{geSelected.clear();geDraw();}));
 }summary.append(selection);const exportBtn=document.createElement("button");exportBtn.type="button";exportBtn.className="ge-detail-button";exportBtn.textContent="Exportar selecionados (CSV)";exportBtn.disabled=!geComplete;exportBtn.onclick=()=>geExport(rows.filter(r=>geSelected.has(String(r.id))));if(geCan("financeiro.exportar"))summary.append(exportBtn);const printBtn=document.createElement("button");printBtn.type="button";printBtn.textContent=geResource==="pagar"?"Imprimir agrupado por fornecedor":"Imprimir agrupado por cliente";printBtn.disabled=!geComplete||!rows.length;printBtn.onclick=()=>gePrintGrouped(rows.filter(r=>!geSelected.size||geSelected.has(String(r.id))),geResource);if(geCan("financeiro.exportar"))summary.append(printBtn);const reconcile=document.createElement("button");reconcile.type="button";reconcile.className="ge-detail-button";reconcile.textContent="Exportar conciliação do período";reconcile.style.cssText="width:100%;margin-top:8px";reconcile.disabled=!geComplete;reconcile.onclick=()=>geExport(null,"conciliacao");if(geCan("financeiro.exportar"))summary.append(reconcile);
 const compare=document.createElement("button");compare.type="button";compare.textContent="Comparar com o ERP agora";compare.disabled=!geComplete;
 compare.onclick=()=>geCompareFinance(geResource,from,to);summary.append(compare);
 const toolsTitle=document.createElement("h4");toolsTitle.textContent="Ferramentas de apoio";summary.append(toolsTitle);for(const [label,resource] of [["Contas financeiras","portadores"],["Gerenciar categorias (consulta)","categorias"],["Formas de pagamento","formas"]]){const link=document.createElement("button");link.type="button";link.className="ge-detail-button";link.textContent=label;link.style.cssText="display:block;width:100%;margin-top:5px;text-align:left";link.onclick=()=>geLoad(resource,1);summary.append(link)}}
 Object.assign(labels,{historico:"Histórico",vencimento:"Vencimento",formaPagamento:"Forma de pagamento",numeroDocumento:"Nº documento",saldo:"Saldo",numeroIdentificacao:"Nº identificação",contato:geResource==="pagar"?"Fornecedor":"Cliente"});
 Object.assign(labels,{dataEmissao:"Emissão",valorNota:"Valor da nota",chaveAcesso:"Chave de acesso"});
 if(geResource==="pagar")Object.assign(labels,payColumns);const keys=geResource==="pagar"?Object.keys(payColumns).filter(k=>!payHidden.has(k)):["categorias","portadores","formas"].includes(geResource)?["id","descricao","nome","tipo","situacao"]:nf?["numero","dataEmissao","contato","situacao",geResource==="nfse"?"valor":"valorNota"]:finance?["contato","historico","formaPagamento","numeroIdentificacao","numeroDocumento","vencimento","valor","saldo","situacao"]:geResource==="contatos"?["id","nome","numeroDocumento","situacao"]:geResource==="produtos"?["id","nome","codigo","preco","situacao"]:geExtraColumns[geResource]??["numero","data","contato","valor","total","situacao","id"];
 const table=document.createElement("table");table.className="ge-data-table";if(finance)table.style.fontSize="12px";const head=table.createTHead().insertRow();if(finance){const th=document.createElement("th");const all=document.createElement("input");all.type="checkbox";all.setAttribute("aria-label","Selecionar todos os registros exibidos");all.checked=rows.length>0&&rows.every(r=>geSelected.has(String(r.id)));all.onchange=()=>{for(const r of rows){if(all.checked)geSelected.add(String(r.id));else geSelected.delete(String(r.id))}geDraw()};th.append(all);head.append(th)}for(const k of keys){const th=document.createElement("th");th.textContent=labels[k]||k;if(geResource==="pagar")th.dataset.payColumn=k;if(["preco","valor","total","saldo","valorNota"].includes(k))th.className="ge-money";head.append(th)}
 const canOpen=!report&&!["funcionarios","estoques"].includes(geResource);
 const actionHead=document.createElement("th");actionHead.textContent=geResource==="pagar"?"":"Detalhes";if(geResource==="pagar")actionHead.setAttribute("aria-label","Ações do documento");if(canOpen)head.append(actionHead);const body=table.createTBody();for(const row of rows){const tr=body.insertRow();if(finance){const cb=document.createElement("input");cb.type="checkbox";cb.checked=geSelected.has(String(row.id));cb.setAttribute("aria-label","Selecionar "+([row.contato?.nome,row.numeroDocumento].filter(Boolean).join(" · ")||"lançamento "+row.id));if(geResource==="pagar"&&cb.checked)tr.classList.add("pay-selected");cb.onchange=()=>{if(cb.checked)geSelected.add(String(row.id));else geSelected.delete(String(row.id));geDraw()};tr.insertCell().append(cb)}for(const k of keys){const v=row[k];const cell=tr.insertCell();if(geResource==="pagar"){cell.dataset.payColumn=k;cell.dataset.label=labels[k]||k;}if(geResource==="pagar"&&k==="contato"&&row.id){const name=row.contato?.nome||payValue(row,"contato")||"Ver lançamento";const link=payButton(name,()=>payAccountDrawer(row,tr.querySelector(".ge-state")));link.style.cssText="font:inherit;text-align:left;color:inherit;background:none;border:0;padding:0;cursor:pointer";link.title="Abrir conta a pagar";cell.append(link);continue;}if(geResource==="pagar"&&k==="categoria"){cell.textContent=payCategoryName(v);continue;}if(geResource==="pagar"&&k==="desconto"){cell.textContent=Number(v?.valor??v??0).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});continue;}if(geResource==="pagar"&&k==="formaPagamento"){const name=payValue(row,k),bank=payRefLabel(row.portador,payRefs.portadores);cell.textContent=(/c6/i.test(bank)&&!/c6/i.test(name)?"C6  ":"")+name;continue;}if(finance)cell.style.padding="5px 7px";if(["preco","valor","total","saldo","valorNota"].includes(k)){cell.className="ge-money";cell.textContent=v!=null&&v!==""&&Number.isFinite(Number(v))?Number(v).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"—"}else if(["data","vencimento","dataEmissao","competencia"].includes(k)&&typeof v==="string"&&/^\d{4}-\d{2}-\d{2}/.test(v)){cell.textContent=v.slice(0,10).split("-").reverse().join("/")}else if(k==="situacao"&&finance){const st=Number(v?.id??v),today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());const overdue=row.vencimento&&row.vencimento<today;const label=st===1?(overdue?"Atrasada":row.vencimento===today?"Vence hoje":"Em aberto"):st===2?(geResource==="pagar"?"Paga":"Recebida"):st===3?"Parcial":st===4?"Devolvida":st===5?"Cancelada":st===6?"Devolvida parcialmente":st===7?"Confirmada":String(v??"—");const pill=document.createElement("span");pill.className="ge-state "+(st===2?"paid":st===1&&overdue?"late":st===1||st===3?"open":"neutral");pill.textContent=label;cell.append(pill);if(geResource==='pagar'){const clip=payClip(row);if(clip)cell.append(clip)}}else if(k==="situacao"){cell.textContent=v==="A"?"Ativo":v==="I"?"Inativo":v==null?"—":typeof v==="object"?String(v.nome??v.id??"—"):String(v)}else if(finance&&["contato","formaPagamento"].includes(k)){cell.textContent=v?.nome??v?.descricao??(v?.id||Number(v)>0?(row._geDone?"Não identificado":"Carregando…"):"—")}else cell.textContent=geDescribeValue(v)}const btn=document.createElement("button");btn.type="button";btn.textContent=finance?"⋮":"Abrir";btn.setAttribute("aria-label","Abrir detalhes do registro");btn.className="ge-detail-button";btn.addEventListener("click",()=>geDetail(geResource,row.id));if(!canOpen)continue;const actions=tr.insertCell();let menu;if(geResource==="pagar"){menu=document.createElement("details");menu.className="pay-menu";const trigger=document.createElement("summary");trigger.textContent="⋮";trigger.setAttribute("aria-label","Ações do documento");menu.append(trigger);actions.append(menu);btn.textContent="Ver detalhes";menu.append(btn);if(geCan("financeiro.incluir"))menu.append(payButton("Clonar",()=>geCreateFinance("pagar",row)));}else if(row.id)actions.append(btn);if(finance&&geCanSettle(row)){const settle=document.createElement("button");settle.type="button";settle.className="ge-detail-button";settle.textContent="Baixar";const resource=geResource;settle.onclick=()=>geSettleFinance(resource,row);if(geCan("financeiro.baixar")){if(menu){settle.textContent="Baixa total do pagamento";settle.onclick=()=>geSettleFinance(resource,row,"total");menu.append(settle);if(Number(row.saldo)>0.01)menu.append(payButton("Baixa parcial do pagamento",()=>geSettleFinance(resource,row,"parcial")));}else actions.append(settle);}if(geCan("financeiro.excluir")&&Number(row.situacao?.id??row.situacao)===1&&Number(row.saldo)===Number(row.valor)){const del=document.createElement("button");del.type="button";del.className="ge-detail-button";del.textContent="Excluir";del.style.color="#a12626";del.onclick=async()=>{if(!confirm("Excluir definitivamente o lançamento "+row.id+" do ERP?"))return;del.disabled=true;try{const response=await fetch("/colaborador/api/bling/financeiro/"+resource+"/"+encodeURIComponent(row.id),{method:"DELETE",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({confirmar:true})});const p=await response.json().catch(()=>({}));alert(response.ok&&p.ok?"Exclusão confirmada. "+(p.warning||""):p.erro||"Exclusão não confirmada. Confira no ERP antes de repetir.");if(response.ok&&p.ok&&geResource===resource)geLoad(resource,1);}catch{alert("Resultado incerto. Confira no ERP antes de repetir.");}};(menu||actions).append(del)}}}
 if(geResource==="pagar"){
   table.querySelectorAll(".pay-menu").forEach(payOverlay);
   const choices=rows.filter(r=>geSelected.has(String(r.id)));
   const toolbar=document.createElement("div");toolbar.className="pay-table-tools";
   function tool(icon,title,fn,disabled){const b=payButton("",fn);b.append(payIcon(icon));b.title=title;b.setAttribute("aria-label",title);b.disabled=!!disabled;toolbar.append(b);return b;}
   if(geCan("financeiro.exportar"))tool("print","Imprimir agrupado por fornecedor",()=>gePrintGrouped(choices.length?choices:rows,"pagar"),!geComplete||!rows.length);
   const deletes=Array.from(table.tBodies[0].rows).filter((tr,i)=>geSelected.has(String(rows[i].id))).map(tr=>Array.from(tr.querySelectorAll("button")).find(b=>b.textContent==="Excluir"));
   if(geCan("financeiro.excluir"))tool("trash","Excluir documento selecionado",()=>deletes[0].click(),deletes.length!==1||!deletes[0]);
   const views=document.createElement("div");views.className="pay-view-tools";
   const compact=tool("list","Alternar linhas compactas",()=>{out.classList.toggle("pay-compact");compact.setAttribute("aria-pressed",String(out.classList.contains("pay-compact")));});compact.setAttribute("aria-pressed",String(out.classList.contains("pay-compact")));
   views.append(compact,tool("switches","Escolher colunas",payColumnPicker));const filterInfo=document.createElement("small");
   const stateChoice=root.querySelector("#ge-state-filter")?.selectedOptions[0];
   const filters=[stateChoice?.value && stateChoice.textContent,...Object.values(payFilters),root.querySelector("#ge-filter")?.value].filter(Boolean);
   filterInfo.textContent=(filters.length?filters.join(" · "):"Nenhum filtro aplicado")+(geSelected.size?" · Selecionados: "+geSelected.size:"");
   filterInfo.style.cssText="margin-inline-end:auto;text-align:left;color:#53616c;font-size:12px";views.prepend(filterInfo);
   out.append(toolbar,views);
   const print=Array.from(summary.querySelectorAll("button")).find(b=>b.textContent==="Imprimir agrupado por fornecedor");
   const receipt=Array.from(summary.querySelectorAll("button")).find(b=>b.textContent==="Gerar recibos");if(print)summary.insertBefore(print,receipt||summary.querySelector("h4"));
   for(const b of summary.querySelectorAll("button")){const icon={"Baixar selecionados":"✔","Alterar categorias":"⚑","Imprimir agrupado por fornecedor":"▤","Gerar recibos":"🖶"}[b.textContent];if(icon)b.dataset.icon=icon;}
   const info=summary.querySelector("h4");if(info){const count=info.nextElementSibling;if(geComplete)count.textContent="Quantidade de contas a pagar · "+rows.length;const total=summary.querySelector("strong");if(total)total.before(document.createTextNode("Valor total"));}
   const support=Array.from(summary.querySelectorAll("h4")).find(h=>h.textContent==="Ferramentas de apoio");
   if(support){
     const items=Array.from(summary.querySelectorAll("button"));
     const extra=document.createElement("details");extra.className="pay-extra";const more=document.createElement("summary");more.textContent="Mais ferramentas";extra.append(more);
     for(const b of items){
       if(b.dataset.icon){b.prepend(payIcon({"✔":"check","⚑":"bookmark","▤":"print","🖶":"print"}[b.dataset.icon]));delete b.dataset.icon;}
       if(/Exportar|Comparar|^Contas financeiras$|^Formas de pagamento$/.test(b.textContent))extra.append(b);
     }
     const category=items.find(b=>b.textContent.includes("Gerenciar categorias"));
     support.after(payButton("Gerenciar pagamentos",()=>payManage(false)),payButton("Gerenciar contas recorrentes",()=>payManage(true)));
     if(category)category.textContent="Gerenciar categorias";
     if(geCan("financeiro.incluir"))summary.append(payButton("Importação de registros financeiros",payImport));
     summary.append(extra);
   }
 }
 if(rows.length){out.append(table);out.scrollTop=scrollTop;out.scrollLeft=scrollLeft;}else{const empty=document.createElement("div");empty.className="ge-empty";empty.textContent=finance&&!geComplete?"Preparando consulta…":"Nenhum registro para exibir.";out.append(empty)}
}
let geCustomView;
let geDescribeNfeStatus;

function geRemoveCustomView() {
 if (!geCustomView) return;
 geCustomView.dispose?.();
 geCustomView.view.remove();
 geCustomView = null;
}

async function geShowCustomView(root, resource, forceRefresh, openId) {
 if (geCustomView?.resource === resource && geCustomView.view.parentNode === root) {
   if (openId) {
     if (geCustomView.open) geCustomView.open(openId);
     else geCustomView.openId = openId;
   }
   else if (forceRefresh) geCustomView.refresh?.();
   else geCustomView.showList?.();
   return;
 }
 geRemoveCustomView();
 geSeq++;
 geRoot = root;
 geResource = resource;
 geRows = [];
 const products = resource === "produtos";
 const serviceOrders = resource === "ordensServico";
 const label = resource === "ordensProducao" ? "Ordens de produção" : serviceOrders ? "Ordens de serviço" : products ? "Produtos" : "Notas fiscais de saída";
 const panel = root.querySelector(".ge-panel");
 panel.hidden = true;
 const view = document.createElement("section");
 view.className = serviceOrders ? "ge-os" : "ge-nfe-out" + (products ? " ge-products" : "");
 view.setAttribute("aria-label", label);
 view.textContent = "Abrindo " + label.toLowerCase() + "…";
 panel.after(view);
 const entry = geCustomView = { view, resource, openId };
 try {
   if(resource==="contatos"){
     const {mountContacts}=await import("/colaborador/homologacao/bling-contatos.js?v=ficha-pagina-2");
     if(geCustomView!==entry||!view.isConnected)return;
     view.setAttribute("aria-label","Clientes e fornecedores");
     Object.assign(entry,mountContacts(view,{request:geBlingJson,can:geCan,create:()=>geCatalogForm("contatos",null,null,view),open:id=>geCatalogForm("contatos",null,null,view,id)}));
     return;
   }
   if (resource === "ordensProducao") {
     view.className = "ge-production";
     Object.assign(entry, geProduction(view));
     return;
   }
   const module = serviceOrders ? await import("/colaborador/homologacao/bling-ordens-servico.js?v=os-foto-interna-102") : products
     ? await import("/colaborador/homologacao/bling-produtos.js?v=catalogo-tags-20261203")
     : await import("/colaborador/homologacao/bling-nfe-saidas.js?v=editor-itens-7");
   if (geCustomView !== entry || !view.isConnected) return;
   const options = {
     request: geBlingJson, can: geCan, open: id => geDetail(resource, id), dialog: geWorkDialog,
   };
   if (serviceOrders) {
     Object.assign(entry, module.mountServiceOrders(view, { request: geBlingJson, can: geCan, openId: entry.openId, compact: root.classList.contains("ge-os-shortcut"), openRecord: geDetail, createContact: select => module.openOrderContact(geBlingJson, select) }));
   } else if (products) {
     Object.assign(entry, module.mountProducts(view, { ...options, createSale: (items, onConfirmed) => geCreateOrder("vendas", items, onConfirmed) }));
   } else {
     geDescribeNfeStatus = module.describeNfeStatus;
     entry.dispose = module.mountOutgoingNfe(view, options);
   }
 } catch {
   if (geCustomView === entry) {
     view.textContent = "Não foi possível abrir " + label.toLowerCase() + ". ";
     const retry = document.createElement("button");
     retry.type = "button";
     retry.textContent = "Tentar novamente";
     retry.onclick = () => { geRemoveCustomView(); geLoad(resource, 1); };
     view.append(retry);
   }
 }
}

async function geLoad(resource,page,forceRefresh=false){
 const root=document.querySelector("#ge-live");if(!root||!geCanView(resource))return;
 if (["contatos","notas","produtos","ordensServico","ordensProducao"].includes(resource)) {
   for (const tile of root.querySelectorAll("[data-ge-resource]")) tile.setAttribute("aria-pressed", String(tile.dataset.geResource === resource));
   return geShowCustomView(root, resource, forceRefresh);
 }
 if (geCustomView) {
   geRemoveCustomView();
   root.querySelector(".ge-panel").hidden = false;
 }
 for(const b of root.querySelectorAll("[data-ge-resource]"))b.setAttribute("aria-pressed",String(b.dataset.geResource===resource));if(geRoot!==root||geResource!==resource)root.querySelector("#ge-filter").value="";geSelected.clear();geRoot=root;geResource=resource;gePage=page;geRows=[];geComplete=false;geHasMore=false;geDraw();const seq=++geSeq;
 const msg=root.querySelector("#ge-message");msg.textContent="Carregando registros…";if(resource==="pagar"&&root.querySelector("#ge-state-filter").value==="2"&&root.querySelector("#ge-filter").value.trim())root.querySelector(".pay-search")?.runSearch();
 const tile=root.querySelector('[data-ge-resource="'+resource+'"]');root.querySelector("#ge-title").textContent=tile?.textContent.trim()||"Registros empresariais";
 try{if(["pagar","receber"].includes(resource)){const from=root.querySelector("#ge-from"),to=root.querySelector("#ge-to");if(!from.value&&!to.value){const now=new Date();const m=Math.floor(now.getMonth()/3)*3;from.value=now.getFullYear()+"-"+String(m+1).padStart(2,"0")+"-01";to.value=now.getFullYear()+"-"+String(m+3).padStart(2,"0")+"-"+new Date(now.getFullYear(),m+3,0).getDate()}if(!from.value||!to.value||from.value>to.value)throw Error("Informe um período válido.");const url="/colaborador/api/bling/financeiro/"+resource+"/snapshot?"+new URLSearchParams({from:from.value,to:to.value});for(let attempt=0;attempt<120;attempt++){if(seq!==geSeq||!root.isConnected)return;const response=await fetch(url+(forceRefresh&&attempt===0?"&refresh=1":""),{cache:"no-store"});const payload=await response.json();if(!response.ok)throw Error(payload.erro||"Consulta indisponível ("+response.status+")");if(seq!==geSeq||!root.isConnected)return;if(Array.isArray(payload.data)){geRows=payload.data;geComplete=true;geDraw();msg.textContent=resource==="pagar"?(payload.failed?"Falha na atualização. Exibindo a última consulta disponível.":""):"Dados sincronizados em "+new Date(payload.updatedAt).toLocaleString("pt-BR")+(payload.refreshing?" · Atualização em segundo plano":payload.failed?(payload.statusBling===429?" · Limite da API atingido; exibindo última sincronização":" · Falha na atualização; exibindo última sincronização"):"");root.querySelector("#ge-status").textContent="● Consulta conectada";if(payload.refreshing){await new Promise(r=>setTimeout(r,5000));continue;}return}if(payload.partial?.data){geRows=payload.partial.data;geDraw();msg.textContent="Sincronizando detalhes: "+payload.partial.done+" de "+geRows.length;}if(payload.failed)throw Error(payload.statusBling===403?"O aplicativo ERP não tem acesso a esta consulta. Confira os escopos.":"Sincronização não concluída. Atualize a consulta em instantes.");if(!payload.partial)msg.textContent="Preparando primeira sincronização completa…";await new Promise(r=>setTimeout(r,3000))}if(geComplete){msg.textContent="Exibindo última sincronização disponível. Atualização em segundo plano.";return;}throw Error("Sincronização ainda não concluída. Tente atualizar.");}if(geSalesReport(resource)){
   const grouping=geReports[resource];
   const from=root.querySelector("#ge-report-from"),to=root.querySelector("#ge-report-to");
   if (!from.value || !to.value || from.dataset.resource !== resource) {
     const today = new Intl.DateTimeFormat("en-CA", {timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
     const [year, month] = today.split("-").map(Number);
     const monthStart = (grouping === "canal" ? new Date(Date.UTC(year,month-24,1)) : new Date(Date.UTC(year,month-1,1))).toISOString().slice(0,10);
     from.value = grouping === "mes" ? year + "-01-01" : monthStart;
     to.value = today;
     from.dataset.resource = resource;
   }
   const params = new URLSearchParams({from:from.value,to:to.value,agrupar:grouping});
   const report = await geBlingJson("relatorios/" + (grouping === "caixas" ? "caixas" : "pedidos") + "?" + params);
   if(seq!==geSeq||!root.isConnected)return;
   geRows=report.data;
   const criterion = grouping === "caixas"
     ? "Créditos e débitos registrados por conta no período. O movimento líquido é a diferença entre os dois."
     : "Pedidos por data de venda, incluindo todas as situações. O total representa o valor dos pedidos.";
   msg.textContent = criterion + " · Consulta em " + new Date(report.updatedAt).toLocaleString("pt-BR");
   geDraw();return;
 }
 const params=new URLSearchParams({pagina:page,limite:"20"});
 if (["contatos","fornecedores","produtos"].includes(resource)) {
   const search = root.querySelector("#ge-filter").value.trim();
   if (search) params.set("pesquisa",search);
 }
 if (geIsOrder(resource)) {
   const from = root.querySelector("#ge-order-from").value;
   const to = root.querySelector("#ge-order-to").value;
   if (from || to) { params.set("from", from); params.set("to", to); }
   if (forceRefresh) params.set("atualizar", "1");
 }
 if(["notas","notasEntrada","nfce","nfse"].includes(resource)){
   const from=root.querySelector("#ge-nfe-from").value,to=root.querySelector("#ge-nfe-to").value;
   if(from||to){params.set("from",from);params.set("to",to)}
 }
 const res=await fetch("/colaborador/api/bling/consulta/"+resource+"?"+params,{cache:"no-store"});const data=await res.json();if(seq!==geSeq||!root.isConnected)return;if(!res.ok)throw Error(res.status===403?"O aplicativo ERP não tem acesso a esta consulta. Confira os escopos.":"Consulta indisponível ("+(data.statusBling||res.status)+").");geRows=Array.isArray(data.data)?data.data:[];geHasMore=data.hasMore===true;msg.textContent="Página "+page+" · "+geRows.length+" registros";root.querySelector("#ge-status").textContent="● Consulta conectada";geDraw()}catch(e){if(seq===geSeq&&root.isConnected)msg.textContent=e.message||"Falha na consulta."}
}
document.addEventListener("click",e=>{const b=e.target.closest("#ge-live [data-ge-resource],#ge-live [data-ge-action]");if(!b)return;if(b.dataset.geResource){for(const d of document.querySelectorAll("#ge-live .ge-menu"))d.open=false;if(Object.hasOwn(geStockMenus,b.dataset.geResource))geOpenStockMenu(b.dataset.geResource);else if(b.dataset.geResource==="listasPrecos")gePriceLists();else if(b.dataset.geResource==="relatoriosCadastros")geRegistryReport();else if(b.dataset.geResource==="cadastrosOficiais")geOfficialRegistry();else if(b.dataset.geResource==="integracaoBling")geIntegrationStatus();else geLoad(b.dataset.geResource,1);return}if(!geResource||geRoot!==document.querySelector("#ge-live"))return;const a=b.dataset.geAction;if(["pagar","receber"].includes(geResource)&&["prev","next"].includes(a))return;if(a==="prev"&&gePage>1)geLoad(geResource,gePage-1);if(a==="next"&&geHasMore)geLoad(geResource,gePage+1);if(["period","nfe-period","report-period","order-period"].includes(a))geLoad(geResource,1);if(a==="refresh")geLoad(geResource,gePage,true);if(a==="catalog-add")geCatalogForm(geResource);if(a==="order-add")geCreateOrder(geResource);if(a==="catalog-search")geLoad(geResource,1);});
document.addEventListener("input",e=>{if(["ge-filter","ge-state-filter","ge-nfe-state"].includes(e.target.id))geDraw()});

async function geDetail(resource,id){
 if(!/^\d{1,18}$/.test(String(id)))return;
 const finance=["pagar","receber"].includes(resource),row=geResource===resource?geRows.find(r=>String(r.id)===String(id)):null;
 const dialog=document.createElement("dialog");dialog.className="ge-detail-dialog";Object.assign(dialog.style,{background:"#fff",color:"#24384b",width:"min(880px,92vw)",maxHeight:"85vh",border:"1px solid #dbe3eb",borderRadius:"10px",padding:"24px"});
 const title=document.createElement("h3");title.textContent=resource==="ordensServico"?"Ordem de serviço":resource==="notas"?"Nota fiscal de saída":resource==="notasEntrada"?"Nota fiscal de entrada":finance?(resource==="pagar"?"Conta a pagar":"Conta a receber"):"Detalhes do registro";
 const close=document.createElement("button");close.textContent="Fechar";close.type="button";close.onclick=()=>dialog.close();Object.assign(close.style,{float:"right",background:"#fff",color:"#24384b",border:"1px solid #ccd7e2",padding:"8px 16px",borderRadius:"6px"});
 const body=document.createElement("div");body.textContent="Consultando ERP…";dialog.append(close,title,body);document.body.append(dialog);dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
 const labels={id:geResource==="funcionarios"?"Cadastro":"ID ERP",periodo:"Período",pedidos:"Pedidos",lancamentos:"Lançamentos",creditos:"Créditos",debitos:"Débitos",movimentoLiquido:"Movimento líquido",incompletos:"Valores incompletos",semValor:"Pedidos sem valor informado",debCred:"Crédito / débito",contaFinanceira:"Conta financeira",saldoFisicoTotal:"Saldo físico",saldoVirtualTotal:"Saldo virtual",depositos:"Depósitos",dataPrevisaoInicio:"Início previsto",dataPrevisaoFinal:"Fim previsto",contato:resource==="pagar"?"Fornecedor":"Cliente",formaPagamento:"Forma de pagamento",historico:"Histórico",valor:"Valor original",saldo:"Saldo em aberto",situacao:"Situação",vencimento:"Vencimento",vencimentoOriginal:"Vencimento original",dataEmissao:"Data de emissão",competencia:"Competência",numeroDocumento:"Número do documento",numeroIdentificacao:"Número de identificação",categoria:"Categoria",portador:"Conta financeira",observacoes:"Observações"};
 const fmt=(k,v)=>{if(v==null||v==="")return "Não informado";if(["valor","saldo"].includes(k)&&Number.isFinite(Number(v)))return Number(v).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});if(typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v))return v.split("-").reverse().join("/");if(k==="situacao"&&resource==="notas"&&geDescribeNfeStatus)return geDescribeNfeStatus(v);if(k==="situacao"&&finance)return ({1:"Em aberto",2:resource==="pagar"?"Paga":"Recebida",3:"Parcial",4:"Devolvida",5:"Cancelada"})[v?.id??v]??"Não identificado";if(typeof v==="object")return geDescribeValue(v);return String(v)};
 function draw(data){body.replaceChildren();const grid=document.createElement("div");Object.assign(grid.style,{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:"12px",marginTop:"20px"});Object.assign(labels,{dataEmissao:"Emissão",valorNota:"Valor da nota",chaveAcesso:"Chave de acesso"});
 const keys=finance?[...new Set([...Object.keys(labels),...Object.keys(data)])]:Object.keys(data);for(const k of keys){if(k.startsWith("_")||(geIsOrder(resource)&&["itens","parcelas"].includes(k)))continue;const box=document.createElement("div");Object.assign(box.style,{border:"1px solid #dbe3eb",padding:"12px",borderRadius:"6px",overflowWrap:"anywhere"});const label=document.createElement("div");label.textContent=labels[k]??k.replace(/([a-z])([A-Z])/g,"$1 $2");label.style.color="#52677b";label.style.fontSize="12px";const value=document.createElement("div");value.textContent=fmt(k,data[k]);value.style.marginTop="5px";box.append(label,value);grid.append(box)}body.append(grid)}
 if (geCan("cadastros.editar") && ["contatos","fornecedores","produtos"].includes(resource)) {
   const edit = document.createElement("button");
   edit.type = "button";
   edit.className = "ge-detail-button";
   edit.textContent = "Editar cadastro";
   edit.onclick = async () => {
     edit.disabled = true;
     const target = resource === "fornecedores" ? "contatos" : resource;
     try {
       const result = await geBlingJson("consulta/" + target + "/" + id);
       if (dialog.open) geCatalogForm(target, result.data, dialog);
     } catch (error) {
       const message = document.createElement("p");
       message.textContent = error.message;
       body.prepend(message);
     } finally {
       edit.disabled = false;
     }
   };
   dialog.insertBefore(edit,body);
 }

 if(row)draw(row);
 if(row?._geDone&&!finance)return;
 try{const res=await fetch("/colaborador/api/bling/consulta/"+resource+"/"+id,{cache:"no-store"});const payload=await res.json();if(!res.ok)throw Error("Detalhe indisponível ("+(payload.statusBling||res.status)+")");if(!dialog.open)return;const data={...row,...payload.data};for(const k of ["contato","formaPagamento"])if(row?.[k]?.nome)data[k]=row[k];draw(data);if(finance)geFinanceDetails(body,dialog,resource,data);else if(geIsOrder(resource))geOrderDetails(body,dialog,resource,data);else if (["notas","notasEntrada"].includes(resource)) geFiscalDocuments(body,data)}catch(e){if(dialog.open){const note=document.createElement("p");note.textContent=e.message;body.append(note)}}
}

function geIsOrder(resource) {
 return resource === "vendas" || resource === "compras";
}

function geOrderField(form, title, type, settings = {}) {
 const label = document.createElement("label");
 const field = document.createElement(type === "textarea" ? type : "input");
 if (type !== "textarea") field.type = type;
 label.textContent = title;
 Object.assign(field, settings);
 label.append(field);
 form.append(label);
 return field;
}

function geOrderPicker(resource, type, title, selected) {
 const area = document.createElement("div");
 area.className = "ge-order-picker";
 const search = geOrderField(area, title, "search", { maxLength: 100, placeholder: "Digite pelo menos dois caracteres" });
 const searchButton = document.createElement("button");
 searchButton.type = "button";
 searchButton.textContent = "Buscar no ERP";
 const options = document.createElement("select");
 options.setAttribute("aria-label", "Resultados de " + title.toLocaleLowerCase("pt-BR"));
 options.hidden = true;
 const feedback = document.createElement("small");
 feedback.setAttribute("role", "status");
 area.append(searchButton, options, feedback);
 let hits = [];
 searchButton.onclick = async () => {
   const term = search.value.trim();
   if (term.length < 2) { feedback.textContent = "Digite pelo menos dois caracteres."; return; }
   searchButton.disabled = true;
   feedback.textContent = "Consultando…";
   options.hidden = true;
   try {
     const { data } = await geBlingJson("pedidos/" + resource + "/referencias/" + type + "?q=" + encodeURIComponent(term));
     hits = data;
     options.replaceChildren(new Option("Selecione um resultado", ""));
     for (const item of hits) {
       options.add(new Option([item.nome, item.codigo, "ID " + item.id].filter(Boolean).join(" · "), item.id));
     }
     options.hidden = hits.length === 0;
     feedback.textContent = hits.length ? "" : "Nenhum cadastro encontrado.";
   } catch (error) {
     feedback.textContent = error.message;
   } finally {
     searchButton.disabled = false;
   }
 };
 options.onchange = () => {
   const item = hits.find(result => result.id === options.value);
   if (item) selected(item);
 };
 search.addEventListener("keydown", event => {
   if (event.key === "Enter") { event.preventDefault(); searchButton.click(); }
 });
 return area;
}

function geOrderTicket(resource, value) {
 try {
   const key = "rp-bling-order-" + resource;
   if (value === undefined) return sessionStorage.getItem(key);
   if (value === null) sessionStorage.removeItem(key);
   else sessionStorage.setItem(key, value);
 } catch {
   return null;
 }
}

async function geCreateOrder(resource, initialItems = [], onConfirmed) {
 const sales = resource === "vendas";
 const { dialog, body, note, close } = geWorkDialog(sales ? "Incluir pedido de venda" : "Incluir pedido de compra");
 const endpoint = "pedidos/" + resource;
 const orderRead = id => {
   dialog.close();
   geDetail(resource, id);
   if (geResource === resource) geLoad(resource, 1, true);
 };
 const startOver = () => {
   geOrderTicket(resource, null);
   dialog.close();
   geCreateOrder(resource, initialItems, onConfirmed);
 };
 function receipt(state, id, warning) {
   body.replaceChildren();
   const button = document.createElement("button");
   button.type = "button";
   close.disabled = false;
   if (state === "confirmed") {
     note.textContent = "Pedido confirmado no ERP. ID " + id + "." + (warning ? " " + warning : "");
     geOrderTicket(resource, null);
     button.textContent = "Ver pedido";
     button.onclick = () => orderRead(id);
     if (geResource === resource) geLoad(resource, 1, true);
   } else {
     note.textContent = "O ERP ainda não confirmou o resultado. Confira a lista de pedidos antes de iniciar outro envio.";
     button.textContent = "Conferi no ERP";
     button.onclick = () => {
       if (confirm("Você conferiu no ERP se este pedido já foi registrado?")) startOver();
     };
   }
   body.append(button);
 }

 const previous = geOrderTicket(resource);
 if (previous) {
   note.textContent = "Conferindo o envio anterior…";
   try {
     const result = await geBlingJson(endpoint + "/envios/" + encodeURIComponent(previous));
     if (dialog.open) receipt(result.state, result.id);
     return;
   } catch {
     if (dialog.open) receipt("uncertain");
     return;
   }
 }
 const requestId = globalThis.crypto.randomUUID();
 const form = document.createElement("form");
 form.className = "ge-order-form";
 const header = document.createElement("div");
 header.className = "ge-form-grid";
 const participant = sales ? "Cliente" : "Fornecedor";
 const participantStatus = document.createElement("p");
 participantStatus.textContent = participant + " pendente";
 let participantId;
 header.append(geOrderPicker(resource, "participantes", participant, item => {
   participantId = item.id;
   participantStatus.textContent = participant + " selecionado · " + item.nome;
 }), participantStatus);
 const today = new Intl.DateTimeFormat("en-CA", {timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const date = geOrderField(header, "Data do pedido", "date", { required: true, value: today });
 const due = geOrderField(header, "Previsão de entrega", "date", { required: true });
 const departure = sales ? geOrderField(header, "Data de saída", "date", { required: true }) : null;
 const reference = geOrderField(header, sales ? "Ordem de compra do cliente" : "Referência da compra", "text", { maxLength: 60 });
 const observations = geOrderField(header, "Observações", "textarea", { rows: 2, maxLength: 2000 });
 const items = document.createElement("div");
 const rows = [];
 const add = document.createElement("button");
 add.type = "button";
 add.textContent = "+ Adicionar item";
 function addRow(initial) {
   if (rows.length >= 50) return;
   const fieldset = document.createElement("fieldset");
   const legend = document.createElement("legend");
   legend.textContent = "Item do pedido";
   fieldset.append(legend);
   const row = { fieldset };
   fieldset.append(geOrderPicker(resource, "produtos", "Produto", item => {
     row.productId = item.id;
     row.descricao.value = item.nome.slice(0, 120);
     row.unidade.value = String(item.unidade ?? "").slice(0, 12);
     if (sales && Number(item.preco) > 0) row.valor.value = item.preco;
   }));
   const description = row.descricao = geOrderField(fieldset, "Descrição", "text", { required: true, maxLength: 120 });
   description.readOnly = true;
   row.unidade = geOrderField(fieldset, "Unidade", "text", { maxLength: 12 });
   row.quantidade = geOrderField(fieldset, "Quantidade", "number", { required: true, min: "0.0001", step: "0.0001", max: "1000000", value: "1" });
   row.valor = geOrderField(fieldset, "Valor unitário (R$)", "number", { required: true, min: "0.0001", step: "0.0001", max: "100000000" });
   if (initial) {
     row.productId = initial.id;
     row.descricao.value = initial.nome.slice(0, 120);
     row.unidade.value = String(initial.unidade || "").slice(0, 12);
     row.quantidade.value = initial.quantidade;
     row.valor.value = initial.preco || "";
   }
   const remove = document.createElement("button");
   remove.type = "button";
   remove.textContent = "Remover item";
   remove.onclick = () => {
     if (rows.length === 1) { note.textContent = "O pedido precisa ter ao menos um item."; return; }
     rows.splice(rows.indexOf(row), 1);
     fieldset.remove();
     add.disabled = false;
   };
   fieldset.append(remove);
   items.append(fieldset);
   rows.push(row);
   add.disabled = rows.length >= 50;
 }
 add.onclick = () => addRow();
 if (initialItems.length) initialItems.forEach(addRow);
 else addRow();
 const save = document.createElement("button");
 save.type = "submit";
 save.textContent = "Criar pedido no ERP";
 form.append(header, items, add, save);
 body.append(form);
 let sending = false;
 dialog.addEventListener("cancel", event => { if (sending) event.preventDefault(); });
 form.onsubmit = async event => {
   event.preventDefault();
   if (sending) return;
   if (!participantId || rows.some(row => !row.productId)) { note.textContent = "Selecione o " + participant.toLowerCase() + " e todos os produtos no ERP."; return; }
   if (due.value < date.value || (departure && departure.value < date.value)) { note.textContent = "As datas de entrega e de saída devem ser iguais ou posteriores à data do pedido."; return; }
   if (!confirm("Confirma o registro deste pedido na conta da Rodrinoxpro no ERP?")) return;
   const pedido = {
     participanteId: participantId, data: date.value, dataPrevista: due.value, ...(departure ? { dataSaida: departure.value } : {}),
     referencia: reference.value, observacoes: observations.value,
     itens: rows.map(row => ({ produtoId: row.productId, descricao: row.descricao.value, unidade: row.unidade.value,
       quantidade: row.quantidade.valueAsNumber, valor: row.valor.valueAsNumber })),
   };
   sending = save.disabled = close.disabled = true;
   geOrderTicket(resource, requestId);
   note.textContent = "Enviando ao ERP…";
   try {
     const response = await fetch("/colaborador/api/bling/" + endpoint, {
       method: "POST", headers: { "Content-Type": "application/json", "X-Portal": "1" },
       body: JSON.stringify({ requestId, pedido }),
     });
     const result = await response.json();
     if (response.ok && result.state === "confirmed") { onConfirmed?.(); receipt(result.state, result.id, result.aviso); }
     else if (result.state === "rejected") {
       geOrderTicket(resource, null);
       note.textContent = result.erro;
     } else receipt("uncertain");
   } catch {
     receipt("uncertain");
   } finally {
     sending = save.disabled = close.disabled = false;
   }
 };
}

async function geEditSales(id, detail) {
 const { dialog, body, note, close } = geWorkDialog("Editar pedido de venda");
 note.textContent = "Conferindo o pedido no ERP…";
 try {
   const path = "pedidos/vendas/" + encodeURIComponent(id);
   const { data, versao } = await geBlingJson(path + "/edicao");
   if (!dialog.open) return;
   note.textContent = "";
   const form = document.createElement("form");
   form.className = "ge-form-grid";
   const fields = {
     dataPrevista: geOrderField(form, "Previsão de entrega", "date", { value: data.dataPrevista ?? "" }),
     numeroPedidoCompra: geOrderField(form, "Ordem de compra do cliente", "text", { value: data.numeroPedidoCompra, maxLength: 60 }),
     observacoes: geOrderField(form, "Observações", "textarea", { value: data.observacoes, rows: 3, maxLength: 2000 }),
     observacoesInternas: geOrderField(form, "Observações internas", "textarea", { value: data.observacoesInternas, rows: 3, maxLength: 2000 }),
   };
   const save = document.createElement("button");
   save.type = "submit";
   save.textContent = "Salvar no ERP";
   form.append(save);
   body.append(form);
   dialog.addEventListener("cancel", event => { if (save.disabled) event.preventDefault(); });
   form.onsubmit = async event => {
     event.preventDefault();
     const dados = Object.fromEntries(Object.entries(fields).filter(([key, input]) => input.value !== (data[key] ?? ""))
       .map(([key, input]) => [key, input.value]));
     if (!Object.keys(dados).length) { note.textContent = "Nenhuma alteração."; return; }
     if (!confirm("Confirma a alteração do pedido no ERP?")) return;
     save.disabled = close.disabled = true;
     try {
       const result = await geBlingJson(path, { method: "PATCH", body: { versao, dados } });
       note.textContent = result.aviso || "Pedido atualizado no ERP.";
       form.remove();
       if (detail.open) detail.close();
       if (geResource === "vendas") geLoad("vendas", gePage, true);
     } catch (error) {
       note.textContent = error.message;
       save.disabled = false;
     } finally {
       close.disabled = false;
     }
   };
 } catch (error) {
   note.textContent = error.message;
 }
}

function geOrderDetails(body, dialog, resource, data) {
 const money = value => value == null ? "—" : Number(value).toLocaleString("pt-BR", {style:"currency",currency:"BRL"});
 function table(title, fields, rows) {
   if (!Array.isArray(rows) || !rows.length) return;
   const heading = document.createElement("h4");
   heading.textContent = title;
   const wrap = document.createElement("div");
   wrap.className = "ge-order-table";
   const table = document.createElement("table");
   table.className = "ge-data-table";
   const header = table.createTHead().insertRow();
   for (const [label] of fields) {
     const th = document.createElement("th");
     th.textContent = label;
     th.scope = "col";
     header.append(th);
   }
   const tbody = table.createTBody();
   for (const row of rows) {
     const tr = tbody.insertRow();
     for (const [, read] of fields) tr.insertCell().textContent = read(row) ?? "—";
   }
   wrap.append(table);
   body.append(heading, wrap);
 }
 table("Itens", [
   ["Produto", item => item.descricao], ["Quantidade", item => item.quantidade],
   ["Unidade", item => item.unidade], ["Valor unitário", item => money(item.valor)],
 ], data.itens);
 table("Parcelas", [
   ["Vencimento", item => item.dataVencimento?.split("-").reverse().join("/")], ["Valor", item => money(item.valor)],
 ], data.parcelas);
 if (resource === "vendas" && geCan("vendas.editar") && data.situacao?.valor === 0) {
   const edit = document.createElement("button");
   edit.type = "button";
   edit.textContent = "Editar previsão e observações";
   edit.className = "ge-detail-button";
   edit.onclick = () => geEditSales(data.id, dialog);
   body.prepend(edit);
 }
}

async function geCatalogForm(resource, record, details,host,recordId) {
 if(resource==="contatos"||resource==="fornecedores"){
   try{
     const {contactForm}=await import("/colaborador/homologacao/bling-ficha-contato.js?v=sefaz-d8405c67");
     return await contactForm({request:geBlingJson,record,host,recordId,readOnly:!!recordId&&!geCan("cadastros.editar"),closeDetails:()=>{if(details?.open)details.close()},refresh:()=>{if(geRoot?.isConnected)geLoad(geResource,1,true)}});
   }catch(e){const d=geWorkDialog("Cliente ou Fornecedor");d.note.textContent=e.message||"Falha ao abrir o cadastro.";return}
 }
 const product = resource === "produtos";
 const { dialog, body, note, close } = geWorkDialog(record ? "Editar cadastro" : product ? "Incluir produto ou serviço" : "Incluir contato");
 const form = document.createElement("form");
 form.className = "ge-form-grid";
 const fields = {};
 const add = (key, label, type, options = []) => {
   const wrapper = document.createElement("label");
   wrapper.textContent = label;
   const input = document.createElement(options.length ? "select" : "input");
   if (options.length) for (const [value, title] of options) input.append(new Option(title, value));
   else input.type = type;
   input.value = String(record?.[key] ?? (options[0]?.[0] || ""));
   input.required = ["nome","codigo","numeroDocumento","tipo","situacao"].includes(key);
   fields[key] = input;
   wrapper.append(input);
   form.append(wrapper);
   return input;
 };
 add("nome", product ? "Nome" : "Nome ou razão social", "text").maxLength = product ? 120 : 250;
 if (product) {
   if (!record) {
     add("codigo","Código SKU","text").maxLength = 60;
     add("tipo","Tipo","", [["P","Produto"],["S","Serviço"]]);
   }
   add("unidade","Unidade","text").maxLength = 12;
   const price = add("preco","Preço","number");
   price.step = "0.01";
   price.min = "0";
   add("descricaoCurta","Descrição curta","text").maxLength = 500;
 } else {
   if (!record) {
     add("tipo","Tipo de cadastro","", [["F","Pessoa física"],["J","Pessoa jurídica"]]);
     add("numeroDocumento","CPF ou CNPJ","text").maxLength = 22;
   }
   add("fantasia","Nome fantasia","text").maxLength = 250;
   add("email","E-mail","email").maxLength = 250;
   add("telefone","Telefone","tel").maxLength = 40;
   add("celular","Celular","tel").maxLength = 40;
 }
 add("situacao","Situação","", [["A","Ativo"],["I","Inativo"]]);
 const submit = document.createElement("button");
 submit.type = "submit";
 submit.textContent = "Salvar no ERP";
 form.append(submit);
 body.append(form);
 form.onsubmit = async event => {
   event.preventDefault();
   const values = {};
   for (const [field, input] of Object.entries(fields)) {
     if (record && String(record[field] ?? "") === input.value) continue;
     if (field === "preco" && input.value === "") continue;
     values[field] = field === "preco" ? Number(input.value) : input.value;
   }
   if (!Object.keys(values).length) {
     note.textContent = "Nenhuma alteração.";
     return;
   }
   if (!confirm("Confirmar o cadastro no ERP?")) return;
   submit.disabled = true;
   try {
     const path = resource + (record ? "/" + record.id : "");
     const result = await geBlingJson(path, { method: record ? "PATCH" : "POST", body: values });
     note.textContent = result.warning || "Cadastro confirmado no ERP" + (result.id ? " · ID " + result.id : "") + ".";
     form.remove();
     close.textContent = "Concluir";
     if (details?.open) details.close();
     if (geRoot?.isConnected) geLoad(geResource, 1, true);
   } catch (error) {
     note.textContent = error.message;
     submit.disabled = false;
   }
 };
}

function geFiscalDocuments(body, data) {
 const key = String(data.chaveAcesso ?? "");
 if (!geCan("fiscal.exportar") || !/^\d{44}$/.test(key)) return;
 const actions = document.createElement("div");
 actions.className = "ge-dialog-actions";
 for (const [format, label] of [["pdf","Baixar DANFE"],["xml","Baixar XML"]]) {
   const link = document.createElement("a");
   link.className = "ge-detail-button";
   link.textContent = label;
   link.href = "/colaborador/api/bling/fiscal/nfe/" + key + "/" + format;
   link.target = "_blank";
   link.rel = "noopener";
   actions.append(link);
 }
 body.prepend(actions);
}

async function geExport(rows, kind = "selecionados") {
 if (kind === "selecionados" && !rows?.length) return;
 const resource = geResource;
 const from = geRoot.querySelector("#ge-from").value;
 const to = geRoot.querySelector("#ge-to").value;
 const message = geRoot.querySelector("#ge-message");
 try {
   const response = await fetch("/colaborador/api/bling/financeiro/" + resource + "/exportar", {
     method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", "X-Portal": "1" },
     body: JSON.stringify({ from, to, kind, ids: rows?.map(row => String(row.id)) }),
   });
   if (!response.ok) {
     const error = await response.json().catch(() => ({}));
     throw new Error(error.erro || "Exportação indisponível (" + response.status + ").");
   }
   const url = URL.createObjectURL(await response.blob());
   const link = document.createElement("a");
   link.href = url;
   link.download = (kind === "conciliacao" ? "conciliacao-" : "financeiro-") + resource + ".csv";
   link.click();
   setTimeout(() => URL.revokeObjectURL(url), 1000);
 } catch (error) {
   message.textContent = error.message;
 }
}

async function geCreateFinance(resource,source=null,onCreated=null){
 const d=document.createElement("dialog");d.style.cssText="width:min(580px,90vw);max-height:85vh;overflow:auto;padding:24px;border:1px solid #ccd7e2;border-radius:12px;background:white;color:#172b40";
 const title=document.createElement("h3");title.textContent=resource==="pagar"?"Incluir conta a pagar":"Incluir conta a receber";
 const f=document.createElement("form"),fields={};const note=document.createElement("p");note.setAttribute("role","status");
 const add=(key,label,type,required=false)=>{const l=document.createElement("label");l.style.cssText="display:block;margin:10px 0";l.textContent=label;const input=document.createElement("input");input.type=type;input.required=required;input.style.cssText="display:block;width:100%;padding:8px;box-sizing:border-box";l.append(input);f.append(l);fields[key]=input;return input;};
 const contact=add("contato","Fornecedor ou cliente — ID ERP","text",true);contact.pattern="[0-9]+";
 const picker=document.createElement("div"),search=document.createElement("input"),results=document.createElement("select"),find=document.createElement("button"),status=document.createElement("small");
 search.type="search";search.placeholder="Pesquisar nome ou CPF/CNPJ";search.style.width="100%";results.size=5;results.style.width="100%";find.type="button";find.textContent="Pesquisar contatos";picker.append(search,find,status,results);contact.parentElement.before(picker);
 let sequence=0;
 find.onclick=async()=>{
   const term=search.value.trim();
   if(term.length<2){status.textContent="Informe pelo menos dois caracteres.";return;}
   const seq=++sequence;
   find.disabled=true;
   results.replaceChildren();
   try {
     const params=new URLSearchParams({pesquisa:term,limite:"50"});
     const response=await geBlingJson("consulta/contatos?"+params);
     if(seq!==sequence||!d.open)return;
     for(const item of response.data) results.append(new Option(item.nome+" · "+(item.numeroDocumento??item.id),String(item.id)));
     status.textContent=results.length===50?"Mostrando 50 contatos. Refine a pesquisa.":results.length+" contatos encontrados.";
   } catch(error) { status.textContent=error.message; }
   finally { find.disabled=false; }
 };
 results.onchange=()=>{if(results.value)contact.value=results.value;};
 add("vencimento","Vencimento","date",true);const v=add("valor","Valor (R$)","number",true);v.min="0.01";v.step="0.01";
 for(const [k,label] of [["historico","Histórico"],["numeroDocumento","Número do documento"]])add(k,label,"text").maxLength=250;
 for(const [k,label,ref] of [["categoria","Categoria financeira","categorias"],["portador","Conta financeira / portador","portadores"],["formaPagamento","Forma de pagamento","formas"]]){
 const l=document.createElement("label");l.style.cssText="display:block;margin:10px 0";l.textContent=label;const select=document.createElement("select");select.style.cssText="display:block;width:100%;padding:8px";select.append(new Option("Não informado",""));fields[k]=select;l.append(select);f.append(l);
 fetch("/colaborador/api/bling/consulta/"+ref+"?limite=100").then(async r=>{if(!r.ok)throw Error();const p=await r.json();if(!Array.isArray(p.data))throw Error();for(const item of p.data)if(item.id)select.append(new Option(item.descricao||item.nome||String(item.id),String(item.id)));if(source?.[k])select.value=String(source[k].id??source[k]);if(p.data.length===100)note.textContent="Seletores exibem até 100 registros por categoria.";}).catch(()=>{note.textContent="Uma lista auxiliar não pôde ser carregada.";});
 }
 if(source){title.textContent=onCreated?"Revisar conta importada":"Clonar conta a pagar";for(const key of ["contato","vencimento","valor","historico","numeroDocumento"])fields[key].value=source[key]?.id??source[key]??"";}
 const save=document.createElement("button");save.type="submit";save.textContent="Salvar no ERP";const close=document.createElement("button");close.type="button";close.textContent="Cancelar";close.onclick=()=>d.close();f.append(save,close,note);d.append(title,f);document.body.append(d);d.addEventListener("close",()=>d.remove());d.showModal();
 if(resource==="pagar"&&!source){
   d.className="pay-create";d.removeAttribute("style");title.textContent="Conta a pagar";
   const style=document.createElement("style");style.textContent=`
   dialog.pay-create{box-sizing:border-box;position:fixed;inset:0 0 0 auto;margin:0;width:clamp(600px,36vw,850px);max-width:100vw;height:100dvh;max-height:100dvh;border:0;padding:0;background:white;color:#475562;font:14px/1.4 Arial,sans-serif}.pay-create[open]{display:flex;flex-direction:column}.pay-create::backdrop{background:#27313a55}
   .pay-create h3,.pay-create footer{margin:0;padding:18px 22px}.pay-create form{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));align-content:start;gap:12px;padding:8px 22px 24px;overflow:auto;flex:1}.pay-create form label{display:grid!important;margin:0!important;gap:4px}.pay-create :is(input,select,textarea){font:inherit;box-sizing:border-box;width:100%;min-width:0;border:1px solid #cdd6d2;border-radius:7px;padding:7px 9px;color:inherit;background:white}.pay-create button{font:inherit;color:#24854f;border:1px solid #cedbd2;background:white;border-radius:6px;cursor:pointer;padding:6px 12px}.pay-create button:disabled{opacity:.55}.pay-create nav,.pay-create section,.pay-create .wide{grid-column:1/-1}.pay-create section{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px}.pay-create section label{grid-column:span 2}.pay-create nav{display:flex;gap:8px;border-bottom:1px solid #ddd;margin:12px 0}.pay-create nav button{border:0;padding:9px}.pay-create nav [aria-pressed=true]{border-bottom:3px solid #30a766;border-radius:0}.pay-create footer{display:flex;justify-content:flex-end;gap:8px;border-top:1px solid #eee}.pay-create footer button:last-child{background:#2c9f5e;color:white}.pay-create [hidden]{display:none!important}.pay-create small{color:#5e6871}.pay-create [role=status]{margin:0 22px}.pay-create .summary{display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;background:#f7f9fa;border:1px solid #e2e7e9;border-radius:7px;padding:12px}.pay-create .summary span{display:grid}.pay-create textarea{min-height:76px}@media(max-width:520px){dialog.pay-create{width:100vw}.pay-create form{grid-template-columns:1fr}.pay-create form>*{grid-column:1!important}.pay-create section label{grid-column:span 6!important}}
   `;d.append(style);
   const dismiss=payButton("×",()=>d.close());dismiss.setAttribute("aria-label","Fechar");dismiss.style.cssText="float:right;border:0;font-size:20px;padding:0 5px";title.append(dismiss);
   contact.type="hidden";contact.required=false;contact.parentElement.remove();picker.style.cssText="grid-column:span 2;position:relative";const caption=document.createElement("label");caption.textContent="Fornecedor *";caption.append(search);picker.prepend(caption);search.required=true;search.placeholder="Nome do fornecedor";search.style.paddingRight="38px";find.textContent="⚲";find.title="Pesquisar fornecedor";find.setAttribute("aria-label",find.title);find.style.cssText="position:absolute;right:4px;top:24px;padding:1px 8px;border:0";results.hidden=true;status.hidden=true;
   const query=find.onclick;let timer;
   find.onclick=async()=>{await query();results.hidden=!results.length;status.hidden=false};
   search.oninput=()=>{sequence++;contact.value="";search.setCustomValidity("");results.hidden=true;results.replaceChildren();clearTimeout(timer);if(search.value.trim().length>=2)timer=setTimeout(find.onclick,280)};
   results.onchange=()=>{if(!results.value)return;contact.value=results.value;search.value=results.selectedOptions[0].textContent;search.setCustomValidity("");results.hidden=status.hidden=true};results.onclick=results.onchange;
   const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
   const issue=add("dataEmissao","Emissão *","date",true),period=add("competencia","Competência *","date",true);issue.value=period.value=today;
   const hist=document.createElement("textarea"),hlabel=fields.historico.parentElement;fields.historico.replaceWith(hist);fields.historico=hist;hlabel.className="wide";hist.maxLength=2000;const count=document.createElement("small");hist.oninput=()=>count.textContent=hist.value.length+" de 2.000 caracteres";hist.oninput();hlabel.append(count);
   const nav=document.createElement("nav"),sections=[];
   for(const label of ["Pagamento","Ocorrência","Anexos"]){const panel=document.createElement("section"),button=payButton(label,()=>{for(const [a,b] of sections){a.hidden=a!==panel;b.setAttribute("aria-pressed",String(a===panel))}});sections.push([panel,button]);nav.append(button)}
   const [[payment],[occ],[files]]=sections;sections[0][1].click();
   payment.append(...["formaPagamento","portador","categoria","numeroDocumento"].map(k=>fields[k].parentElement));fields.categoria.parentElement.style.gridColumn="1/span 3";fields.numeroDocumento.parentElement.style.gridColumn="span 3";
   for(const text of ["Juros mensal (%)","Multa (%)"]){const l=document.createElement("label"),i=document.createElement("input");l.textContent=text;i.value="0,00";i.disabled=true;i.title="Taxa personalizada indisponível nesta integração";l.append(i);payment.append(l)}
   occ.textContent="Ocorrência: Única";
   const file=document.createElement("input");file.type="file";file.multiple=true;const fileLabel=document.createElement("label");fileLabel.style.gridColumn="1/-1";fileLabel.textContent="Adicionar arquivos ao lançamento (até 5 MB por arquivo)";fileLabel.append(file);files.append(fileLabel);
   const summary=document.createElement("section");summary.className="summary";function update(){summary.replaceChildren();const money=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});for(const [key,val] of [["Vencimento original",fields.vencimento.value.split("-").reverse().join("/")||"–"],["Valor original",money.format(v.value||0)],["Juros",money.format(0)],["Multa",money.format(0)],["Valor total",money.format(v.value||0)]]){const item=document.createElement("span"),strong=document.createElement("strong");strong.textContent=key;item.append(strong,val);summary.append(item)}}update();f.oninput=update;
   f.replaceChildren(picker,v.parentElement,issue.parentElement,period.parentElement,fields.vencimento.parentElement,hlabel,nav,payment,occ,files,summary);
   const foot=document.createElement("footer");save.textContent="Salvar";save.type="button";foot.append(close);const settle=payButton("Salvar e dar baixa",()=>submit(true));if(geCan("financeiro.baixar"))foot.append(settle);foot.append(save);d.append(note,foot);
   let created=null,pending=[],busy=false,uncertain=false;
   const controls=[save,close,dismiss,settle];d.addEventListener("cancel",e=>{if(busy)e.preventDefault()});
   async function submit(withPayment){
     if(busy||uncertain)return;
     if(!created){search.setCustomValidity(contact.value?"":"Escolha o fornecedor na lista.");if(!f.reportValidity())return;pending=Array.from(file.files);if(pending.some(x=>x.size>5242880||!x.size)){note.textContent="Escolha arquivos entre 1 byte e 5 MB.";return}}
     busy=true;controls.forEach(x=>x.disabled=true);
     try{
       if(!created){const payload={};for(const [k,i] of Object.entries(fields))if(i.value)payload[k]=k==="valor"?Number(i.value):i.value;
         let response,result;try{response=await fetch("/colaborador/api/bling/financeiro/pagar/incluir",{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(payload)});result=await response.json()}catch{uncertain=true;throw Error("Resultado incerto. Confira a lista antes de incluir novamente.")}
         if(!response.ok||!result.ok||!result.id){uncertain=response.status>=500||response.ok;throw Error(result.erro||"Inclusão não confirmada. Confira a lista.")}
         created=result.id;for(const i of f.querySelectorAll("input,select,textarea"))i.disabled=true;geLoad("pagar",1,true);
       }
       while(pending.length){const data=new FormData();data.append("arquivo",pending[0]);const r=await fetch("/colaborador/api/bling/financeiro/pagar/"+created+"/arquivos",{method:"POST",headers:{"X-Portal":"1"},body:data});if(!r.ok)throw Error("Conta criada. Falha ao anexar "+pending[0].name+".");pending.shift()}
       if(withPayment){const fresh=await geBlingJson("consulta/pagar/"+created);d.close();geSettleFinance("pagar",fresh.data,"total")}else d.close();
     }catch(e){note.textContent=e.message}finally{busy=false;controls.forEach(x=>x.disabled=false);save.disabled=settle.disabled=uncertain}
   }
   save.onclick=()=>submit(false);f.onsubmit=e=>{e.preventDefault();submit(false)};search.focus();return;
 }
 f.onsubmit=async e=>{e.preventDefault();if(!confirm("Confirma a inclusão desta conta no ERP, sem efetuar pagamento?"))return;save.disabled=true;close.disabled=true;const data={};for(const [k,input] of Object.entries(fields))if(input.value)data[k]=k==="valor"?Number(input.value):input.value;try{const r=await fetch("/colaborador/api/bling/financeiro/"+resource+"/incluir",{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify(data)});const p=await r.json();if(!r.ok||!p.ok){note.textContent=(p.erro||"Operação não confirmada")+(p.statusBling?" (ERP "+p.statusBling+")":"");return;}onCreated?.();note.textContent="Conta incluída no ERP. "+(p.warning||"ID: "+p.id);close.textContent="Fechar";for(const input of Object.values(fields))input.disabled=true;if(geResource===resource)geLoad(resource,1);}catch{note.textContent="Resultado incerto. Confira o ERP antes de repetir.";}finally{close.disabled=false;}};
}

async function geSettleFinance(resource,row,mode){
 const d=document.createElement("dialog");d.style.cssText="width:min(520px,90vw);padding:24px;border:1px solid #ccd7e2;border-radius:12px;background:white;color:#172b40";
 const title=document.createElement("h3");title.textContent=resource==="pagar"?"Registrar pagamento":"Registrar recebimento";
 const info=document.createElement("p");info.textContent=(row.contato?.nome||"Conta "+row.id)+" · Saldo: "+Number(row.saldo).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
 const form=document.createElement("form"),note=document.createElement("p");note.setAttribute("role","status");
 const add=(label,input)=>{const l=document.createElement("label");l.style.cssText="display:block;margin:12px 0";l.textContent=label;input.style.cssText="display:block;width:100%;padding:8px;box-sizing:border-box";input.required=true;l.append(input);form.append(l);return input;};
 const date=add("Data da baixa",document.createElement("input"));date.type="date";date.value=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const value=add("Valor da baixa (R$)",document.createElement("input"));value.type="number";value.min="0.01";value.max=String(row.saldo);value.step="0.01";value.value=Number(row.saldo).toFixed(2);
 if(mode==="total")value.readOnly=true;if(mode==="parcial"){value.value="";value.max=((Math.round(Number(row.saldo)*100)-1)/100).toFixed(2);title.textContent="Registrar baixa parcial";}
 const account=add("Conta financeira",document.createElement("select"));account.append(new Option("Selecione",""));
 const adjustments={};
 for(const [key,label] of [["juros","Juros"],["acrescimo","Acréscimo ou multa"],["desconto","Desconto"],["tarifa","Tarifa"]]){
   const input=add(label+" (R$)",document.createElement("input"));
   input.type="number";input.min="0";input.step="0.01";input.required=false;adjustments[key]=input;
 }
 const save=document.createElement("button");save.type="submit";save.textContent="Confirmar baixa no ERP";save.disabled=true;
 const close=document.createElement("button");close.type="button";close.textContent="Cancelar";close.onclick=()=>d.close();form.append(save,close,note);d.append(title,info,form);document.body.append(d);d.addEventListener("close",()=>d.remove());d.showModal();
 try{const r=await fetch("/colaborador/api/bling/consulta/portadores?limite=100");const p=await r.json();if(!r.ok||!Array.isArray(p.data))throw Error();for(const item of p.data)if(item.id)account.append(new Option(item.descricao||item.nome||String(item.id),String(item.id)));save.disabled=account.options.length<2;}catch{note.textContent="Não foi possível carregar as contas financeiras.";return;}
 form.onsubmit=async e=>{e.preventDefault();if(!confirm("Registrar esta baixa no ERP? Esta operação altera o financeiro."))return;save.disabled=true;close.disabled=true;try{const r=await fetch("/colaborador/api/bling/financeiro/"+resource+"/"+encodeURIComponent(row.id)+"/baixar",{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({confirmar:true,data:date.value,portador:Number(account.value),valor:Number(value.value),saldoEsperado:Number(row.saldo),...Object.fromEntries(Object.entries(adjustments).filter(([,input])=>input.value!=="").map(([key,input])=>[key,Number(input.value)]))})});const p=await r.json();note.textContent=r.ok&&p.ok?"Baixa confirmada. "+(p.warning||""):p.erro||"Baixa não confirmada. Confira no ERP.";if(r.ok&&p.ok){close.textContent="Fechar";if(geResource===resource)geLoad(resource,1);}}catch{note.textContent="Resultado incerto. Confira no ERP antes de repetir.";}finally{close.disabled=false;}};
}

window.addEventListener("rp-pedidos-ordem-servico", event => {
 const id = String(event.detail);
 const menu = document.querySelector('nav button[data-tab="gestao-empresarial"]');
 if (!/^[1-9]\d{0,17}$/.test(id) || !menu || menu.hidden) return;
 geRequestedServiceOrder = id;
 menu.click();
});

let geFitRoot = null;
function geFitWorkspace() {
 const shell = document.getElementById("ge-portal-access");
 if (shell?.getClientRects().length) {
   geLoadAccess(shell);
   return;
 }
 const root = document.getElementById("ge-live");
 if (!root?.getClientRects().length) {
   if (geCustomView) geRemoveCustomView();
   geFitRoot = null;
   return;
 }
 if (geFitRoot === root) return;
 geFitRoot = root;
 requestAnimationFrame(() => {
   if (!root.isConnected || !root.getClientRects().length || geFitRoot !== root) return;
   if (root.classList.contains("ge-os-shortcut")) {
     geShowCustomView(root, "ordensServico");
     return;
   }
   if (!root.contains(document.activeElement)) root.querySelector(".ge-menu > summary")?.focus();
   const serviceOrder = geRequestedServiceOrder;
   geRequestedServiceOrder = null;
   if (serviceOrder && geCanView("ordensServico")) {
     for (const tile of root.querySelectorAll("[data-ge-resource]")) tile.setAttribute("aria-pressed", String(tile.dataset.geResource === "ordensServico"));
     geShowCustomView(root, "ordensServico", false, serviceOrder);
     return;
   }
   if (geRoot === root) return;
   const first = geCanView("pagar") ? "pagar" : geAccess.resources.find(resource => !["cadastrosOficiais", "integracaoBling"].includes(resource));
   if (first) geLoad(first, 1);
 });
}
new MutationObserver(geFitWorkspace).observe(document.documentElement, {
 childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"],
});

const geExtraColumns=Object.freeze({
 relatorioMensal:["periodo","pedidos","total","semValor"],
 relatorioDiario:["periodo","pedidos","total","semValor"],
 relatorioCanal:["periodo","pedidos","total","semValor"],
 relatorioCaixas:["contaFinanceira","lancamentos","creditos","debitos","movimentoLiquido","incompletos"],
 anuncios:["id","titulo","produto","loja","situacao","preco"],
 fornecedores:["id","nome","numeroDocumento","situacao"],
 compras:["numero","data","fornecedor","total","situacao","id"],
 vendedores:["id","contato","loja","comissao"],
 categoriasProdutos:["id","descricao","categoriaPai"],
 depositos:["id","descricao","situacao","padrao"],
 ordensProducao:["numero","dataPrevisaoInicio","dataPrevisaoFinal","responsavel","deposito","situacao"],
 propostas:["numero","data","contato","total","situacao"],
 contratos:["numero","descricao","data","contato","valor","situacao"],
 logisticas:["id","descricao","tipoIntegracao","situacao"],
 caixas:["data","descricao","contato","contaFinanceira","valor","debCred","situacao"],
 funcionarios:["id","nome","email","setor","cargo","situacao"],
 estoques:["produto","saldoFisicoTotal","saldoVirtualTotal","depositos"],
});

function geMenus() {
 const menus = {
   "Meu Negócio": [
     ["Vendas e Clientes", [["Mensal","relatorioMensal"],["Diário","relatorioDiario"],["Pedidos de Venda","vendas"],["Venda por Vendedor"],["Venda por Canal (24 meses)","relatorioCanal"],["Metas"],["Novos x Recorrentes"],["Atividade da Carteira"]]],
     ["Gestão de Marketplaces", [["Margem por Pedido"],["Margem por SKU"],["Acompanhe no WhatsApp"]]],
     ["Produtos e Estoque", [["Estoque de Produtos","estoques"],["Previsão de Estoque"],["Sugestão de Compras","estoqueSugestoes"],["Sem Movimentação"],["Curva ABC"]]],
   ],
   Cadastros: [
     ["Cadastros", [
       ["Produtos","produtos"], ["Clientes e fornecedores","contatos"], ["Vendedores","vendedores"],
       ["Funcionários","funcionarios"], ["Contas Financeiras","portadores"], ["Categorias Financeiras","categorias"],
       ["Formas de pagamento","formas"], ["Ver relatórios de cadastros","relatoriosCadastros"],
     ]],
     ["Ferramentas", [["Categorias de produtos","categoriasProdutos"],["Listas de preços","listasPrecos"]]],
   ],
   Vendas: [
     ["Gestão", [["Gestão Rodrinox","integracaoBling","erp-local"],["Emitir NF-e pela Rodrinox","integracaoBling","nfe-producao"],["Gestão de anúncios","anuncios"],["Loja Virtual","anuncios","https://bling.com.br/inscricao-bling-loja-virtual"],["Pedidos de venda","vendas"],["Notas fiscais de saída","notas"],["NFC-e","nfce"],["Frente de caixa","vendas","https://bling.com.br/pdv.php"],["Importar pedidos manualmente","vendas","https://bling.com.br/vendas.lojas.virtuais.php"],["Propostas comerciais","propostas"],["Relatório avançado de vendas","relatorioMensal","https://novo.bling.com.br/reports/sales-rocks"],["Ver relatórios de vendas","relatorioMensal"]]],
     ["Logística", [["Objetos de postagem","logisticas","https://bling.com.br/integracoes.logisticas.php"],["Logística reversa","logisticas","https://bling.com.br/logistica.reversa.php"],["Checkout de pedidos","vendas","https://bling.com.br/vendas.checkout.php"],["Impressão automática de etiquetas","logisticas","https://bling.com.br/preferencias.php#logistica/logistica-correios/logistica-configuracao-impressao-automatica"],["Envios integrados","logisticas"]]],
     ["Serviços", [["Contratos","contratos"],["Ordens de serviço","ordensServico"],["CT-e","notas","https://bling.com.br/ctes.php"],["Notas de serviço","nfse"],["Cobranças","receber","https://bling.com.br/cobrancas.php"],["Relatórios de serviço","ordensServico","https://bling.com.br/relatorios.php?id=6&nome=Servi%C3%A7os"]]],
   ],
   Estoque: [
     ["Compras", [["Pedidos de compra","compras"],["Notas fiscais de entrada","notasEntrada"],["Fornecedores","fornecedores"],["Sugestão de Compras","estoqueSugestoes"],["Check-in de Recebimentos","estoqueRecebimentos"],["Ver relatórios de compras e estoque","estoqueRelatorios"]]],
     ["Estoque", [["Lançamentos de estoque","estoqueMovimentos"],["Conferência de estoque","estoques"],["Ordens de produção","ordensProducao"],["Depósitos","depositos"],["Multiempresa"]]],
   ],
   Financeiro: [
     ["Gestão financeira", [["Caixas e bancos","caixas"],["Contas a pagar","pagar"],["Contas a receber","receber"],["Remessas e retornos","caixas","https://bling.com.br/remessas.php#list"],["Ficha financeira","caixas","https://bling.com.br/conta.extrato.php"],["Comissões","caixas","https://bling.com.br/comissoes.php"],["Controle de caixa","caixas","https://bling.com.br/controle.caixa.php"],["Faturamento agrupado","caixas","https://bling.com.br/faturamento.agrupado.php#list"],["Ver relatórios financeiros","relatorioCaixas"]]],
     ["Tributos e contabilidade", [["DAS MEI","caixas","https://bling.com.br/das.php"],["GNRE e DARE-SP","caixas","https://bling.com.br/gnres.php"],["Espaço meu contador","caixas","https://bling.com.br/espacos.contador.usuario.php"]]],
     ["Soluções financeiras", [["Conta digital","caixas","https://bling.com.br/redirecionamento.blingconta.php"]]],
   ],
   "Administração": [
     ["Administração", [["Central de Cadastros Oficiais","cadastrosOficiais"], ["Situação da integração","integracaoBling"], ["Histórico da empresa","integracaoBling","historico-empresarial"]]],
   ],
 };
 const tile=([label,key,style])=>["erp-local","nfe-producao"].includes(style) ? '<a class="ge-tile" href="/colaborador/historico-empresarial.html#'+style+'">'+label+'</a>' : style==="historico-empresarial" ? '<a class="ge-tile" href="/colaborador/historico-empresarial.html">Histórico da empresa</a>' : (style?.startsWith("https://bling.com.br/") || style?.startsWith("https://novo.bling.com.br/"))
   ? '<a class="ge-tile" style="display:block;text-decoration:none" href="'+style+'" target="_blank" rel="noopener noreferrer" title="Abrir no Bling em nova aba">'+label+'</a>'
   : key
   ? '<button type="button" class="ge-tile" aria-pressed="false" data-ge-resource="'+key+'">'+label+'</button>'
   : '<span class="ge-menu-unavailable'+(style ? ' '+style : '')+'" aria-disabled="true">'+label+'</span>';
 const administrator = geCanView("integracaoBling");
 return Object.entries(menus).flatMap(([name, groups]) => {
   const visible = groups.map(([title, items]) => [title, items.filter(([,key]) => key ? (key==="estoqueRecebimentos" && !geCanView("estoques") ? false : geCanView(geStockMenus[key]?.[1] ?? (["listasPrecos","relatoriosCadastros"].includes(key) ? "produtos" : key))) : administrator)])
     .filter(([, items]) => items.length);
   if (!visible.length) return [];
   const variant = name === "Cadastros" ? " ge-menu-cadastros" : name === "Administração" ? " ge-menu-admin" : "";
   return '<details class="ge-menu' + variant + '" name="ge-erp-navigation"><summary>' + name + '</summary><div class="ge-dropdown ge-columns-' + visible.length + '">' +
     visible.map(([title,items]) => '<section><strong>' + title + '</strong>' + items.map(tile).join("") + '</section>').join("") +
     '</div></details>';
 }).join("");
}

async function geRegistryReport() {
 const modal = geWorkDialog("Relatórios de cadastros · Produtos");
 modal.note.textContent = "Consultando os cadastros por situação…";
 try {
   const table = document.createElement("table");
   table.className = "ge-data-table";
   const header = table.createTHead().insertRow();
   for (const name of ["Situação", "Quantidade de produtos"]) {
     const cell = document.createElement("th"); cell.textContent = name; header.append(cell);
   }
   const body = table.createTBody();
   for (const [criterion, label] of [["2", "Ativos"], ["3", "Inativos"], ["4", "Excluídos"]]) {
     if (!modal.dialog.open) return;
     const result = await geBlingJson("catalogo/produtos?somenteTotal=1&limite=1&criterio=" + criterion);
     const row = body.insertRow();
     row.insertCell().textContent = label;
     row.insertCell().textContent = String(result.quantidade) + (result.completo ? "" : "+");
   }
   modal.body.append(table);
   modal.note.textContent = "";
 } catch (error) { modal.note.textContent = error.message; }
}

function gePriceLists() {
 const modal = geWorkDialog("Listas de preços");
 let revision = 0;
 const action = (label, handler) => {
   const button = document.createElement("button");
   button.type = "button"; button.textContent = label; button.onclick = handler;
   return button;
 };
 async function show(page, list, listPage = 1) {
   const current = ++revision;
   modal.body.replaceChildren();
   modal.note.textContent = "Consultando listas de preços…";
   if (list) modal.body.append(action("Voltar às listas", () => show(listPage)));
   try {
     const route = "catalogo/produtos/listas-precos" + (list ? "/" + list.id + "/produtos" : "");
     const result = await geBlingJson(route + "?pagina=" + page);
     if (!modal.dialog.open || current !== revision) return;
     modal.note.textContent = result.data.length ? "Página " + page : "Nenhum registro nesta página.";
     const table = document.createElement("table");
     table.className = "ge-data-table";
     const header = table.createTHead().insertRow();
     for (const label of list ? ["Produto", "Preço"] : ["Lista de preços", "Produtos"]) {
       const th = document.createElement("th"); th.textContent = label; header.append(th);
     }
     const body = table.createTBody();
     for (const item of result.data) {
       const row = body.insertRow();
       const record = list ? (item.produto ?? item) : item;
       row.insertCell().textContent = record.nome || record.descricao || record.codigo || String(record.id ?? "—");
       const cell = row.insertCell();
       if (list) cell.textContent = item.preco == null ? "—" : Number(item.preco).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
       else if (item.id) cell.append(action("Ver produtos", () => show(1, item, page)));
     }
     modal.body.append(table);
     if (page > 1) modal.body.append(action("Anterior", () => show(page - 1, list, listPage)));
     if (result.hasMore) modal.body.append(action("Próxima", () => show(page + 1, list, listPage)));
   } catch (error) { if (current === revision) modal.note.textContent = error.message; }
 }
 show(1);
}

function geDescribeValue(value) {
 if (value == null || value === "") return "—";
 if (Array.isArray(value)) return value.map(geDescribeValue).join(" · ") || "—";
 if (typeof value !== "object") return typeof value === "boolean" ? (value ? "Sim" : "Não") : String(value);
 if (value.nome || value.descricao) return String(value.nome || value.descricao);
 return Object.entries(value).map(([key,item])=>
   key.replace(/([a-z])([A-Z])/g, "$1 $2")+ " · "+geDescribeValue(item)
 ).join(" / ") || "—";
}

function gePrintGrouped(rows,resource){
 if(!geComplete||!rows.length)return;
 const w=window.open("","_blank");if(!w){alert("Permita a abertura da janela de impressão.");return;}
 const d=w.document;d.title="Rodrinoxpro — Relatório financeiro";
 const style=d.createElement("style");style.textContent="body{font:12px Arial;margin:24px;color:#172b40}h1{font-size:20px}h2{font-size:14px;margin-top:22px}table{width:100%;border-collapse:collapse}td,th{padding:6px;border-bottom:1px solid #ddd;text-align:left}th{background:#eef2f5}tr{break-inside:avoid}@media print{button{display:none}}";d.head.append(style);
 const add=(tag,value,parent=d.body)=>{const el=d.createElement(tag);el.textContent=String(value);parent.append(el);return el;};
 const money=v=>v!=null&&v!==""&&Number.isFinite(Number(v))?Number(v).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"—";
 add("h1","Rodrinoxpro — "+(resource==="pagar"?"Contas a pagar":"Contas a receber"));
 add("p","Relatório dos registros selecionados ou filtrados. Valores originais, não saldo bancário.");
 add("p",geRoot.querySelector("#ge-from").value+" a "+geRoot.querySelector("#ge-to").value+" · "+rows.length+" registros");
 const groups=new Map();for(const row of rows){const c=row.contato;const key=String(c?.id??c?.nome??c??"");if(!groups.has(key))groups.set(key,{name:c?.nome??(typeof c==="string"?c:"Contato "+key),rows:[]});groups.get(key).rows.push(row);}
 for(const group of [...groups.values()].sort((a,b)=>String(a.name).localeCompare(String(b.name),"pt-BR"))){add("h2",group.name);const t=add("table","");const h=t.createTHead().insertRow();for(const label of ["Documento","Histórico","Vencimento","Valor"])add("th",label,h);const b=t.createTBody();for(const row of group.rows){const tr=b.insertRow();for(const v of [row.numeroDocumento??"—",row.historico??"—",row.vencimento??"—",money(row.valor)])add("td",v,tr);}const valid=group.rows.every(r=>r.valor!=null&&r.valor!==""&&Number.isFinite(Number(r.valor)));add("p","Subtotal: "+(valid?money(group.rows.reduce((a,r)=>a+Number(r.valor),0)):"Indisponível"));}
 const btn=add("button","Imprimir / salvar PDF");btn.onclick=()=>w.print();w.focus();
}

function payOverlay(menu){
 const trigger=menu.querySelector("summary"),popup=document.createElement("div");
 popup.popover="auto";popup.className="pay-overlay";
 for(const title of ["Baixa total do pagamento","Baixa parcial do pagamento","Clonar","Excluir","Ver detalhes"]){
   const b=Array.from(menu.querySelectorAll("button")).find(n=>n.textContent===title);if(!b)continue;
   const icon=payIcon(title==="Excluir"?"trash":title.startsWith("Baixa")?"check":"list");
   if(title==="Excluir")icon.style.color="#dc4949";b.prepend(icon);popup.append(b);
 }
 menu.parentElement.append(popup);trigger.setAttribute("role","button");trigger.setAttribute("aria-expanded","false");
 trigger.onclick=e=>{e.preventDefault();if(popup.matches(":popover-open")){popup.hidePopover();return;}
   popup.showPopover();const r=trigger.getBoundingClientRect();popup.style.left=Math.max(4,Math.min(innerWidth-popup.offsetWidth-4,r.right-popup.offsetWidth))+"px";popup.style.top=Math.max(4,Math.min(innerHeight-popup.offsetHeight-4,r.bottom))+"px";
 };
 popup.ontoggle=()=>trigger.setAttribute("aria-expanded",String(popup.matches(":popover-open")));popup.onclick=()=>popup.hidePopover();
}
async function payBatch(rows){
 const {dialog,body,note,close}=geWorkDialog("Baixa de lançamentos");
 dialog.classList.add("pay-settle");note.textContent="Consultando os lançamentos no ERP…";
 async function readTitle(row){
   const {data}=await geBlingJson("consulta/pagar/"+row.id);
   if(!data||String(data.id)!==String(row.id)||Number(data.saldo)!==Number(row.saldo)||![1,3].includes(Number(data.situacao?.id??data.situacao)))throw Error("O lançamento mudou. Atualize a lista antes da baixa.");
   return {...row,...data,contato:data.contato?.nome?data.contato:row.contato,numeroDocumento:String(data.numeroDocumento??"").trim()||row.numeroDocumento};
 }
 try{
   const current=[];for(const row of rows){if(!dialog.open)return;current.push(await readTitle(row));}
   rows=current;
 }catch(e){note.textContent=e.message;return;}
 if(!dialog.open)return;note.textContent="";

 const el=(parent,tag,text="")=>{const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;};
 el(body,"p","Inclua as informações necessárias para a baixa dos lançamentos.");
 const dismiss=el(dialog,"button","×");dismiss.type="button";dismiss.className="pay-dismiss";dismiss.setAttribute("aria-label","Fechar");dismiss.onclick=()=>{if(!close.disabled)dialog.close();};
 const form=el(body,"form"),options=el(form,"section");options.className="pay-switches";
 const field=(parent,label,tag="input",type="text")=>{const l=el(parent,"label",label),input=el(l,tag);if(tag==="input")input.type=type;return input;};
 const grouped=field(options,"Lançamento agrupado","input","checkbox");grouped.disabled=true;grouped.parentElement.title="Baixa em um único lançamento indisponível nesta integração";
 const same=field(options,"Categoria única para todos os registros","input","checkbox");
 const due=field(options,"Utilizar data de vencimento","input","checkbox");
 for(const input of [grouped,same,due]){
   const label=input.parentElement;const caption=document.createElement("span");caption.textContent=label.firstChild.textContent;caption.style.gridColumn="1 / -1";label.firstChild.replaceWith(caption);input.setAttribute("role","switch");const state=el(input.parentElement,"small","Desativado");
   input.addEventListener("change",()=>state.textContent=input.checked?"Ativado":"Desativado");
 }
 const general=el(form,"section");general.className="pay-general";
 const date=field(general,"Data do pagamento","input","date");date.required=true;date.value=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 due.onchange=()=>date.disabled=due.checked;
 const select=(parent,label,map,initial,placeholder)=>{const n=field(parent,label,"select");n.append(new Option(placeholder,""));for(const r of map.values())n.append(new Option(r.descricao||r.nome||String(r.id),String(r.id)));n.value=String(initial||"");return n;};
 const common=select(general,"Categoria",payRefs.categorias,rows.length===1?rows[0].categoria?.id:"",rows.length===1?payCategoryName(rows[0].categoria):"Selecione");common.disabled=true;
 const money=n=>n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
 const origins=new Set(rows.map(row=>String(row.portador?.id??row.portador??"")));
 const destination=select(general,"Destino",payRefs.portadores,origins.size===1?[...origins][0]:"","—");general.prepend(destination.parentElement,common.parentElement);
 const total=field(general,"Valor total");total.readOnly=true;
 const selected=el(form,"details");selected.open=true;el(selected,"summary","Lançamentos selecionados ("+rows.length+")");const info=el(selected,"p","ⓘ  Confira os juros e a multa do lançamento. Os valores em reais entram no cálculo do valor pago.");info.className="pay-info";

 function renderTitle(row){
   const card=el(selected,"article"),meta=el(card,"header");meta.className="pay-title-meta";
   for(const [label,value] of [["Cliente",row.contato?.nome],["Nº do documento",row.numeroDocumento],["Vencimento",String(row.vencimento).slice(0,10).split("-").reverse().join("/")],["Valor original",money(Number(row.valor))]]){
     const pair=el(meta,"span");pair.title=String(value??"");el(pair,"b",label+": ");pair.append(document.createTextNode(String(value??"").trim()||"Não informado"));
   }
   const grid=el(card,"section"),account=select(grid,"Conta financeira",payRefs.portadores,row.portador?.id,"Selecione");account.required=true;
   const category=select(grid,"Categoria",payRefs.categorias,row.categoria?.id,payCategoryName(row.categoria));
   const history=field(card,"Histórico","textarea");history.maxLength=2000;history.value=row.historico||"";
   const adj={};for(const [k,label] of [["juros","Juros"],["desconto","Desconto"],["acrescimo","Multa"],["tarifa","Tarifa"]]){
     const input=field(grid,label,"input","number");input.step="0.01";input.min="0";const raw=row[k];input.value=(typeof raw==="number"&&Number.isFinite(raw)?raw:0).toFixed(2);if(k==="desconto")input.max=row.saldo;adj[k]=input;
   }
   const paid=field(grid,"Valor pago");paid.readOnly=true;
   const counter=el(history.parentElement,"small");const count=()=>counter.textContent=history.value.length+" de 2.000 caracteres";history.oninput=count;count();
   if(rows.length===1)form.insertBefore(history.parentElement,selected);
   return {row,card,account,category,history,adj,paid};
 }
 const entries=rows.map(renderTitle);
 same.onchange=()=>{common.disabled=!same.checked;common.required=same.checked;entries.forEach(e=>e.category.disabled=same.checked);};
 destination.onchange=()=>{if(destination.value)entries.forEach(e=>e.account.value=destination.value);};
 const net=({row,adj})=>Math.round(row.saldo*100)+Object.entries(adj).reduce((n,[k,i])=>n+(k==="desconto"?-1:1)*Math.round(Number(i.value)*100),0);
 const amount=()=>entries.reduce((sum,e)=>sum+net(e),0)/100;
 const update=()=>{total.value=money(amount());for(const e of entries)e.paid.value=(net(e)/100).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});};form.oninput=update;update();
 const foot=el(dialog,"footer");foot.append(close);const save=el(foot,"button","Baixar pagamento");form.id="pay-batch-"+crypto.randomUUID();save.setAttribute("form",form.id);save.type="submit";close.textContent="Cancelar";save.textContent=rows.length>1?"Baixar pagamentos":"Baixar pagamento";
 let locked=false;dialog.addEventListener("cancel",e=>{if(locked)e.preventDefault();});
 const picker=el(form,"details");el(picker,"summary","Adicionar lançamento à seleção");
 const candidates=geRows.filter(geCanSettle);
 const choice=field(picker,"Documento disponível neste período","select");
 function refreshChoices(){
   choice.replaceChildren(new Option("Selecione o documento",""));
   const included=new Set(rows.map(r=>String(r.id)));
   for(const r of candidates)if(!included.has(String(r.id)))choice.append(new Option([r.contato?.nome,r.numeroDocumento,money(Number(r.saldo))].filter(Boolean).join(" · "),String(r.id)));
 }
 refreshChoices();
 const add=el(picker,"button","Adicionar à conferência");add.type="button";
 add.onclick=async()=>{
   const candidate=candidates.find(r=>String(r.id)===choice.value);
   if(!candidate||locked||save.disabled)return;
   add.disabled=save.disabled=true;
   try{
     const row=await readTitle(candidate);if(!dialog.open)return;
     if(rows.length===1)entries[0].card.append(entries[0].history.parentElement);
     rows.push(row);const entry=renderTitle(row);entries.push(entry);entry.category.disabled=same.checked;
     if(destination.value!==entry.account.value)destination.value="";
     selected.open=true;selected.querySelector("summary").textContent="Lançamentos selecionados ("+rows.length+")";
     save.textContent="Baixar pagamentos";note.textContent="";update();refreshChoices();picker.open=false;
   }catch(e){note.textContent=e.message;}
   finally{add.disabled=save.disabled=false;}
 };
 form.onsubmit=async e=>{
   e.preventDefault();if(locked||save.disabled||!confirm("Registrar "+rows.length+" baixa(s), total "+money(amount())+"?"))return;
   const jobs=entries.map(({row,account,category,history,adj})=>({id:row.id,body:{confirmar:true,data:due.checked?row.vencimento:date.value,usarVencimento:due.checked,portador:Number(account.value),categoria:(same.checked?common:category).value||undefined,historico:history.value,valor:Number(row.saldo),saldoEsperado:Number(row.saldo),...Object.fromEntries(Object.entries(adj).map(([k,v])=>[k,Number(v.value)]))}}));
   locked=true;save.disabled=true;close.disabled=true;form.querySelectorAll("button,input,textarea,select").forEach(n=>n.disabled=true);let done=0;
   try{for(const j of jobs){note.textContent="Registrando "+(done+1)+" de "+jobs.length;const result=await geBlingJson("financeiro/pagar/"+j.id+"/baixar",{method:"POST",body:j.body});if(!result.ok)throw Error(result.erro||"Baixa sem confirmação.");done++;}note.textContent=done+" baixa(s) confirmada(s).";}
   catch(err){note.textContent=done+" baixa(s) confirmada(s). Confira o documento "+jobs[done].id+" antes de repetir. "+err.message;}
   finally{locked=false;close.disabled=false;close.textContent="Fechar";if(geResource==="pagar")geLoad("pagar",1);}
 };
}

async function geBatchSettle(resource,rows){
 if(!geComplete||!rows.length||rows.some(r=>!geCanSettle(r)))return;
 if(resource==="pagar")return payBatch(rows);
 const d=document.createElement("dialog");d.style.cssText="width:min(600px,90vw);padding:24px;border:1px solid #ccd7e2;border-radius:12px;background:white;color:#172b40";
 const add=(tag,t,parent=d)=>{const e=document.createElement(tag);e.textContent=t;parent.append(e);return e;};
 add("h3","Baixar "+rows.length+" lançamentos");
 const money=v=>Number(v).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
 add("p","Saldo total: "+money(rows.reduce((a,r)=>a+Number(r.saldo),0)));
 const list=add("div","");list.style.cssText="max-height:180px;overflow:auto";for(const r of rows)add("p",(r.contato?.nome||"Conta "+r.id)+" — "+money(r.saldo),list);
 const form=add("form","");const dateLabel=add("label","Data da baixa",form);const date=add("input","",dateLabel);date.type="date";date.required=true;date.value=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());date.style.display="block";
 const label=add("label","Conta financeira",form);const account=add("select","",label);account.required=true;account.style.display="block";account.append(new Option("Selecione",""));
 const save=add("button","Confirmar baixas",form);save.type="submit";save.disabled=true;const close=add("button","Cancelar",form);close.type="button";close.onclick=()=>d.close();const note=add("p","Carregando contas financeiras…",form);note.setAttribute("role","status");
 let running=false;d.addEventListener("cancel",e=>{if(running)e.preventDefault()});d.addEventListener("close",()=>d.remove());document.body.append(d);d.showModal();
 try{const res=await fetch("/colaborador/api/bling/consulta/portadores?limite=100");const p=await res.json();if(!res.ok||!Array.isArray(p.data))throw Error();for(const item of p.data)if(item.id)account.append(new Option(item.descricao||item.nome||String(item.id),String(item.id)));save.disabled=account.options.length<2;note.textContent="As baixas serão enviadas individualmente, pelo saldo integral. O processamento para na primeira falha.";}catch{note.textContent="Não foi possível carregar contas financeiras.";return;}
 form.onsubmit=async e=>{e.preventDefault();if(running||save.disabled||!confirm("Confirmar "+rows.length+" baixas reais, total "+money(rows.reduce((a,r)=>a+Number(r.saldo),0))+"?"))return;running=true;save.disabled=true;close.disabled=true;date.disabled=true;account.disabled=true;let done=0;let failure="";for(const row of rows){note.textContent="Processando "+(done+1)+" de "+rows.length;try{const res=await fetch("/colaborador/api/bling/financeiro/"+resource+"/"+encodeURIComponent(row.id)+"/baixar",{method:"POST",headers:{"Content-Type":"application/json","X-Portal":"1"},body:JSON.stringify({confirmar:true,data:date.value,portador:Number(account.value),valor:Number(row.saldo),saldoEsperado:Number(row.saldo)})});const p=await res.json();if(!res.ok||!p.ok){failure="Baixa não confirmada para ID "+row.id+". "+(p.erro||"Confira no ERP antes de repetir.");break;}done++;add("p","Confirmada: "+row.id,list);await new Promise(resolve=>setTimeout(resolve,500));}catch{failure="Resultado incerto para ID "+row.id+". Confira no ERP antes de repetir.";break;}}running=false;close.disabled=false;close.textContent="Fechar";note.textContent=done+" de "+rows.length+" baixas confirmadas. "+failure;if(geResource===resource)geLoad(resource,1);};
}

async function geBlingJson(path, { method = "GET", body } = {}) {
 const multipart = body instanceof FormData;
 const response = await fetch("/colaborador/api/bling/" + path, {
   method,
   cache: "no-store",
   headers: body === undefined ? undefined : { "X-Portal": "1", ...(!multipart && { "Content-Type": "application/json" }) },
   body: multipart || body === undefined ? body : JSON.stringify(body),
 });
 const payload = await response.json().catch(() => ({}));
 if (!response.ok) throw Object.assign(new Error(String(payload.erro || "Operação indisponível (" + response.status + ").")
   .replace(/\bBling\b/gi, "ERP")), {
   status: response.status, retryAfter: response.headers.get("Retry-After"), pendente: payload.pendente === true, anterior: payload.anterior,
 });
 return payload;
}

function geFinanceDetails(body, dialog, resource, data) {
 const actions = document.createElement("div");
 actions.className = "ge-detail-actions";
 body.prepend(actions);
 const addButton = (text, action) => {
   const button = document.createElement("button");
   button.type = "button";
   button.textContent = text;
   button.onclick = action;
   actions.append(button);
   return button;
 };
 if (geCan("financeiro.editar") && Number(data.situacao?.id ?? data.situacao) === 1 &&
     Number(data.saldo) > 0 && Number(data.saldo) === Number(data.valor) && !data.origem?.id &&
     Array.isArray(data.borderos) && !data.borderos.length &&
     (data.ocorrencia?.tipo == null || Number(data.ocorrencia.tipo) === 1)) {
   addButton("Editar conta", () => geEditFinance(resource, data.id, dialog));
 }
 for (const item of Array.isArray(data.borderos) ? data.borderos : []) {
   const id = String(item?.id ?? item);
   if (/^[1-9]\d{0,17}$/.test(id)) {
     addButton("Baixa " + id + " · Detalhes", () => gePaymentDetails(resource, data.id, id, dialog));
   }
 }
}

function geWorkDialog(title) {
 const dialog = document.createElement("dialog");
 dialog.className = "ge-operation-dialog";
 const heading = document.createElement("h3");
 heading.textContent = title;
 const close = document.createElement("button");
 close.type = "button";
 close.textContent = "Fechar";
 close.onclick = () => dialog.close();
 const body = document.createElement("div");
 const note = document.createElement("p");
 note.setAttribute("role", "status");
 dialog.append(heading, body, note, close);
 document.body.append(dialog);
 dialog.addEventListener("close", () => dialog.remove(), { once: true });
 dialog.showModal();
 return { dialog, body, note, close };
}

async function geEditFinance(resource, id, detailsDialog) {
 const { dialog, body, note, close } = geWorkDialog("Editar lançamento");
 const path = "financeiro/" + resource + "/" + id;
 note.textContent = "Consultando dados atuais…";
 try {
   const { revision, data } = await geBlingJson(path + "/editar");
   if (!dialog.open) return;
   const form = document.createElement("form");
   const initial = {};
   const inputs = {};
   function field(key, label, input, value) {
     const wrap = document.createElement("label");
     wrap.textContent = label;
     wrap.append(input);
     form.append(wrap);
     input.value = initial[key] = value == null ? "" : String(value);
     inputs[key] = input;
   }
   for (const [key, label, type] of [
     ["vencimento", "Vencimento", "date"], ["valor", "Valor original (R$)", "number"],
     ["historico", "Histórico", "text"], ["numeroDocumento", "Número do documento", "text"],
   ]) {
     const input = document.createElement("input");
     input.type = type;
     input.required = key === "vencimento" || key === "valor";
     input.min = key === "valor" ? "0.01" : "";
     input.step = key === "valor" ? "0.01" : "";
     input.maxLength = 250;
     field(key, label, input, data[key]);
   }
   for (const [key, label, endpoint] of [
     ["categoria", "Categoria financeira", "categorias"],
     ["portador", "Conta financeira", "portadores"],
     ["formaPagamento", "Forma de pagamento", "formas"],
   ]) {
     const select = document.createElement("select");
     const value = data[key] == null ? "" : String(data[key]);
     select.append(new Option(value ? "Atual · " + value : "Sem vínculo", value));
     select.disabled = true;
     field(key, label, select, value);
     geBlingJson("consulta/" + endpoint + "?limite=100").then(({ data: rows }) => {
       if (!dialog.open) return;
       for (const row of rows) {
         const rowId = String(row.id);
         const name = row.descricao || row.nome || rowId;
         if (rowId === value) select.options[0].textContent = name;
         else select.append(new Option(name, rowId));
       }
       select.disabled = false;
     }).catch(() => {
       select.title = "Lista auxiliar indisponível. O valor atual será preservado.";
     });
   }
   const submit = document.createElement("button");
   submit.type = "submit";
   submit.textContent = "Salvar no ERP";
   form.append(submit);
   body.append(form);
   note.textContent = "";
   form.onsubmit = async event => {
     event.preventDefault();
     const changes = {};
     for (const [key, input] of Object.entries(inputs)) {
       if (input.value !== initial[key]) changes[key] = key === "valor" ? Number(input.value) : input.value;
     }
     if (!Object.keys(changes).length) { note.textContent = "Nenhuma alteração."; return; }
     if (!confirm("Salvar as alterações desta conta no ERP?")) return;
     submit.disabled = close.disabled = true;
     try {
       const result = await geBlingJson(path, { method: "PUT", body: { revision, changes } });
       form.remove();
       note.textContent = result.warning || "Alteração confirmada.";
       detailsDialog.close();
       if (geResource === resource) geLoad(resource, 1);
     } catch (error) {
       note.textContent = error.message;
       submit.disabled = false;
     } finally {
       close.disabled = false;
     }
   };
 } catch (error) {
   note.textContent = error.message;
 }
}

async function gePaymentDetails(resource, id, borderoId, detailsDialog) {
 const kind = resource === "pagar" ? "pagamento" : "recebimento";
 const { dialog, body, note, close } = geWorkDialog("Registro de " + kind);
 const path = "financeiro/" + resource + "/" + id + "/borderos/" + borderoId;
 note.textContent = "Conferindo a baixa no ERP…";
 try {
   const evidence = await geBlingJson(path);
   if (!dialog.open) return;
   note.textContent = "";
   const receipt = document.createElement("section");
   const money = value => value == null ? "—" : Number(value).toLocaleString("pt-BR", { style:"currency", currency:"BRL" });
   const fields = [
     ["Borderô", evidence.id], ["Conta", id], ["Data", evidence.data.split("-").reverse().join("/")],
     [resource === "pagar" ? "Fornecedor" : "Cliente", evidence.contato ?? "Contato " + evidence.contatoId],
     ["Documento", evidence.documento], ["Conta financeira", evidence.portador], ["Histórico", evidence.historico],
     ["Valor registrado", money(evidence.valorPago)], ["Juros", money(evidence.juros)],
     ["Desconto", money(evidence.desconto)], ["Acréscimo", money(evidence.acrescimo)], ["Tarifa", money(evidence.tarifa)],
   ];
   const list = document.createElement("dl");
   for (const [label, value] of fields) {
     const term = document.createElement("dt");
     const entry = document.createElement("dd");
     term.textContent = label;
     entry.textContent = value == null || value === "" ? "—" : String(value);
     list.append(term, entry);
   }
   receipt.append(list);
   const print = document.createElement("button");
   print.type = "button";
   print.textContent = "Imprimir recibo";
   print.onclick = () => {
     const tab = window.open("", "_blank");
     if (!tab) { note.textContent = "Permita a abertura da janela de impressão."; return; }
     const heading = tab.document.createElement("h1");
     heading.textContent = "Rodrinoxpro · Recibo de " + kind;
     tab.document.title = heading.textContent;
     tab.document.body.append(heading, tab.document.importNode(receipt, true));
     tab.print();
   };
   body.append(receipt);
   if (geCan("financeiro.exportar")) body.append(print);

   if (evidence.podeEstornar && geCan("financeiro.estornar")) {
     const reverse = document.createElement("button");
     reverse.type = "button";
     reverse.textContent = "Estornar baixa";
     reverse.onclick = async () => {
       if (!confirm("Estornar este " + kind + " no ERP? A baixa do borderô " + borderoId + " será excluída.")) return;
       reverse.disabled = print.disabled = close.disabled = true;
       try {
         const result = await geBlingJson(path, { method: "DELETE", body: { confirmar: true } });
         body.replaceChildren();
         note.textContent = result.warning || "Estorno confirmado pelo ERP.";
         detailsDialog.close();
         if (geResource === resource) geLoad(resource, 1);
       } catch (error) {
         note.textContent = error.message;
       } finally { close.disabled = false; }
     };
     body.append(reverse);
   }
 } catch (error) {
   note.textContent = error.message;
 }
}

async function geIntegrationStatus() {
 const { dialog, body, note } = geWorkDialog("Integração do ERP");
 note.textContent = "Consultando a conexão e as sincronizações…";
 try {
   const status = await geBlingJson("integracao/resumo");
   if (!dialog.open) return;
   note.textContent = status.authorized && status.configured ? "Aplicativo autorizado" : "Autorização pendente";
   const add = (tag, value, parent = body) => {
     const item = document.createElement(tag);
     item.textContent = value;
     parent.append(item);
     return item;
   };
   const date = value => value ? new Date(value).toLocaleString("pt-BR") : "—";
   const list = (title, values, empty) => {
     add("h4", title);
     if (!values.length) return add("p", empty);
     const ul = add("ul", "");
     for (const value of values) add("li", value, ul);
   };
   add("p", "Escopos: " + (status.scope || "A sessão OAuth não informou os escopos."));
   add("p", "Colaboradores vinculados: " + (status.registry ?? "Central ainda indisponível"));
   list("Períodos sincronizados", status.periods.map(period => {
     const label = period.resource === "pagar" ? "A pagar" : "A receber";
     const duration = period.durationMs == null ? "" :
       " · " + (period.durationMs / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " s";
     const state = period.refreshing ? " · Atualizando" : period.statusBling ? " · ERP " + period.statusBling : "";
     return label + " · " + period.from + " a " + period.to + " · " + date(period.updatedAt) +
       " · Títulos: " + (period.records ?? "—") + duration + state;
   }), "Nenhuma sincronização registrada.");
   list("Últimas operações", status.entries.map(entry => [
     date(entry.created_at), entry.operation, entry.resource, "Registro " + entry.record_id, "Usuário " + entry.user_id
   ].join(" · ")), "Nenhuma operação registrada.");
 } catch (error) {
   note.textContent = error.message;
 }
}

function geOfficialRegistry() {
 const { dialog, body, note } = geWorkDialog("Central de Cadastros Oficiais");
 const form = document.createElement("form");
 const intro = document.createElement("p");
 intro.textContent = "Vincule um colaborador já cadastrado a um contato do ERP. Confira o CPF no cadastro oficial de RH antes de confirmar.";
 const addSelect = (label, searchHandler) => {
   const wrapper = document.createElement("label");
   wrapper.textContent = label;
   const search = document.createElement("input");
   search.type = "search";
   search.maxLength = 160;
   search.placeholder = "Pesquisar por nome";
   wrapper.append(search);
   const find = document.createElement("button");
   find.type = "button";
   find.textContent = "Pesquisar";
   const options = document.createElement("select");
   options.size = 5;
   options.required = true;
   options.setAttribute("aria-label", label);
   find.onclick = async () => {
     find.disabled = true;
     options.replaceChildren();
     try {
       await searchHandler(search.value.trim(), options);
     } catch (error) { note.textContent = error.message; }
     finally { find.disabled = false; }
   };
   search.addEventListener("keydown", event => {
     if (event.key === "Enter") { event.preventDefault(); find.click(); }
   });
   form.append(wrapper, find, options);
   return { options, find };
 };
 const employee = addSelect("Colaborador da Rodrinoxpro", async (term, options) => {
   const result = await geBlingJson("cadastros-oficiais/colaboradores?" + new URLSearchParams({ pesquisa: term }));
   if (!dialog.open) return;
   for (const row of result.data) {
     const text = [row.nome, row.setor, row.ativo ? "" : "Inativo", row.blingId ? "Vinculado ao ERP · " + row.blingId : ""].filter(Boolean).join(" · ");
     const option = new Option(text, String(row.id));
     option.disabled = Boolean(row.blingId);
     options.append(option);
   }
   note.textContent = result.more ? "Mais de 50 colaboradores encontrados. Refine a pesquisa." : "";
 });
 const contact = addSelect("Contato no ERP", async (term, options) => {
   if (term.length < 2) { note.textContent = "Informe pelo menos dois caracteres para pesquisar no ERP."; return; }
   const { data } = await geBlingJson("consulta/contatos?" + new URLSearchParams({ pesquisa: term, limite: "50" }));
   if (!dialog.open) return;
   for (const row of data) {
     const document = String(row.numeroDocumento ?? "").replace(/\D/g, "");
     if (document.length !== 11 || row.situacao === "E") continue;
     options.append(new Option(row.nome + " · CPF final " + document.slice(-4) + " · ID " + row.id, String(row.id)));
   }
   note.textContent = options.length ? "" : "Nenhum contato de pessoa física encontrado nesta página.";
 });
 const cpfLabel = document.createElement("label");
 cpfLabel.textContent = "CPF do colaborador";
 const cpf = document.createElement("input");
 cpf.type = "text";
 cpf.inputMode = "numeric";
 cpf.maxLength = 20;
 cpf.autocomplete = "off";
 cpf.required = true;
 cpfLabel.append(cpf);
 const submit = document.createElement("button");
 submit.type = "submit";
 submit.textContent = "Vincular cadastros existentes";
 form.append(cpfLabel, submit);
 body.append(intro, form);
 employee.find.click();
 form.onsubmit = async event => {
   event.preventDefault();
   if (!employee.options.value || !contact.options.value || !confirm("Confirma que os dois registros correspondem à mesma pessoa?")) return;
   submit.disabled = true;
   try {
     await geBlingJson("cadastros-oficiais/colaboradores/" + employee.options.value + "/vinculo", {
       method: "POST", body: { blingId: contact.options.value, cpf: cpf.value, confirmar: true },
     });
     employee.options.selectedOptions[0].disabled = true;
     employee.options.selectedOptions[0].textContent += " · Vinculado";
     employee.options.selectedIndex = -1;
     cpf.value = "";
     note.textContent = "Vínculo confirmado.";
   } catch (error) {
     note.textContent = error.message;
   } finally {
     submit.disabled = false;
   }
 };
}

async function geCompareFinance(resource, from, to) {
 const { dialog, body, note } = geWorkDialog("Conciliação do período");
 note.textContent = "Comparando a sincronização do portal com a listagem atual no ERP…";
 try {
   const path = "financeiro/" + resource + "/conciliacao?" + new URLSearchParams({ from, to });
   let result;
   while (dialog.open) {
     result = await geBlingJson(path);
     if (!result.pending) break;
     if (result.total !== null) note.textContent = "Conferindo os saldos em aberto no ERP · " + result.checked + " de " + result.total;
     await new Promise(resolve => setTimeout(resolve, 3000));
   }
   if (!dialog.open) return;
   note.textContent = result.changes.length
     ? result.changes.length + " lançamentos com diferenças na listagem."
     : "Nenhuma diferença nos campos fornecidos pelas duas listagens.";
   const summary = document.createElement("p");
   summary.textContent = "Portal · " + result.savedCount + " registros em " +
     new Date(result.savedAt).toLocaleString("pt-BR") + " · ERP · " + result.currentCount + " registros";
   const criteria = document.createElement("p");
   criteria.textContent = "Comparação por ID, vencimento, situação, valor original e saldo dos títulos em aberto.";
   const money = value => value == null ? "—" : Number(value).toLocaleString("pt-BR", { style:"currency", currency:"BRL" });
   const balances = document.createElement("p");
   const describeOpen = value => value.count + " em aberto · " +
     (value.missing ? value.missing + " sem saldo informado" : money(value.balance));
   balances.textContent = "Portal · " + describeOpen(result.savedOpen) + " | ERP · " + describeOpen(result.currentOpen);
   body.append(summary, balances, criteria);
   const describe = row => row ? [row.vencimento, "Situação " + row.situacao, money(row.valor), "Saldo " + money(row.saldo)].join(" · ") : "—";
   const differences = document.createElement("ul");
   for (const item of result.changes) {
     const li = document.createElement("li");
     li.textContent = item.id + " · " + item.tipo + " | Portal " + describe(item.anterior) + " | ERP " + describe(item.atual);
     differences.append(li);
   }
   body.append(differences);
 } catch (error) {
   note.textContent = error.message;
 }
}




const geStockMenus = {
 estoqueMovimentos:["Lançamentos de estoque","estoques"], estoqueSugestoes:["Sugestão de Compras","estoques"],
 estoqueRecebimentos:["Check-in de Recebimentos","notasEntrada"], estoqueRelatorios:["Ver relatórios de compras e estoque","estoques"]
};
async function geOpenStockMenu(key) {
 const {body,note,dialog}=geWorkDialog(geStockMenus[key][0]);
 const admin=geCanView("integracaoBling");
 function button(text,fn) {
   const b=document.createElement("button"); b.type="button"; b.textContent=text;
   b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){note.textContent=e.message;}finally{b.disabled=false;}};
   return b;
 }
 function table(headers,rows) {
   const t=document.createElement("table"); t.className="ge-data-table";
   const head=t.createTHead().insertRow();
   for(const text of headers){const th=document.createElement("th");th.textContent=text;head.append(th);}
   const tbody=t.createTBody();
   for(const values of rows){const tr=tbody.insertRow();for(const v of values){const td=tr.insertCell();if(v instanceof Node)td.append(v);else td.textContent=v??"—";}}
   body.append(t);
 }
 async function report(type,page=1) {
   const result=await geBlingJson("consulta/"+type+"?pagina="+page+"&limite=30");
   body.replaceChildren(); reportOptions();
   if(type==="compras")table(["Pedido","Fornecedor","Data","Total"],result.data.map(r=>[r.numero,r.fornecedor?.nome,r.data,r.total??r.valor]));
   else table(["Produto","Código","Saldo físico","Disponível"],result.data.map(r=>[r.produto?.nome,r.produto?.codigo,r.saldoFisicoTotal,r.saldoVirtualTotal]));
   note.textContent="Página "+page+" · "+result.data.length+" registros";
   if(page>1)body.append(button("Anterior",()=>report(type,page-1)));
   if(result.hasMore)body.append(button("Próxima",()=>report(type,page+1)));
 }
 function reportOptions(){body.append(button("Pedidos de compra",()=>report("compras")),button("Saldo de estoque",()=>report("estoques")));}
 async function invoices(page=1) {
   const result=await geBlingJson("consulta/notasEntrada?pagina="+page+"&limite=20");
   body.replaceChildren();
   table(["Nota de entrada","Emissão","Fornecedor",""],result.data.map(r=>[r.numero,r.dataEmissao,r.contato?.nome,button("Conferir itens",()=>inspect(r.id,page))]));
   note.textContent="Página "+page+" · "+result.data.length+" notas";
   if(page>1)body.append(button("Anterior",()=>invoices(page-1)));
   if(result.hasMore)body.append(button("Próxima",()=>invoices(page+1)));
 }
 async function inspect(id,page) {
   const {data}=await geBlingJson("consulta/notasEntrada/"+id);
   body.replaceChildren();body.append(button("Voltar às notas",()=>invoices(page)));
   const items=data.itens||[], inputs=[];
   table(["Item","Quantidade na nota","Quantidade recebida"],items.map(v=>{
     const input=document.createElement("input"); Object.assign(input,{type:"number",step:"any",min:"0",required:true,disabled:!admin});inputs.push(input);
     return [v.descricao??v.codigo,v.quantidade,input];
   }));
   note.textContent="Conferência interna da nota "+data.numero;
   if(admin && items.length)body.append(button("Registrar conferência no portal",async()=>{
     if(!inputs.every(el=>el.reportValidity()))return;
     await geBlingJson("estoque/checkin/"+id,{method:"POST",body:{quantidades:inputs.map(el=>Number(el.value))}});
     body.replaceChildren(button("Voltar às notas",()=>invoices(page)));note.textContent="Recebimento conferido e registrado no portal.";
   }));
 }
 try{
   note.textContent="Consultando…";
   if(key==="estoqueRelatorios")return await report("compras");
   if(key==="estoqueRecebimentos")return await invoices();
   if(key==="estoqueSugestoes"){
     const result=await geBlingJson("estoque/reposicao");
     table(["Produto","Código","Saldo físico","Mínimo","Comprar para atingir o mínimo"],result.data.map(v=>[v.nome,v.codigo,v.saldo,v.minimo,v.comprar]));
     note.textContent=result.data.length+" produtos abaixo do mínimo. "+result.incompletos+" sem saldo ou mínimo informado.";
     return;
   }
   if(!admin){note.textContent="Seu perfil pode consultar saldos. O lançamento manual exige acesso administrativo.";body.append(button("Consultar saldos",()=>report("estoques")));return;}
   const deposits=await geBlingJson("consulta/depositos?limite=100");
   const form=document.createElement("form");body.append(form);
   const product=geOrderField(form,"ID do produto no ERP","text",{required:true,pattern:"[1-9][0-9]*"});
   form.append(geOrderPicker("compras","produtos","Pesquisar produto",item=>{product.value=item.id;}));
   function select(label,options){const l=document.createElement("label"),s=document.createElement("select");l.textContent=label;s.required=true;s.add(new Option("Selecione",""));for(const [key,name] of options)s.add(new Option(name,key));l.append(s);form.append(l);return s;}
   const deposit=select("Depósito",deposits.data.map(d=>[String(d.id),d.descricao]));
   const operation=select("Operação",[["E","Entrada"],["S","Saída"],["B","Balanço · definir saldo"]]);
   const qty=geOrderField(form,"Quantidade","number",{min:"0",step:"any",required:true});
   const obs=geOrderField(form,"Observações","text",{maxLength:500});
   const save=document.createElement("button");save.textContent="Registrar lançamento";form.append(save);
   note.textContent="O lançamento altera o estoque do produto no depósito selecionado.";
   const token=crypto.randomUUID();
   form.onsubmit=async e=>{e.preventDefault();if(save.disabled)return;save.disabled=true;try{
     await geBlingJson("estoque/lancamentos",{method:"POST",body:{chave:token,produto:product.value.trim(),deposito:deposit.value,operacao:operation.value,quantidade:Number(qty.value),observacoes:obs.value}});
     form.remove();note.textContent="Lançamento confirmado pelo ERP.";
   }catch(error){note.textContent=error.message;save.disabled=false;}};
 }catch(error){note.textContent=error.message;body.append(button("Tentar novamente",()=>{dialog.close();return geOpenStockMenu(key);}));}
}


function geProduction(view) {
  const make = (tag,text) => {
    const el=document.createElement(tag);
    if (text!=null) el.textContent=text;
    return el;
  };
  const permitted=geCan("estoque.gerirProducao");
  const photoLookups=new Map();
  function photo(id,name){
    const img=make("img");img.width=60;img.height=60;img.alt="";img.title=name||"Foto do equipamento";
    img.style.cssText="width:60px;height:60px;object-fit:contain;display:block;border:1px solid #dce3e5";img.referrerPolicy="no-referrer";
    const meta=images[id]??{},sources=[meta.imagem,...(meta.imagensAlternativas??[])].filter(Boolean);
    let fresh=false;
    const next=async()=>{
      if(!sources.length&&!fresh&&geCanView("produtos")){
        fresh=true;
        if(!photoLookups.has(id))photoLookups.set(id,geBlingJson("producao/produtos/"+id+"/foto").then(v=>v.urls).catch(()=>[]));
        sources.push(...await photoLookups.get(id));
        try{
          const local=await geBlingJson("catalogo/produtos/"+id+"/fotos");
          for(const file of local.data)sources.push("/colaborador/api/bling/catalogo/produtos/"+id+"/fotos/"+file.digest);
        }catch{}
      }
      if(sources.length){img.src=sources.shift();return;}
      img.replaceWith(make("small","Sem foto"));
    };
    img.onerror=next;void next();return img;
  }
  let page;
  function sheet(heading){
    page?.remove();page=make("section");page.className="ge-op-sheet";
    const bar=make("header");const h=make("h3",heading);
    const back=make("button","Voltar às ordens");back.type="button";back.onclick=backToList;
    bar.append(h,back);page.append(bar);for(const el of [head,cards,tools,note,wrap])el.hidden=true;
    view.append(page);return page;
  }
  function backToList(){page?.remove();page=null;for(const el of [head,cards,tools,note,wrap])el.hidden=false;}
  function field(parent,label,type,value=""){
    const l=make("label",label),e=make(type==="select"?"select":type==="textarea"?"textarea":"input");
    if(e.tagName==="INPUT")e.type=type;
    e.value=value;l.append(e);parent.append(l);return e;
  }
  function options(el,items,selected=""){
    el.replaceChildren(new Option("Selecione",""),...items.map(x=>new Option(x.nome||x.descricao||String(x.id),String(x.id))));
    if(selected)el.value=String(selected);
  }
  function action(label,fn){
    const b=make("button",label);b.type="button";b.onclick=fn;return b;
  }
  async function newOrder(){
    const next=rows.length?Math.max(...rows.map(r=>Number(r.numero)||0))+1:"";
    const host=sheet("Ordem de produção"+(next?" nº "+next:"")),form=make("form"),grid=make("div"),msg=make("p");
    host.classList.add("ge-op-create");
    const header=host.querySelector("header"),cancel=header.querySelector("button"),save=make("button","Salvar");
    cancel.textContent="Cancelar";save.type="submit";form.id="ge-op-new";save.setAttribute("form",form.id);header.append(save);
    grid.className="ge-create-fields";msg.setAttribute("role","status");host.append(form);
    form.append(make("small","(*) Campos obrigatórios"),make("h4","Dados gerais"),grid,msg);
    const searchBox=field(grid,"Item para produção *","search"),results=make("div");
    searchBox.placeholder="Pesquise o produto";searchBox.required=true;searchBox.parentNode.after(results);
    searchBox.parentNode.className="ge-op-wide";searchBox.parentNode.append(results);
    const product=make("input");product.type="hidden";form.append(product);
    const qty=field(grid,"Quantidade *","number","1"),orig=field(grid,"Depósito de origem *","select"),dest=field(grid,"Depósito de destino *","select");
    const owner=field(grid,"Responsável","text");owner.parentNode.className="ge-op-wide";
    const start=field(grid,"Previsão início","date"),end=field(grid,"Previsão término","date");
    field(grid,"Para","text","Estoque").readOnly=true;
    const comp=make("div"),history=make("div");comp.className=history.className="ge-create-panel";
    form.append(make("h4","Composição (insumos)"),comp,make("h4","Histórico"),history);
    const empty=()=>comp.replaceChildren(make("strong","Nenhum item registrado"),make("small","Selecione o item para produção para consultar os insumos."));
    empty();history.append(make("strong","Nenhum registro no histórico"));
    const more=make("details"),extra=make("div");extra.className="ge-create-fields";more.append(make("summary","Dados adicionais"),extra);form.append(more);
    const num=field(extra,"Número da OP","number",next),state=field(extra,"Situação inicial","select"),obs=field(extra,"Observações","textarea");
    for(const el of [num,qty,orig,dest,state])el.required=true;
    form.addEventListener("invalid",e=>{if(more.contains(e.target))more.open=true;},true);
    num.oninput=()=>header.querySelector("h3").textContent="Ordem de produção nº "+num.value;
    num.min="1";qty.min="0.0001";qty.step="any";owner.maxLength=120;obs.maxLength=5000;
    let serial=0,timer,components=[];
    function drawComponents(){
      const t=make("table"),head=t.createTHead().insertRow();
      for(const label of ["Nº","Código","Insumo (matéria-prima)","Unidade","Qtde un.","Qtde total"])head.append(make("th",label));
      const body=t.createTBody();
      components.forEach((c,i)=>{const row=body.insertRow();for(const v of [i+1,c.produto.codigo,c.produto.nome||c.produto.id,c.produto.unidade,c.quantidade,Number(qty.value)*c.quantidade])row.insertCell().textContent=typeof v==="number"?v.toLocaleString("pt-BR"):v??"—";});
      comp.replaceChildren(t);
    }
    qty.oninput=()=>{if(components.length)drawComponents();};
    searchBox.oninput=()=>{
      const version=++serial,q=searchBox.value.trim();clearTimeout(timer);product.value="";components=[];results.replaceChildren();empty();
      searchBox.setCustomValidity("Selecione um produto da pesquisa.");if(q.length<2)return;
      timer=setTimeout(async()=>{
        try{
          const found=await geBlingJson("producao/produtos?nome="+encodeURIComponent(q));if(version!==serial)return;
          for(const item of found.data)results.append(action([item.codigo,item.nome].filter(Boolean).join(" · "),async()=>{
            ++serial;product.value=item.id;searchBox.value=item.nome;searchBox.setCustomValidity("");results.replaceChildren();msg.textContent="";comp.textContent="Carregando insumos…";
            try{
              const reply=await geBlingJson("producao/produtos/"+item.id+"/composicao");
              const list=await Promise.all(reply.data.map(async c=>{
                const base=c.produto||{};if(base.nome||!base.id)return {...c,produto:base};
                const ficha=await geBlingJson("catalogo/produtos/"+base.id+"/ficha").catch(()=>({}));
                return {...c,produto:{...base,...ficha.data}};
              }));
              if(product.value!==String(item.id))return;
              components=list;if(list.length)drawComponents();else comp.textContent="Nenhum insumo cadastrado para este produto.";
            }catch(e){if(product.value===String(item.id))comp.textContent=e.message;}
          }));
          msg.textContent=found.data.length?"":"Nenhum produto com composição encontrado.";
        }catch(e){if(version===serial)msg.textContent=e.message;}
      },300);
    };
    const ticket=crypto.randomUUID();
    form.onsubmit=async e=>{e.preventDefault();if(save.disabled)return;save.disabled=true;
      try{
        const v=await geBlingJson("producao/operacoes",{method:"POST",body:{ticket,acao:"criar",numero:Number(num.value),produto:Number(product.value),quantidade:Number(qty.value),origem:Number(orig.value),destino:Number(dest.value),inicio:start.value,fim:end.value,responsavel:owner.value,obs:obs.value,situacao:Number(state.value)}});
        if(host.isConnected){backToList();await load();note.textContent="Ordem de produção confirmada pelo ERP"+(v.id?" · ID "+v.id:"");}
      }catch(err){msg.textContent=err.message;save.disabled=false;}
    };
    try{
      const [dep,st]=await Promise.all([geBlingJson("consulta/depositos?limite=100"),geBlingJson("producao/situacoes")]);
      const geral=dep.data.find(d=>normalize(d.descricao||d.nome)==="geral")?.id;options(orig,dep.data,geral);options(dest,dep.data,geral);options(state,st.data,st.data.find(s=>normalize(s.nome)==="nao iniciado")?.id);
    }catch(err){msg.textContent=err.message;msg.append(action("Reabrir formulário",newOrder));}
  }
  function barcode(value){
    const text=String(value??"");
    if(!/^[ -~]{1,80}$/.test(text))return null;
    const widths="212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112".split(" ");
    const codes=Array.from(text,c=>c.charCodeAt(0)-32);
    const check=codes.reduce((sum,c,i)=>sum+c*(i+1),104)%103;
    const bars=make("div");bars.title=text;bars.setAttribute("aria-label","Código de barras "+text);
    bars.style.cssText="display:flex;align-items:stretch;background:white;height:36px;width:max-content;padding:0 12px";
    for(const code of [104,...codes,check,106]){
      Array.from(widths[code],(w,i)=>{const bar=make("span");bar.style.cssText="width:"+w+"px;background:"+(i%2?"white":"black");bars.append(bar);});
    }
    return bars;
  }
  async function showOrder(r){
    const host=sheet("Ordem de produção nº "+r.numero),toolbar=make("div"),msg=make("p");
    toolbar.className="ge-op-actions";host.append(toolbar,msg);
    toolbar.append(action("Imprimir",()=>window.print()));
    const line=(label,value,parent)=>{const box=make("div");box.append(make("small",label),make("strong",value??"—"));parent.append(box);};
    const tableFor=(headers,parent)=>{const t=make("table");t.className="ge-data-table";const tr=t.createTHead().insertRow();headers.forEach(h=>tr.append(make("th",h)));parent.append(t);return t.createTBody();};
    const addRow=(body,values)=>{const tr=body.insertRow();for(const v of values)tr.insertCell().textContent=v??"—";};
    try{
      const order=(await geBlingJson("consulta/ordensProducao/"+r.id)).data;
      const dep=(await geBlingJson("consulta/depositos?limite=100").catch(()=>({data:[]}))).data;
      const depName=id=>dep.find(d=>String(d.id)===String(id))?.descricao??id;
      const bars=barcode(order.codigoBarras);if(bars)host.append(bars);host.append(make("h4","Dados gerais"));const fmt=n=>typeof n==="number"?n.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:4}):"—";
      for(const item of order.itens??[]){
        const p=item.produto??{},grid=make("div");grid.className="ge-op-grid";host.append(grid);
        if(p.id)grid.append(photo(p.id,p.nome));
        const info=geCanView("produtos")?(await geBlingJson("catalogo/produtos/"+p.id+"/ficha").catch(()=>({}))).data??{}:{};
        const stock=async ids=>(await geBlingJson("consulta/estoques?ids="+ids.join(",")).catch(()=>({data:[]}))).data;
        const balance=(await stock([p.id]))[0]?.depositos?.find(d=>String(d.id)===String(order.deposito?.idDestino))?.saldoFisico;
        for(const [k,v] of [["Item para produção",p.nome],["Código",p.codigo],["Para",order.vendas?.length?"Pedido de venda":"Estoque"],["Responsável",order.responsavel],["Quantidade (meta)",fmt(item.quantidade)],["Unidade",info.unidade],["Depósito de origem",depName(order.deposito?.idOrigem)],["Depósito de destino",depName(order.deposito?.idDestino)],["Previsão inicial",date(order.dataPrevisaoInicio)],["Previsão final",date(order.dataPrevisaoFinal)],["Início",date(order.dataInicio)],["Fim",date(order.dataFim)],["Estoque atual",fmt(balance)],["Estoque previsto após a produção",fmt(typeof balance==="number"&&!validDate(order.dataFim)?balance+item.quantidade:null)],["Situação",status(order)]])line(k,v,grid);
        host.append(make("h4","Composição (insumos)"));let components=info.estrutura?.componentes??[];
        if(!components.length && p.id && geCanView("produtos"))components=(await geBlingJson("producao/produtos/"+p.id+"/composicao").catch(()=>({data:[]}))).data;
        const tbody=tableFor(["Nº","Código","Insumo (matéria-prima)","Localização","Unidade","Qtde un.","Qtde total","Estoque atual","Estoque previsto após consumo"],host);
        for(const [i,c] of components.entries()){
          const id=c.produto?.id;if(!id)continue;
          const [detail,balances]=await Promise.all([geBlingJson("catalogo/produtos/"+id+"/ficha").catch(()=>({})),stock([id])]);
          const d=detail.data??{},onHand=balances[0]?.depositos?.find(x=>String(x.id)===String(order.deposito?.idOrigem))?.saldoFisico;
          addRow(tbody,[i+1,d.codigo,d.nome??c.produto.nome,d.estoque?.localizacao,d.unidade,fmt(c.quantidade),fmt(c.quantidade*item.quantidade),fmt(onHand),fmt(typeof onHand==="number"&&!validDate(order.dataFim)?onHand-c.quantidade*item.quantidade:null)]);
        }
        if(!components.length)host.append(make("p","Composição indisponível na ficha consultada."));
      }
      host.append(make("h4","Observações"),make("p",order.observacoes||"—"),make("h4","Histórico"));
      const hist=tableFor(["Data","Hora","Qtde","Observações","Usuário","Situação"],host);
      for(const h of order.historico??[])addRow(hist,[date(h.data),h.hora,h.quantidade,h.observacoes,h.usuario?.nome??h.usuario,h.situacao?.nome??h.situacao]);
      if(!hist.rows.length)host.append(make("p","O ERP não retornou histórico para esta ordem."));
      if(!permitted)return;
      const states=(await geBlingJson("producao/situacoes")).data;
      const st=field(toolbar,"Etapa","select");options(st,states,order.situacao?.id);
      let busy=false;
      async function change(acao,label,target,partial){
        if(busy)return;
        const modal=geWorkDialog(label+" · OP "+order.numero);
        const qty=partial?field(modal.body,"Quantidade entregue","number"):null;
        if(qty){qty.min="0.0001";qty.step="any";qty.required=true;}
        const obs=field(modal.body,"Observações","textarea");
        const ticket=crypto.randomUUID();const confirm=action("Confirmar",async()=>{
          if(busy||qty&&!qty.reportValidity())return;busy=true;confirm.disabled=true;
          try{await geBlingJson("producao/operacoes",{method:"POST",body:{ticket,acao,id:Number(order.id),situacao:Number(target),obs:obs.value,quantidade:qty?Number(qty.value):undefined}});modal.dialog.close();backToList();await load();}
          catch(err){modal.note.textContent=err.message;}finally{busy=false;confirm.disabled=false;}
        });modal.body.append(confirm);
      }
      toolbar.append(action("Alterar etapa",()=>st.value&&change("situacao","Alterar etapa",st.value)));
      for(const [label,pattern,partial] of [["Pausar",/paus/,false],["Entrega parcial",/entrega parcial/,true],["Finalizar",/^finalizad[oa]$/,false]]){
        const target=states.find(s=>pattern.test(normalize(s.nome)));
        if(target)toolbar.append(action(label,()=>change("situacao",label,target.id,partial)));
      }
      toolbar.append(action("Excluir ordem",()=>change("excluir","Excluir ordem")));
    }catch(err){msg.textContent=err.message;}
  }
  const colors=["#66747b","#227591","#b03b36","#946514","#266978","#34774c","#217046"];
  const states=["Não iniciado","Em produção","Atrasado","Pausado","Entrega parcial","Finalizado parcialmente","Finalizado"];
  const validDate=v=>typeof v==="string" && /^\d{4}-\d{2}-\d{2}/.test(v) && !v.startsWith("0000");
  const date=v=>validDate(v)?v.slice(0,10).split("-").reverse().join("/"):"—";
  const normalize=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const status=r=>r.situacao?.nome || r.situacao?.descricao || (typeof r.situacao==="string"?r.situacao:"");
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  function group(r) {
    const value=normalize(status(r));
    if (/parcial/.test(value)) return /finaliz/.test(value)?5:4;
    if (/finaliz|concluid/.test(value)||validDate(r.dataFim)) return 6;
    if (/paus/.test(value)) return 3;
    if (/atras/.test(value)||(validDate(r.dataPrevisaoFinal)&&r.dataPrevisaoFinal.slice(0,10)<today)) return 2;
    if (/nao inici/.test(value)) return 0;
    if (/produ[cç]ao|andamento/.test(value)||validDate(r.dataInicio)) return 1;
    return -1;
  }
  view.style.cssText="overflow:auto;min-height:0;background:#f8fafb;padding:16px;color:#243c49";
  const head=make("header"),cards=make("div"),tools=make("div"),table=make("table"),note=make("p");
  head.style.cssText=tools.style.cssText="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px";
  cards.style.cssText="display:grid;grid-template-columns:repeat(auto-fit,minmax(115px,1fr));gap:8px;margin:14px 0";
  const title=make("h3","Ordens de produção");title.style.marginRight="auto";
  const create=action("Nova ordem de produção",newOrder);create.hidden=!permitted;create.style.cssText="background:#25884b;color:white;border-radius:5px;padding:9px 14px;text-decoration:none";
  head.append(title,create);
  const search=make("input");search.type="search";search.placeholder="Produto, código ou número da ordem";search.setAttribute("aria-label",search.placeholder);
  const refresh=make("button","Atualizar");tools.append(search,refresh);
  table.className="ge-data-table";table.style.cssText="min-width:960px;background:white;width:100%";
  const tr=table.createTHead().insertRow();
  for(const name of ["Nº","Foto","Produto / equipamento","Código","Qtde.","Previsão inicial","Previsão final","Data início","Data fim","Situação",""])tr.append(make("th",name));
  const body=table.createTBody(),wrap=make("div");wrap.style.overflowX="auto";wrap.append(table);
  const style=make("style");style.textContent=`
  #ge-live .ge-production{container-type:inline-size}
  .ge-production button,.ge-production input,.ge-production select,.ge-production textarea{font:inherit}
  .ge-production button{cursor:pointer;border:1px solid #d6e0df;background:white;border-radius:6px;padding:7px 12px}
  .ge-production .ge-op-sheet{margin:12px auto;background:#fff;padding:clamp(12px,2vw,26px);max-width:1500px;overflow:auto}
  .ge-op-sheet header,.ge-op-actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
  .ge-op-sheet header{justify-content:space-between}.ge-op-sheet h4{margin:22px 0 12px}
  .ge-op-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));align-items:end;gap:14px;margin:16px 0}
  .ge-op-grid small,.ge-op-grid strong,.ge-op-sheet label{display:block}
  .ge-op-sheet label input,.ge-op-sheet label select,.ge-op-sheet label textarea{display:block;width:100%;box-sizing:border-box;padding:8px;border:1px solid #d6e0df;border-radius:5px}
  .ge-op-create header h3{margin-right:auto;font-size:24px}.ge-op-create header button{min-width:110px;border:1px solid #319960;border-radius:6px;padding:8px;background:white;color:#247749}.ge-op-create header button[type=submit]{background:#25894e;color:white}
  .ge-op-create form>small{display:block;text-align:right;margin:9px 0}.ge-create-fields{display:grid;grid-template-columns:minmax(210px,3fr) repeat(3,minmax(115px,1fr));gap:12px}.ge-create-fields label{min-width:0;position:relative}.ge-create-fields label>div:not(:empty){position:absolute;z-index:2;width:100%;max-height:230px;overflow:auto;background:white;border:1px solid #cbd7ce}.ge-create-fields label>div button{display:block;width:100%;text-align:left;padding:9px}.ge-create-panel{border:1px solid #d4ded8;min-height:140px;display:grid;align-content:center;justify-items:center;gap:8px;overflow:auto}.ge-create-panel strong{color:#298950}.ge-create-panel table{width:100%;text-align:left}.ge-create-panel td,.ge-create-panel th{padding:8px}.ge-op-create details{margin-top:18px}.ge-op-create details summary{cursor:pointer}.ge-op-create details[open] summary{margin-bottom:12px}
  @media(max-width:1050px){.ge-create-fields{grid-template-columns:repeat(2,minmax(0,1fr))}.ge-op-wide{grid-column:1/-1}}@media(max-width:600px){.ge-create-fields{grid-template-columns:minmax(0,1fr)}}
  @media print{body:has(.ge-op-sheet) *{visibility:hidden}.ge-op-sheet,.ge-op-sheet *{visibility:visible!important}.ge-op-sheet{position:absolute;left:0;top:0;width:100%}.ge-op-sheet button,.ge-op-actions{display:none!important}}
  `;note.setAttribute("role","status");view.replaceChildren(style,head,cards,tools,note,wrap);
  let rows=[],images={},selected=-1,revision=0,mode="Tabela";
  for(const [name,glyph] of [["Tabela","▦"],["Lista compacta","☷"],["Agenda","▤"]]){
    const b=action(glyph,()=>{mode=name;draw();});b.title=name;b.setAttribute("aria-label",name);tools.append(b);
  }
  function draw() {
    cards.replaceChildren();body.replaceChildren();
    const query=normalize(search.value.trim());
    states.forEach((name,i)=>{
      const btn=make("button");btn.type="button";btn.setAttribute("aria-pressed",String(selected===i));
      btn.style.cssText="padding:10px;background:white;border:1px solid "+(selected===i?colors[i]:"#dce5e8")+";border-radius:6px";
      const count=make("strong",rows.filter(r=>group(r)===i).length);count.style.cssText="display:block;font-size:30px;font-weight:500";
      const label=make("span",name);label.style.cssText="display:block;margin-top:10px;border-radius:12px;padding:3px;color:white;background:"+colors[i];btn.append(count,label);
      btn.onclick=()=>{selected=selected===i?-1:i;draw();};cards.append(btn);
    });
    let lastDate;
    const ordered=mode==="Agenda"?[...rows].sort((a,b)=>String(a.dataPrevisaoInicio??"").localeCompare(String(b.dataPrevisaoInicio??""))):rows;
    for(const r of ordered){
      if(selected!==-1&&group(r)!==selected)continue;
      for(const item of r.itens?.length?r.itens:[{}]){
        const p=item.produto??{},name=p.nome||p.descricao||item.descricao;
        if(!normalize([r.numero,r.codigoBarras,p.codigo,name].join(" ")).includes(query))continue;
        if(mode==="Agenda" && lastDate!==date(r.dataPrevisaoInicio)){lastDate=date(r.dataPrevisaoInicio);const day=body.insertRow().insertCell();day.colSpan=11;day.textContent="Previsão inicial · "+lastDate;day.style.background="#eef4f5";}
        const row=body.insertRow();row.insertCell().textContent=r.numero??"—";
        const pic=row.insertCell(),url=images[p.id]?.imagem;
        if(mode!=="Lista compacta" && p.id && (url || geCanView("produtos")))pic.append(photo(p.id,name));else pic.textContent="—";
        for(const v of [name,p.codigo,item.quantidade,date(r.dataPrevisaoInicio),date(r.dataPrevisaoFinal),date(r.dataInicio),date(r.dataFim)])row.insertCell().textContent=v??"—";
        const badge=make("span",status(r)||"—");badge.style.cssText="display:inline-block;padding:3px 8px;color:white;border-radius:12px;background:"+( /^#[a-f0-9]{6}$/i.test(r.situacao?.cor)?r.situacao.cor: /limpeza/i.test(status(r))?"#2616ba":colors[states.findIndex(s=>normalize(s)===normalize(status(r)))]||"#486181");
        row.insertCell().append(badge);const b=make("button","Abrir");b.onclick=()=>showOrder(r);row.ondblclick=()=>showOrder(r);row.insertCell().append(b);
      }
    }
    if(!body.rows.length){const cell=body.insertRow().insertCell();cell.colSpan=11;cell.textContent="Nenhuma ordem para exibir.";}
  }
  async function load(){
    const version=++revision,active=()=>version===revision&&view.isConnected;
    refresh.disabled=true;note.textContent="Consultando ordens…";
    try{
      const all=[],seen=new Set();
      for(let page=1;;page++){
        const res=await geBlingJson("consulta/ordensProducao?limite=100&pagina="+page);
        if(!active())return;
        for(const r of res.data){if(seen.has(r.id))throw Error("A consulta repetiu uma ordem. Atualize a lista.");seen.add(r.id);all.push(r);}
        if(!res.hasMore||!res.data.length)break;
      }
      rows=all;images={};draw();let missing=0;
      for(const r of rows){
        if(!active())return;
        if(!r.itens?.length || !r.itens.every(it=>it.produto?.nome)){
          try{const {data}=await geBlingJson("consulta/ordensProducao/"+r.id);Object.assign(r,data);}catch{missing++;}
        }
      }
      if(!active())return;draw();
      if(geCanView("produtos")){
        const ids=[...new Set(rows.flatMap(r=>(r.itens??[]).map(i=>i.produto?.id)).filter(Boolean))];
        for(let i=0;i<ids.length;i+=6){
          const result=await geBlingJson("catalogo/produtos/detalhes?ids="+ids.slice(i,i+6).join(","));
          if(!active())return;Object.assign(images,result.data);
        }
      }
      draw();note.textContent=rows.length+" ordens"+(missing?" · "+missing+" com detalhes indisponíveis":"");
    }catch(e){if(active())note.textContent=e.message;}finally{if(active())refresh.disabled=false;}
  }
  search.oninput=draw;refresh.onclick=load;void load();
  return {refresh:load,dispose:()=>{revision++;}};
}

