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
export async function calcularSecullum(funcionario,start,end) {
  period(start,end);
  if (!funcionario?.Cpf && !funcionario?.NumeroPis) throw new Error("Identificação Secullum ausente");
  return read("/Calcular",{method:"POST",body:JSON.stringify({FuncionarioCpf:funcionario.Cpf,FuncionarioPis:funcionario.NumeroPis,DataInicial:start,DataFinal:end})});
}
