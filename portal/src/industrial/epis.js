import { catalogoSQL } from "../epi/estoque.js";
import { saldoMaterial, reservaOficina } from "../oficina/materiais.js";

// Projeção do catálogo mestre do SST. Nunca cria saldos, nem copia quantidades
// para ind_registro: o saldo físico continua sendo lido do estoque compartilhado.
export function subcategoriaEpi(p) {
  const t=(String(p.categoria||"")+" "+String(p.nome||"")).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  if(/luva|maos/.test(t))return 1;
  if(/respirat|respirador|pff|mascara respir/.test(t))return 2;
  if(/auditiv|auricular|plug/.test(t))return 3;
  if(/ocular|oculos|face|facial/.test(t))return 4;
  if(/cabeca|capacete/.test(t))return 5;
  if(/avental|mangote|corporal|vestimenta/.test(t))return 6;
  if(/calcado|bota|pes|botina/.test(t))return 7;
  return 0;
}
export async function listarEpisIndustriais(db,s,pool,g){
  const rows=await db(catalogoSQL+" ORDER BY c.nome,c.ca");
  // catalogoSQL não seleciona o identificador de saldo: consulta única dos vínculos.
  const vinculos=await db("SELECT produto,estoque FROM sst_epi_estoque_vinculos");
  const porEpi=new Map(vinculos.map(x=>[String(x.produto),Number(x.estoque)]));
  const result=[];
  for(const p of rows){
    const estoque=porEpi.get(String(p.id))||null;
    const m=estoque?s.itens[estoque]:null;
    const epi={epiId:Number(p.id),estoque,ca:p.ca,nome:p.nome,unidade:p.unidade,ativo:!!Number(p.ativo),categoria:5,subcategoria:m?.categoria===5&&m.subcategoria?m.subcategoria:subcategoriaEpi(p),finalidade:"Proteção individual",estadoFisico:"Sólido",categoriaSst:p.categoria,deposito:null,codigo:null,fisico:null,livre:null,bloqueio:null,custo:null,situacao:"Sem vínculo de estoque"};
    if(estoque){
      try{
        const r=m?.raw||await saldoMaterial(db,estoque,false);
        epi.codigo=r.codigo;epi.deposito=r.deposito;
        if(r.saldo===null||!r.unidade){epi.situacao="Conferir cadastro de estoque";}
        else{
          const canon=v=>String(v||"").trim().toLowerCase().replace(/\.$/,"").replace(/^(und|unid|unidade|unidades)$/,"un");
          if(canon(r.unidade)!==canon(p.unidade)){epi.situacao="Unidade divergente";result.push(epi);continue;}
          epi.fisico=r.saldo;epi.unidade=r.unidade;
          if(m){epi.livre=pool[estoque].livre;epi.bloqueio=m.bloqueio||0;}
          else{
            const [retido]=await db("SELECT quantidade FROM ind_reserva WHERE estoque=?",[estoque]);
            const reservado=await reservaOficina(db,estoque,false)+Number(retido?.quantidade||0);
            epi.livre=r.saldo-reservado;epi.bloqueio=null;
          }
          if(g.prever||g.material||g.proposta||g.os)epi.custo=r.custo;
          epi.situacao=epi.livre<0?"Conferir reservas":epi.fisico===0?"Sem saldo":epi.livre===0?"Sem saldo livre":"Vinculado";
        }
      }catch(e){
        if(!e.oficina||![404,409,422].includes(e.status))throw e;
        epi.situacao="Vínculo a conferir";
      }
    }
    result.push(epi);
  }
  return result;
}
