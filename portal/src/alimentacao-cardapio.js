import { q, transaction, auditar } from "./db.js";
import { ensureAlimentacaoSchema } from "./alimentacao-schema.js";
import sharp from "sharp";
import multer from "multer";
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
export const hojeAlimentacao=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
const ident=v=>{if(!/^[1-9][0-9]{0,17}$/.test(String(v)))fail("Identificador inválido.");return String(v);};
const diaSemana=v=>{if(!Number.isInteger(v)||v<0||v>6)fail("Dia da semana inválido.");return v;};
const hora=v=>{if(!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v||""))fail("Horário inválido.");return v;};
const texto=(v,max,obrigatorio=true)=>{if(typeof v!=="string"||v.length>max||(obrigatorio&&!v.trim()))fail("Preencha os campos corretamente.");return v.trim();};
const preco=v=>{if(!/^\d{1,8}(?:\.\d{1,2})?$/.test(String(v))||Number(v)<=0)fail("Preço inválido.");return String(v);};
export const receberFotoCatalogo=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:6}}).single("foto");
async function fotoNormalizada(file){
 if(!file)return null;
 if(!["image/jpeg","image/png","image/webp"].includes(file.mimetype))fail("Envie uma imagem JPG, PNG ou WebP.");
 try{return await sharp(file.buffer,{limitInputPixels:16000000}).rotate().resize(480,360,{fit:"inside",withoutEnlargement:true}).jpeg({quality:80}).toBuffer();}
 catch{fail("Imagem inválida.");}
}
// A agenda recorrente só materializa o dia corrente. Publicações manuais continuam prioritárias.
export async function sincronizarDia(run,dia=hojeAlimentacao(),restauranteId=null){
 const filtro=restauranteId===null?"":" AND r.restaurante_id=?";
 const args=restauranteId===null?[]:[restauranteId];
 await run("UPDATE alimentacao_cardapios c JOIN alimentacao_refeicoes r ON r.id=c.refeicao_id JOIN alimentacao_restaurantes f ON f.id=r.restaurante_id LEFT JOIN alimentacao_cardapio_semanal s ON s.refeicao_id=r.id AND s.semana=WEEKDAY(c.dia) LEFT JOIN alimentacao_indisponibilidades x ON x.refeicao_id=r.id AND x.dia=c.dia SET c.publicado=IF(s.refeicao_id IS NOT NULL AND r.ativo=1 AND f.ativo=1 AND x.refeicao_id IS NULL,1,0),c.limite=IF(s.refeicao_id IS NULL,c.limite,TIMESTAMP(c.dia,s.hora)),c.preco=IF(NOT EXISTS(SELECT 1 FROM alimentacao_pedidos p WHERE p.cardapio_id=c.id),r.preco,c.preco) WHERE c.dia=? AND c.semanal=1"+filtro,[dia,...args]);
 await run("INSERT IGNORE INTO alimentacao_cardapios(refeicao_id,dia,limite,publicado,preco,semanal) SELECT r.id,?,TIMESTAMP(?,s.hora),1,r.preco,1 FROM alimentacao_cardapio_semanal s JOIN alimentacao_refeicoes r ON r.id=s.refeicao_id JOIN alimentacao_restaurantes f ON f.id=r.restaurante_id LEFT JOIN alimentacao_indisponibilidades x ON x.refeicao_id=r.id AND x.dia=? WHERE s.semana=WEEKDAY(?) AND r.ativo=1 AND f.ativo=1 AND x.refeicao_id IS NULL"+filtro,[dia,dia,dia,dia,...args]);
}
export async function catalogoRestaurante(restauranteId){
 await ensureAlimentacaoSchema();const id=ident(restauranteId),dia=hojeAlimentacao();
 const [refeicoes,semana,hoje]=await Promise.all([
 q("SELECT r.*,EXISTS(SELECT 1 FROM alimentacao_refeicao_fotos f WHERE f.refeicao_id=r.id) tem_foto FROM alimentacao_refeicoes r WHERE r.restaurante_id=? AND r.ativo=1 ORDER BY r.nome",[id]),
 q("SELECT s.refeicao_id,s.semana,DATE_FORMAT(s.hora,'%H:%i') hora FROM alimentacao_cardapio_semanal s JOIN alimentacao_refeicoes r ON r.id=s.refeicao_id WHERE r.restaurante_id=? AND r.ativo=1 ORDER BY s.semana,r.nome",[id]),
 q("SELECT x.refeicao_id FROM alimentacao_indisponibilidades x JOIN alimentacao_refeicoes r ON r.id=x.refeicao_id WHERE r.restaurante_id=? AND x.dia=?",[id,dia])]);
 return {dia,refeicoes,semana,indisponiveis:hoje.map(r=>String(r.refeicao_id))};
}
export async function salvarSemana({restauranteId,semana,opcoes,usuarioId=null,ip}){
 const id=ident(restauranteId),w=diaSemana(semana);if(!Array.isArray(opcoes)||opcoes.length>200)fail("Selecione até 200 pratos.");
 const opts=opcoes.map(o=>({id:ident(o.refeicaoId),hora:hora(o.hora)}));if(new Set(opts.map(o=>o.id)).size!==opts.length)fail("Pratos duplicados.");
 await ensureAlimentacaoSchema();
 return transaction(async run=>{
 const [f]=await run("SELECT id FROM alimentacao_restaurantes WHERE id=? AND ativo=1 FOR UPDATE",[id]);if(!f)fail("Restaurante indisponível.",404);
 const rows=await run("SELECT id FROM alimentacao_refeicoes WHERE restaurante_id=? AND ativo=1 FOR UPDATE",[id]);const valid=new Set(rows.map(r=>String(r.id)));
 if(opts.some(o=>!valid.has(o.id)))fail("Prato não pertence ao restaurante.",403);
 await run("DELETE s FROM alimentacao_cardapio_semanal s JOIN alimentacao_refeicoes r ON r.id=s.refeicao_id WHERE r.restaurante_id=? AND s.semana=?",[id,w]);
 for(const o of opts)await run("INSERT INTO alimentacao_cardapio_semanal(refeicao_id,semana,hora) VALUES(?,?,?)",[o.id,w,o.hora+":00"]);
 await sincronizarDia(run,hojeAlimentacao(),id);await auditar(usuarioId,"alimentacao_cardapio_semanal",id+":"+w,ip,run);
 return {ok:true};
 });
}
export async function disponibilidadeHoje({restauranteId,refeicaoId,disponivel,usuarioId=null,ip}){
 const id=ident(restauranteId),ref=ident(refeicaoId),dia=hojeAlimentacao();if(typeof disponivel!=="boolean")fail("Disponibilidade inválida.");
 await ensureAlimentacaoSchema();return transaction(async run=>{
 const [f]=await run("SELECT id FROM alimentacao_restaurantes WHERE id=? AND ativo=1 FOR UPDATE",[id]);if(!f)fail("Restaurante indisponível.",404);
 const [m]=await run("SELECT id FROM alimentacao_refeicoes WHERE id=? AND restaurante_id=? AND ativo=1 FOR UPDATE",[ref,id]);if(!m)fail("Refeição não encontrada.",404);
 if(disponivel)await run("DELETE FROM alimentacao_indisponibilidades WHERE refeicao_id=? AND dia=?",[ref,dia]);
 else await run("INSERT IGNORE INTO alimentacao_indisponibilidades(refeicao_id,dia) VALUES(?,?)",[ref,dia]);
 await sincronizarDia(run,dia,id);await auditar(usuarioId,"alimentacao_disponibilidade_dia",id+":"+ref+":"+disponivel,ip,run);return {ok:true};
 });
}
export async function editarCatalogo({restauranteId,refeicaoId=null,body,file,excluir=false,usuarioId=null,ip}){
 const id=ident(restauranteId),ref=refeicaoId===null?null:ident(refeicaoId);const foto=await fotoNormalizada(file);
 const campos=excluir?null:[texto(body?.nome,180),texto(body?.descricao||"",4000,false),preco(body?.preco)];
 await ensureAlimentacaoSchema();return transaction(async run=>{
 const [f]=await run("SELECT id FROM alimentacao_restaurantes WHERE id=? AND ativo=1 FOR UPDATE",[id]);if(!f)fail("Restaurante indisponível.",404);
 let r=ref;
 if(ref){
 const [m]=await run("SELECT id FROM alimentacao_refeicoes WHERE id=? AND restaurante_id=? AND ativo=1 FOR UPDATE",[ref,id]);if(!m)fail("Refeição não encontrada.",404);
 if(excluir){
 const [p]=await run("SELECT p.id FROM alimentacao_pedidos p JOIN alimentacao_cardapios c ON c.id=p.cardapio_id WHERE c.refeicao_id=? AND p.status NOT IN ('entregue','cancelado') LIMIT 1",[ref]);if(p)fail("Existem pedidos em andamento. Marque indisponível hoje.",409);
 await run("UPDATE alimentacao_refeicoes SET ativo=0 WHERE id=?",[ref]);await run("UPDATE alimentacao_cardapios SET publicado=0 WHERE refeicao_id=? AND dia>=?",[ref,hojeAlimentacao()]);
 }else await run("UPDATE alimentacao_refeicoes SET nome=?,descricao=?,preco=? WHERE id=?",[...campos,ref]);
 }else{if(excluir)fail("Refeição inválida.");r=(await run("INSERT INTO alimentacao_refeicoes(restaurante_id,nome,descricao,preco) VALUES(?,?,?,?)",[id,...campos])).insertId;}
 if(foto&&!excluir)await run("INSERT INTO alimentacao_refeicao_fotos(refeicao_id,imagem) VALUES(?,?) ON DUPLICATE KEY UPDATE imagem=VALUES(imagem)",[r,foto]);
 await sincronizarDia(run,hojeAlimentacao(),id);await auditar(usuarioId,"alimentacao_catalogo_restaurante",id+":"+r+":"+(excluir?"desativar":"salvar"),ip,run);return {id:r};
 });
}
export async function fotoCatalogo(restauranteId,refeicaoId,res){
 const [f]=await q("SELECT f.imagem FROM alimentacao_refeicao_fotos f JOIN alimentacao_refeicoes r ON r.id=f.refeicao_id WHERE r.restaurante_id=? AND r.id=? AND r.ativo=1",[ident(restauranteId),ident(refeicaoId)]);
 if(!f)return res.sendStatus(404);res.set("X-Content-Type-Options","nosniff").type("image/jpeg").send(f.imagem);
}
