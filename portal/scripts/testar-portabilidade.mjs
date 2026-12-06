import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import app from '../src/server.js';
import { q, pool } from '../src/db.js';
import { gerarHash } from '../src/auth.js';

if (process.env.DB_NAME !== 'portabilidade_ci') throw Error('Use a base isolada de CI.');
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port + '/colaborador/api/';
const password = crypto.randomBytes(24).toString('hex') + 'A';
async function device(email) {
  const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve:'prime256v1' });
  const der = publicKey.export({ format:'der', type:'spki' });
  let cookie = '';
  async function request(path, method='GET', data) {
    const res = await fetch(url+path, {method, headers:{cookie,'Content-Type':'application/json','X-Portal':'1','User-Agent':'RodrinoxDevice/1'},body:data && JSON.stringify(data)});
    if (res.headers.has('set-cookie')) cookie=res.headers.getSetCookie()[0].split(';')[0];
    return res;
  }
  const login=await request('login','POST',{identificador:email,senha:password,chaveDispositivo:der.toString('base64')});
  assert.equal(login.status,200);
  return {request,id:crypto.createHash('sha256').update(der).digest('hex')};
}
try {
  const passHash=await gerarHash(password);
  for (const email of ['a@example.invalid','b@example.invalid'])
    await q("INSERT INTO usuarios(nome,email,senha_hash,perfil) VALUES(?,?,?,'admin')",[email,email,passHash]);
  const a1=await device('a@example.invalid'), a2=await device('a@example.invalid'), b=await device('b@example.invalid');
  const dados={perfis:[{id:17,nome:'Compras',cor:-1,simbolo:'★',urls:['https://example.org/pedidos']}]};
  const save=await a1.request('ambiente-cloud','PUT',{revisao:0,dados});assert.equal(save.status,200,await save.text());
  const restored=await a2.request('ambiente-cloud');assert.deepEqual(await restored.json(),{revisao:1,dados});
  assert.equal((await a2.request('ambiente-cloud','PUT',{revisao:0,dados})).status,409);
  assert.deepEqual(await (await b.request('ambiente-cloud')).json(),{revisao:0,dados:null});
  assert.equal((await b.request('ambiente-cloud/dispositivos/'+a1.id,'DELETE')).status,404);
  assert.equal((await a2.request('ambiente-cloud/dispositivos/'+a1.id,'DELETE')).status,204);
  assert.equal((await a1.request('sessao-app/desafio','POST',{id:a1.id})).status,401);
  assert.ok([401,403].includes((await a1.request('ambiente-cloud')).status));
  assert.equal((await a2.request('ambiente-cloud')).status,200);
  console.log('Recuperação, conflito, isolamento e revogação individual aprovados.');
} finally {
  server.closeAllConnections();server.close();await pool.end();
}
