import helmet from "helmet";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const security = helmet({contentSecurityPolicy:{directives:{scriptSrc:["'self'","'unsafe-inline'"],imgSrc:["'self'","data:"],styleSrc:["'self'","'unsafe-inline'"]}}});
export default function tvapp(req,res){
  security(req,res,()=>{
    for(const path of [".output/public/colaborador/tvapp-original.html","public/colaborador/tvapp-original.html","portal/public/tvapp-original.html"].map(p=>resolve(p))){
      let html;
      try{html=readFileSync(path);}catch(err){if(err.code==="ENOENT")continue;throw err;}
      res.statusCode=200;
      res.setHeader("Content-Type","text/html; charset=utf-8");
      res.setHeader("Cache-Control","no-store");
      res.end(html);
      return;
    }
    res.statusCode=503;
    res.end("Central de instalação indisponível.");
  });
}
