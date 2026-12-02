import { contarEntradaContato } from "./email-corporativo.js";
import { pedidoMode, pedidoPermissions } from "./central-pedidos-access.js";
import { statsPedidos } from "./central-pedidos.js";
import { ensurePedidosSchema } from "../migrations/20261201-central-pedidos.js";
import { Router } from "express";
import { exigir } from "./auth.js";
import { q } from "./db.js";
import { podeAcessarMenu, resolve } from "./menu-permissoes.js";
const router=Router();
const cache=new Map(), pending=new Map();
async function cached(key,ttl,load){
 const old=cache.get(key);if(old&&Date.now()-old.at<ttl)return {...old,stale:false};
 if(pending.has(key))return pending.get(key);
 const job=(async()=>{try{const value=await load();const entry={value,at:Date.now()};cache.set(key,entry);return {...entry,stale:false}}catch{return old?{...old,stale:true}:{value:null,at:null,stale:true}}finally{pending.delete(key)}})();
 pending.set(key,job);return job;
}
async function request(url){const r=await fetch(url,{signal:AbortSignal.timeout(10000),headers:{"User-Agent":"Rodrinoxpro Monitoramento/1.0"}});if(!r.ok)throw Error("Fonte indisponivel");return r}
function decode(s){return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").replace(/<[^>]*>/g,"").replace(/&(?:amp|lt|gt|quot|apos|#39);/g,x=>({"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'","&#39;":"'"}[x])).trim()}
async function rss(url){const xml=await (await request(url)).text();const items=[...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].slice(0,8).map(m=>({title:decode(m[1].match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||""),date:decode(m[1].match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1]||"")})).filter(x=>x.title);if(!items.length)throw Error("RSS vazio");return items}
router.get("/externos",exigir("painel"),async(req,res,next)=>{try{
 const rules=await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao='monitoramento'");
 if(!resolve(req.usuario,rules).monitoramento)return res.sendStatus(403);
 const [weather,fx,economia,regional]=await Promise.all([
 cached("weather",900000,async()=>{const d=await(await request("https://api.open-meteo.com/v1/forecast?latitude=-23.19&longitude=-46.88&current=temperature_2m&timezone=America%2FSao_Paulo")).json();const n=d.current?.temperature_2m;if(!Number.isFinite(n))throw Error();return n}),
 cached("fx",300000,async()=>{try{const d=await(await request("https://economia.awesomeapi.com.br/json/last/USD-BRL")).json();const n=Number(d.USDBRL?.bid);if(!Number.isFinite(n)||n<=0)throw Error();return n}catch{const d=await(await request("https://api.frankfurter.dev/v1/latest?base=USD&symbols=BRL")).json();const n=Number(d.rates?.BRL);if(!Number.isFinite(n)||n<=0)throw Error();return n}}),
 cached("economia",300000,()=>rss("https://g1.globo.com/rss/g1/economia/")),
 cached("regional",300000,()=>rss("https://g1.globo.com/rss/g1/sp/sorocaba-jundiai/"))
 ]);res.set("Cache-Control","no-store").json({weather,fx,economia,regional});
}catch(e){next(e)}});
router.get("/projetos",exigir("painel"),async(req,res,next)=>{try{
 const rules=await q("SELECT escopo,alvo,botao,permitido FROM menu_permissoes WHERE botao='monitoramento'");
 if(!resolve(req.usuario,rules).monitoramento)return res.sendStatus(403);
 const [row]=await q("SELECT state_json FROM rp_task_board WHERE id=1");
 if(!row)return res.json({projetos:null,tarefas:null,concluidas:null,progresso:null});
 const state=JSON.parse(row.state_json);
 const ids=new Set(state.projects.filter(p=>(p.visibility===undefined||p.visibility==="shared")&&!p.archived&&!p.archivedAt).map(p=>String(p.id)));
 const tasks=state.tasks.filter(t=>ids.has(String(t.projectId)));
 const done=tasks.filter(t=>t.status==="concluida").length;
 res.set("Cache-Control","no-store").json({projetos:ids.size,tarefas:tasks.length,concluidas:done,progresso:tasks.length?Math.round(done/tasks.length*100):null});
}catch(e){next(e)}});
router.get("/central-pedidos", exigir("painel"), async (req, res, next) => {
  try {
    if (req.query.modo !== pedidoMode()) return res.sendStatus(404);
    if (!await podeAcessarMenu(req.usuario, "monitoramento")) return res.sendStatus(403);
    await ensurePedidosSchema();
    const { hoje, mes, ano, novo, pcp, producao, expedicao } = await statsPedidos(req.usuario.id);
    res.set("Cache-Control", "no-store").json({
      hoje, mes, ano, abrir: Boolean((await pedidoPermissions(req.usuario)).visualizar), pendentes: novo, producao: pcp + producao + expedicao,
    });
  } catch (error) { next(error); }
});
router.get("/entrada-contato", exigir("painel"), async (req,res,next) => {
  try {
    if (!await podeAcessarMenu(req.usuario,"monitoramento")) return res.sendStatus(403);
    res.set("Cache-Control","no-store").json(await contarEntradaContato());
  } catch(error){next(error);}
});
export default router;
