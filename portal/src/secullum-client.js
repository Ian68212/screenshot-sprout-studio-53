// Credentials are supplied exclusively through server environment variables.
const authBase = "https://autenticador.secullum.com.br";
const apiBase = "https://pontowebintegracaoexterna.secullum.com.br/IntegracaoExterna";
let cached, pending;
function config() {
  const {SECULLUM_USERNAME: username, SECULLUM_PASSWORD: password, SECULLUM_CLIENT_ID: client, SECULLUM_DATABASE_ID: database} = process.env;
  if (!username || !password || !client || !/^\d+$/.test(database || "")) throw new Error("Integração Secullum não configurada");
  return {username,password,client,database};
}
async function request(url, options) {
  const response = await fetch(url, {...options, redirect:"error", signal:AbortSignal.timeout(20000)});
  if (!response.ok) {
    const error = new Error("Secullum: HTTP " + response.status);
    error.upstreamStatus = response.status;
    throw error;
  }
  return response.json();
}
async function token() {
  if (cached && cached.until > Date.now()) return cached.value;
  if (!pending) pending = (async () => {
    const c = config();
    const result = await request(authBase + "/Token", {method:"POST", headers:{"Content-Type":"application/x-www-form-urlencoded"}, body:new URLSearchParams({grant_type:"password",username:c.username,password:c.password,client_id:c.client})});
    if (typeof result.access_token !== "string" || !result.access_token) throw new Error("Token Secullum inválido");
    cached = {value:result.access_token,until:Date.now()+Math.max(0,Math.min(3600,Number(result.expires_in)||300)-30)*1000};
    return cached.value;
  })().finally(()=>{pending=undefined;});
  return pending;
}
async function read(path, options={}) {
  const c = config();
  for (let attempt=0; attempt<2; attempt++) {
    const value = await token();
    try {
      return await request(apiBase+path,{...options,headers:{"Content-Type":"application/json",Authorization:"Bearer "+value,secullumidbancoselecionado:c.database}});
    } catch(error) {
      if (error.upstreamStatus !== 401 || attempt) throw error;
      if (cached?.value===value) cached=undefined;
    }
  }
}
function period(start,end) {
  const valid = s => typeof s==="string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
  if (!valid(start)||!valid(end)||end<start||(Date.parse(end)-Date.parse(start))/86400000>31) throw new Error("Período inválido");
}
export async function listarFuncionariosSecullum() {
  const rows=await read("/Funcionarios");
  if (!Array.isArray(rows)) throw new Error("Resposta Secullum inesperada");
  return rows;
}
export async function listarBatidasSecullum(start,end) {
  period(start,end);
  const rows=await read("/Batidas?"+new URLSearchParams({dataInicio:start,dataFim:end}));
  if (!Array.isArray(rows)) throw new Error("Resposta Secullum inesperada");
  return rows;
}
export async function calcularSecullum(funcionario,start,end,somenteTotais=false) {
  period(start,end);
  if (!funcionario?.Cpf && !funcionario?.NumeroPis) throw new Error("Identificação Secullum ausente");
  return read(somenteTotais?"/Calcular/SomenteTotais":"/Calcular",{method:"POST",body:JSON.stringify({FuncionarioCpf:funcionario.Cpf,FuncionarioPis:funcionario.NumeroPis,DataInicial:start,DataFinal:end})});
}


 // Official manual treatment endpoint; never retries a write after an ambiguous failure.
export async function incluirBatidaManualSecullum(funcionario,data,coluna,hora,motivo) {
  period(data,data);
  if (!/^(Entrada|Saida)[1-5]$/.test(coluna) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora) || typeof motivo!=="string" || !motivo.trim() || motivo.length>150) throw new Error("Parâmetros de ajuste inválidos");
  const identificacao=funcionario?.Cpf?{Cpf:funcionario.Cpf}:funcionario?.NumeroPis?{Pis:funcionario.NumeroPis}:null;
  if (!identificacao) throw new Error("Identificação Secullum ausente");
  const c=config(), value=await token();
  const response=await fetch(apiBase+"/CartaoPonto/Manual",{method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),headers:{"Content-Type":"application/json",Authorization:"Bearer "+value,secullumidbancoselecionado:c.database},body:JSON.stringify({...identificacao,Data:data,Coluna:coluna,Hora:hora,Motivo:motivo.trim()})});
  if (!response.ok) throw new Error("Secullum: HTTP "+response.status);
  return {ok:true};
}


export async function incluirJustificativaSecullum(funcionario,data,grupo,justificativa) {
  period(data,data);
  if(!Number.isInteger(grupo)||grupo<1||grupo>5||typeof justificativa!=="string"||!justificativa.trim()||justificativa.length>7) throw new Error("Justificativa inválida");
  const identificacao=funcionario?.Cpf?{Cpf:funcionario.Cpf}:funcionario?.NumeroPis?{Pis:funcionario.NumeroPis}:null;
  if(!identificacao)throw new Error("Identificação Secullum ausente");
  const c=config(), value=await token();
  const response=await fetch(apiBase+"/CartaoPonto/Justificativa",{method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),headers:{"Content-Type":"application/json",Authorization:"Bearer "+value,secullumidbancoselecionado:c.database},body:JSON.stringify({...identificacao,Data:data,Grupo:grupo,Justificativa:justificativa.trim()})});
  if(!response.ok)throw new Error("Secullum: HTTP "+response.status);
  return {ok:true};
}

