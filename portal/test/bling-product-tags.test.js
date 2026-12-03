import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { mountProductView } from '../src/bling-product-view.js';

test('tag aceita seleção sem duplicatas, recusa perfil de consulta e filtra antes de paginar', async t => {
  const tags = new Map();
  const app = express();
  app.use(express.json());
  mountProductView(app, {
    guard: (permission, handler) => (req, res) => {
      req.usuario = {id: 3};
      if (req.get('role') !== permission) return res.sendStatus(403);
      return handler(req, res);
    },
    q: async (sql, args = []) => {
      if (sql.startsWith('CREATE')) return [];
      if (sql.startsWith('INSERT')) {
        assert.deepEqual(args, ['2','Oficina',3]);
        tags.set(args[0], args[1]);
        return [];
      }
      if (sql.startsWith('DELETE')) {
        assert.deepEqual(args, ['Oficina', '2']);
        tags.delete('2');
        return [];
      }
      if (sql.includes('DISTINCT tag')) return [...tags.values()].map(tag => ({tag}));
      return [...tags].filter(([, tag]) => !args.length || tag === args[0]).map(([product_id]) => ({product_id}));
    },
    configured: () => true, readStored: async () => null,
    sync: {
      getCatalog: async () => ({ products: [{id:'1'},{id:'2'}], stock: {} }),
      readDetails: async () => ({})
    }
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/catalogo/produtos';
  const headers = { role:'bling.cadastros.ver', origin:'https://rodrinoxpro.com.br', 'Content-Type':'application/json' };
  const body = JSON.stringify({tag:'Oficina',ids:['2','2']});
  assert.equal((await fetch(url+'/tags',{method:'POST',headers,body})).status,403);
  assert.equal((await fetch(url+'/tags',{method:'POST',headers:{...headers,role:'bling.cadastros.editar'},body})).status,200);
  assert.deepEqual((await (await fetch(url+'/tags',{headers})).json()).data,['Oficina']);
  for (const [tag,id] of [['+Oficina','2'],['-','1']]) {
    const result = await (await fetch(url+'?'+new URLSearchParams({tag,limite:'1'}),{headers})).json();
    assert.equal(result.quantidade,1);
    assert.equal(result.data[0].id,id);
  }
  const removal = JSON.stringify({ids:['2'],tag:'Oficina',acao:'remover'});
  const result = await fetch(url+'/tags',{method:'POST',headers:{...headers,role:'bling.cadastros.editar'},body:removal});
  assert.equal(result.status,200);
  assert.deepEqual((await (await fetch(url+'/tags',{headers})).json()).data,[]);
});
