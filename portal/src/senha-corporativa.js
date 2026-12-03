import {createHash} from "node:crypto";
import {setTimeout as esperar} from "node:timers/promises";
import {transaction, auditar} from "./db.js";
import {apiCaixas, ErroCaixa, senhaCorporativaValida} from "./hostinger-mail-api.js";
import {validarSenhaHostinger} from "./hostinger-auth.js";
import {salvarSenhaDaCaixaDoLogin, prepararCredenciais} from "./email-corporativo.js";

const pendente = "Sua senha corporativa foi alterada. A reconexão está pendente. Aguarde até cinco minutos e entre com a nova senha.";
export async function alterarCorporativa(usuario, token, atual, nova, ip, servicos = {}) {
  const transacao = servicos.transacao ?? transaction;
  const validar = servicos.validar ?? validarSenhaHostinger;
  const auditarEvento = servicos.auditar ?? auditar;
  if (!senhaCorporativaValida(nova)) throw new ErroCaixa("Use de 12 a 50 caracteres, com maiúscula, minúscula, número e símbolo.", 400);
  if (atual === nova) throw new ErroCaixa("Escolha uma senha diferente da atual.", 400);
  const api = servicos.api ?? apiCaixas();
  let confirmada = false;
  let iniciou = false;
  try {
    await (servicos.preparar ?? prepararCredenciais)();
    const conta = await transacao(async execute => {
      const [u] = await execute("SELECT id,email,ativo,auth_revision FROM usuarios WHERE id=? FOR UPDATE NOWAIT", [usuario.id]);
      const [s] = await execute("SELECT usuario_id FROM sessoes WHERE token_hash=? AND usuario_id=? AND expira_em>NOW()", [createHash("sha256").update(token).digest("hex"),usuario.id]);
      if (!s || !u?.ativo || !u.email || u.email !== usuario.email) throw new ErroCaixa("Entre novamente no portal.", 401);
      const email = u.email.trim().toLowerCase();
      if (!await validar(email, atual)) throw new ErroCaixa("A senha atual informada está incorreta.",400);
      const id = await api.localizar(email);
      // Persistir a revogação antes de enviar uma operação irreversível à Hostinger.
      // O bloqueio temporário também interrompe logins durante a troca e expira após uma queda.
      await execute("UPDATE usuarios SET auth_revision=auth_revision+1, bloqueado_ate=DATE_ADD(NOW(), INTERVAL 5 MINUTE) WHERE id=?", [u.id]);
      await execute("DELETE FROM sessoes WHERE usuario_id=?", [u.id]);
      await auditarEvento(u.id, "iniciou_alteracao_senha", "Sessões revogadas antes da troca corporativa", ip, execute);
      return {id:u.id, email, auth_revision:Number(u.auth_revision)+1, caixa:id};
    });
    const erro = await transacao(async execute => {
      const [cadastro] = await execute("SELECT email,ativo,auth_revision,bloqueado_ate>NOW() AS reservado FROM usuarios WHERE id=? FOR UPDATE NOWAIT", [conta.id]);
      if (!cadastro?.ativo || !cadastro.reservado || Number(cadastro.auth_revision)!==conta.auth_revision ||
          cadastro.email?.trim().toLowerCase()!==conta.email) throw new ErroCaixa("Entre novamente no portal.",401);
      iniciou = true;
      let falha;
      try { await api.alterar(conta.caixa,nova); confirmada = true; }
      catch (e) { falha = e; }
      if (confirmada || falha?.status === 400)
        await execute("UPDATE usuarios SET bloqueado_ate=NULL WHERE id=?", [conta.id]);
      await auditarEvento(conta.id, confirmada ? "alterou_senha_corporativa" : "falha_alteracao_senha_corporativa",
        confirmada ? "Hostinger confirmou" : "Resposta sem confirmação de sucesso",ip,execute);
      return falha;
    });
    if (erro) throw erro;
    for (const atraso of [0,750,2000]) {
      if (atraso) await esperar(atraso);
      if (await validar(conta.email,nova)) {
        await (servicos.sincronizar ?? salvarSenhaDaCaixaDoLogin)(conta,nova,true);
        return {mensagem:"Sua senha foi atualizada. Entre novamente no portal, aplicativo e e-mail corporativo com a nova senha."};
      }
    }
    throw Error();
  } catch (e) {
    await auditarEvento(usuario.id, confirmada ? "falha_sincronizacao_credenciais" : "falha_alteracao_senha_corporativa", "Alteração de senha", ip).catch(()=>{});
    if (confirmada) return {pendente:true,mensagem:pendente};
    if (e instanceof ErroCaixa) throw e;
    throw new ErroCaixa(iniciou ? "Resultado pendente. Verifique o acesso com a nova senha antes de tentar outra alteração." : undefined);
  }
}
