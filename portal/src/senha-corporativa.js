import {createHash} from "node:crypto";
import {setTimeout as esperar} from "node:timers/promises";
import {transaction, auditar} from "./db.js";
import {apiCaixas, ErroCaixa, senhaCorporativaValida} from "./hostinger-mail-api.js";
import {validarSenhaHostinger} from "./hostinger-auth.js";
import {salvarSenhaDaCaixaDoLogin, prepararCredenciais} from "./email-corporativo.js";

const pendente = "Sua senha corporativa foi alterada. Entre novamente com a nova senha para reconectar seus serviços.";
export async function alterarCorporativa(usuario, token, atual, nova, ip) {
  if (!senhaCorporativaValida(nova)) throw new ErroCaixa("Use de 12 a 50 caracteres, com maiúscula, minúscula, número e símbolo.", 400);
  if (atual === nova) throw new ErroCaixa("Escolha uma senha diferente da atual.", 400);
  const api = apiCaixas();
  let confirmada = false;
  let iniciou = false;
  try {
    await prepararCredenciais();
    const conta = await transaction(async execute => {
      const [u] = await execute("SELECT id,email,ativo,auth_revision FROM usuarios WHERE id=? FOR UPDATE NOWAIT", [usuario.id]);
      const [s] = await execute("SELECT usuario_id FROM sessoes WHERE token_hash=? AND usuario_id=? AND expira_em>NOW()", [createHash("sha256").update(token).digest("hex"),usuario.id]);
      if (!s || !u?.ativo || !u.email || u.email !== usuario.email) throw new ErroCaixa("Entre novamente no portal.", 401);
      const email = u.email.trim().toLowerCase();
      if (!await validarSenhaHostinger(email, atual)) throw new ErroCaixa("A senha atual informada está incorreta.",400);
      const id = await api.localizar(email);
      iniciou = true;
      let erro;
      try { await api.alterar(id,nova); confirmada = true; }
      catch (e) { if (e.status === 400) throw e; erro = e; }
      await execute("UPDATE usuarios SET auth_revision=auth_revision+1 WHERE id=?", [u.id]);
      await execute("DELETE FROM sessoes WHERE usuario_id=?", [u.id]);
      await auditar(u.id, confirmada ? "alterou_senha_corporativa" : "falha_alteracao_senha_corporativa", confirmada ? "Hostinger confirmou" : "Resposta não confirmada",ip,execute);
      return {id:u.id,email,auth_revision:Number(u.auth_revision)+1,erro};
    });
    if (conta.erro) throw conta.erro;
    for (const atraso of [0,750,2000]) {
      if (atraso) await esperar(atraso);
      if (await validarSenhaHostinger(conta.email,nova)) {
        await salvarSenhaDaCaixaDoLogin(conta,nova,true);
        return {mensagem:"Sua senha foi atualizada. Entre novamente no portal, aplicativo e e-mail corporativo com a nova senha."};
      }
    }
    throw Error();
  } catch (e) {
    await auditar(usuario.id, confirmada ? "falha_sincronizacao_credenciais" : "falha_alteracao_senha_corporativa", "Alteração de senha", ip).catch(()=>{});
    if (confirmada) return {pendente:true,mensagem:pendente};
    if (e instanceof ErroCaixa) throw e;
    throw new ErroCaixa(iniciou ? "Resultado pendente. Verifique o acesso com a nova senha antes de tentar outra alteração." : undefined);
  }
}
