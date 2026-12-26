import assert from 'node:assert/strict'
import {test} from 'node:test'
import {guestPass,DAY,expired,requiresPass} from '../worker/guest.mjs'
import {musicMCP} from '../worker/agents.mjs'

const secret=crypto.randomUUID(),now=1797811200000
const req=(cookie='',member=false)=>new Request('https://musica.test/',{headers:{cookie,...(member?{'oai-authenticated-user-id':'member'}:{})}})
test('El reloj del invitado es fijo, compartido y vence en el milisegundo exacto',async()=>{
  const initial=await guestPass(req(),secret,true,now)
  assert.equal(initial.remaining,86_400_000)
  assert.match(initial.setCookie,/Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=34560000/)
  const token=initial.setCookie.split(';')[0]
  assert.deepEqual(await guestPass(req('other=abc; '+token),secret,true,now+DAY-1),{allowed:true,remaining:1})
  assert.equal((await guestPass(req(token),secret,true,now+DAY)).allowed,false)
  assert.equal((await guestPass(req(token),secret,false,now+DAY*2)).allowed,false)
  assert.deepEqual(await guestPass(req(token,true),secret,true,now+DAY*2),{allowed:true})
})
test('Las API no crean pases, y una marca inválida o sin firma no emite otra prueba',async()=>{
  const token=(await guestPass(req(),secret,true,now)).setCookie.split(';')[0]
  assert.equal((await guestPass(req(),secret,false,now)).allowed,false)
  assert.equal((await guestPass(req(),'',true,now)).allowed,false)
  for(const bad of [token+'1',token.replace(String(now),String(now+1000)),token.split('.')[0],token.slice(0,-4)+'xyz9']){
    assert.equal((await guestPass(req(bad),secret,true,now+DAY+100)).allowed,false)
  }
  for(const path of ['/api/listen/id/audio','/api/listas/id/0/code/audio','/api/catalog','/api/jam'])assert.ok(requiresPass(path))
  assert.equal(requiresPass('/api/import'),false)
  const html=await (expired('/signin-with-chatgpt?return_to=%2F%3Flista%3Dnight')).text()
  assert.ok(html.includes('24 horas')&&html.includes('return_to=%2F%3Flista%3Dnight')&&!html.includes('<audio'))
})
const rpc=async (payload,headers={})=>musicMCP(new Request('https://musica.test/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,...payload})}),{})
test('MCP publica ocho herramientas tipadas, rechaza órdenes anónimas, otro origen y cuentas inyectadas',async()=>{
  const discover=await (await rpc({method:'server/discover'})).json()
  assert.deepEqual(discover.result.supportedVersions,['2026-07-28'])
  const list=await (await rpc({method:'tools/list'})).json()
  assert.equal(list.result.tools.length,8)
  for(const tool of list.result.tools){
    assert.equal(tool.inputSchema.additionalProperties,false)
    assert.ok(!tool.inputSchema.properties.owner)
  }
  const read={method:'tools/call',params:{name:'buscar_musica',arguments:{}}}
  assert.equal((await (await rpc(read)).json()).result.isError,true)
  assert.equal((await rpc(read,{Origin:'https://otro.test'})).status,403)
  read.params.arguments={owner:'other'}
  assert.equal((await (await rpc(read,{'oai-authenticated-user-id':'ok'})).json()).result.isError,true)
  assert.equal((await (await rpc({method:'no'})).json()).error.code,-32601)
  assert.equal((await rpc({method:'notifications/initialized',id:undefined})).status,202)
})