export async function listarJustificativasSecullum(){
 const rows=await read("/Justificativas");
 if(!Array.isArray(rows))throw new Error("Resposta Secullum inesperada");
 return rows.filter(j=>typeof j.NomeAbreviado==="string"&&j.NomeAbreviado.length>0&&j.NomeAbreviado.length<=7).map(j=>({codigo:j.NomeAbreviado,descricao:j.NomeCompleto||j.NomeAbreviado,ajuste:j.Ajuste===true,abono2:j.Abono2===true,abono3:j.Abono3===true,abono4:j.Abono4===true}));
}

export async function listarAfastamentosSecullum(funcionario,inicio,fim){
 period(inicio,fim);
 const p=new URLSearchParams({dataInicio:inicio,dataFim:fim});
 let rota="/FuncionariosAfastamentos";
 if(funcionario?.Cpf){rota+="/Cpf";p.set("funcionarioCpf",funcionario.Cpf);}
 else if(funcionario?.NumeroPis){p.set("funcionarioPis",funcionario.NumeroPis);}
 else throw new Error("Identificação Secullum ausente");
 const rows=await read(rota+"?"+p);
 if(!Array.isArray(rows))throw new Error("Resposta de afastamentos inesperada");
 return rows;
}
export async function listarHorariosSecullum(){
 const rows=await read("/Horarios");
 if(!Array.isArray(rows))throw new Error("Resposta de horários inesperada");
 return rows;
}

export async function salvarAfastamentoSecullum(funcionario,inicio,fim,motivo,justificativaNome){
 const valid=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
 if(!valid(inicio)||!valid(fim)||fim<inicio||!motivo?.trim()||!justificativaNome?.trim())throw new Error("Afastamento inválido");
 const identificacao=funcionario?.Cpf?{cpf:funcionario.Cpf}:funcionario?.NumeroPis?{numeroPis:funcionario.NumeroPis}:null;
 if(!identificacao)throw new Error("Identificação Secullum ausente");
 const c=config(),value=await token();
 const response=await fetch(apiBase+"/FuncionariosAfastamentos",{method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),headers:{"Content-Type":"application/json",Authorization:"Bearer "+value,secullumidbancoselecionado:c.database},body:JSON.stringify({...identificacao,inicio,fim,motivo,justificativaNome})});
 if(!response.ok)throw new Error("Secullum: HTTP "+response.status);
 return {ok:true};
}

export async function excluirAfastamentoSecullum(funcionario,inicio,fim){
 period(inicio,inicio);
 period(fim,fim);
 if(fim<inicio)throw new Error("Período inválido");
 const p=new URLSearchParams({dataInicio:inicio,dataFim:fim});
 let rota="/FuncionariosAfastamentos";
 if(funcionario?.Cpf){rota+="/Cpf";p.set("funcionarioCpf",funcionario.Cpf);}
 else if(funcionario?.NumeroPis){p.set("funcionarioPis",funcionario.NumeroPis);}
 else throw new Error("Identificação Secullum ausente");
 const c=config(),value=await token();
 const response=await fetch(apiBase+rota+"?"+p,{method:"DELETE",redirect:"error",signal:AbortSignal.timeout(20000),headers:{Authorization:"Bearer "+value,secullumidbancoselecionado:c.database}});
 if(!response.ok)throw new Error("Secullum: HTTP "+response.status);
 return {ok:true};
}

export async function fontesMarcacoes(funcionario,inicio,fim) {
  period(inicio,fim);
  const id=funcionario.Cpf?{funcionarioCpf:funcionario.Cpf}:{funcionarioPis:funcionario.NumeroPis};
  if(!Object.values(id)[0])return [];
  const rows=await read("/FonteDados?"+new URLSearchParams({dataInicio:inicio,dataFim:fim,...id}));
  if(!Array.isArray(rows))throw new Error("Resposta inesperada da origem das marcações");
  return rows;
}

export async function moverMarcacao(funcionario,dia,coluna,diaDestino,destino) {
  const id=funcionario.Cpf?{Cpf:funcionario.Cpf}:{Pis:funcionario.NumeroPis};
  if(!Object.values(id)[0])throw new Error("Identificação Secullum ausente");
  const mesmoDia=dia===diaDestino;
  const campos=mesmoDia?{Data:dia,ColunaOrigem:coluna,ColunaDestino:destino}:{DataOrigem:dia,Coluna:coluna,DataDestino:diaDestino};
  const c=config(),value=await token();
  const resposta=await fetch(apiBase+"/CartaoPonto/"+(mesmoDia?"Troca":"TrocaDia"),{method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),headers:{"Content-Type":"application/json",Authorization:"Bearer "+value,secullumidbancoselecionado:c.database},body:JSON.stringify({...id,...campos})});
  if(!resposta.ok)throw new Error("Troca não confirmada");
}

export async function excluirBatidaManualSecullum(funcionario,data,coluna,motivo){
 period(data,data);
 if(!/^(Entrada|Saida)[1-5]$/.test(coluna)||typeof motivo!=="string"||!motivo.trim()||motivo.length>150)throw new Error("Exclusão inválida");
 const id=funcionario?.Cpf?{Cpf:funcionario.Cpf}:funcionario?.NumeroPis?{Pis:funcionario.NumeroPis}:null;
 if(!id)throw new Error("Identificação Secullum ausente");
 const c=config(),value=await token();
 const response=await fetch(apiBase+"/CartaoPonto/",{method:"DELETE",redirect:"error",signal:AbortSignal.timeout(20000),headers:{"Content-Type":"application/json",Authorization:"Bearer "+value,secullumidbancoselecionado:c.database},body:JSON.stringify({...id,Data:data,Coluna:coluna,Motivo:motivo.trim()})});
 if(!response.ok)throw new Error("Secullum: HTTP "+response.status);
}
