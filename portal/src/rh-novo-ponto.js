import multer from "multer";
import { q, transaction, auditar } from "./db.js";
import { parseEvo, sha256 } from "./rh-novo-ponto-parser.js";
let schema;
function prepare(){return schema??=(async()=>{
 await q(`CREATE TABLE IF NOT EXISTS rp_rh_novo_ponto_lotes (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, serial VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 checksum CHAR(64) CHARACTER SET ascii NOT NULL, arquivo MEDIUMBLOB NOT NULL, total INT NOT NULL,
 novos INT NOT NULL DEFAULT 0, autor INT NOT NULL, criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY lote_arquivo (serial,checksum)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await q(`CREATE TABLE IF NOT EXISTS rp_rh_novo_ponto_marcacoes (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, lote_id BIGINT UNSIGNED NOT NULL, serial VARCHAR(64) NOT NULL,
 chave CHAR(64) CHARACTER SET ascii NOT NULL UNIQUE, numero VARCHAR(12) NOT NULL, terminal VARCHAR(12) NOT NULL,
 identificador VARCHAR(64) NOT NULL, nome VARCHAR(200) NOT NULL, evento VARCHAR(64) NOT NULL, modo VARCHAR(32) NOT NULL,
 horario DATETIME NOT NULL, INDEX(horario,id), INDEX(serial,identificador,horario),
 FOREIGN KEY(lote_id) REFERENCES rp_rh_novo_ponto_lotes(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
})().catch(e=>{schema=null;throw e;});}
export function mountNovoPonto(router,{exigirEquipe,requireAction,limiteEscrita,wrap}){
 const upload=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:5*1024*1024,fields:1,fieldSize:128,parts:3}}).single("arquivo");
 router.get("/novo-ponto",exigirEquipe,wrap(async(req,res)=>{
   await prepare();
   const [totais]=await q("SELECT COUNT(*) AS total,COUNT(DISTINCT serial,identificador) AS colaboradores,COUNT(DISTINCT serial) AS terminais FROM rp_rh_novo_ponto_marcacoes");
   const ultimos=await q("SELECT serial,terminal,identificador,nome,evento,modo,DATE_FORMAT(horario,'%Y-%m-%d %H:%i:%s') AS horario FROM rp_rh_novo_ponto_marcacoes ORDER BY horario DESC,id DESC LIMIT 100");
   const lotes=await q("SELECT id,serial,total,novos,DATE_FORMAT(criado_em,'%Y-%m-%d %H:%i:%s') AS criado_em FROM rp_rh_novo_ponto_lotes ORDER BY id DESC LIMIT 20");
   res.json({totais,ultimos,lotes,automatico:false,modo:"homologacao"});
 }));
 router.post("/novo-ponto/importar",exigirEquipe,requireAction("rh.gerenciar","criar"),limiteEscrita,upload,wrap(async(req,res)=>{
   const serial=String(req.body?.serial||"").trim().toUpperCase(),buffer=req.file?.buffer;
   let rows;try{rows=parseEvo(buffer,serial);}catch(e){return res.status(400).json({erro:e.message});}
   await prepare();
   const checksum=sha256(buffer);
   const repetir=async()=> (await q("SELECT id,total,novos FROM rp_rh_novo_ponto_lotes WHERE serial=? AND checksum=?",[serial,checksum]))[0];
   const existing=await repetir();if(existing)return res.json({total:existing.total,novos:0,repetido:true});
   try{
     const result=await transaction(async execute=>{
       const lote=await execute("INSERT INTO rp_rh_novo_ponto_lotes (serial,checksum,arquivo,total,autor) VALUES (?,?,?,?,?)",[serial,checksum,buffer,rows.length,req.usuario.id]);
       let novos=0;
       for(const r of rows){
         try{await execute("INSERT INTO rp_rh_novo_ponto_marcacoes (lote_id,serial,chave,numero,terminal,identificador,nome,evento,modo,horario) VALUES (?,?,?,?,?,?,?,?,?,?)",[lote.insertId,serial,r.key,r.no,r.terminal,r.employee,r.name,r.event,r.mode,r.datetime]);novos++;}
         catch(e){if(e.code!=="ER_DUP_ENTRY")throw e;}
       }
       await execute("UPDATE rp_rh_novo_ponto_lotes SET novos=? WHERE id=?",[novos,lote.insertId]);
       await auditar(req.usuario.id,"rh_novo_ponto_importacao","lote="+lote.insertId+"; total="+rows.length+"; novos="+novos,req.ip,execute);
       return {total:rows.length,novos,repetido:false};
     });res.status(201).json(result);
   }catch(e){if(e.code==="ER_DUP_ENTRY"){const x=await repetir();if(x)return res.json({total:x.total,novos:0,repetido:true});}throw e;}
 }));
}
