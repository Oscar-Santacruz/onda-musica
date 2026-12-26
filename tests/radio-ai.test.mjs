import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {aiRadio,radioMode} from '../worker/radio.mjs'
const origin='https://musica.test'
const owner='site-publisher',foreign='second-account'
const code=crypto.randomUUID(),key=crypto.randomUUID()
const ids=['m125-aaf','m125-bbc','m125-ddf','a-'+code,'m125-eef']
const data={seed:'m125-abc',ids,prompt:'Música de viaje',mode:'mix'}
const request=(who=owner,body=data,headers={})=>new Request(origin+'/api/radio/ai',{method:'POST',
  headers:{'Content-Type':'application/json','X-Onda':'1',Origin:origin,'oai-authenticated-user-id':who,...headers},body:JSON.stringify(body)})
const at=Date.parse('2026-12-20T16:12:11Z')
function setup(t){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  for(const sql of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+sql,'utf8'))
  const add=db.prepare("INSERT INTO music(owner,id,object_key,title,artist,album,duration,size,added,revision,catalog_code) VALUES (?,?,'never-show','Track '||CAST(? AS INTEGER),'Band','Album',120,125,1,'secret-revision',?)")
  add.run(owner,data.seed,0,crypto.randomUUID())
  add.run(owner,ids[0],1,crypto.randomUUID())
  add.run(owner,ids[1],2,crypto.randomUUID())
  add.run(foreign,ids[2],3,null)
  add.run(foreign,'m125-ccd',4,code)
  add.run(owner,ids[4],5,crypto.randomUUID())
  db.prepare("INSERT INTO collection(owner,revision,data) VALUES(?,'rev',?)").run(owner,JSON.stringify({favs:[ids[0]],dislikes:[ids[1]],lists:[{name:'Personal'}]}))
  return {db,MUSIC_PUBLIC_OWNER:owner,OPENAI_API_KEY:key,DB:{
    prepare(sql){const s=db.prepare(sql);return {bind(...args){return {first:()=>s.get(...args),all:()=>({results:s.all(...args)})}}}},
    batch:q=>q.map(s=>s.all())
  }}
}
const answer=order=>Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({orden:order,motivo:'Empieza suave.'})}]}]})
test('Radio de pago exclusivamente del titular, sin acceso anónimo, otras cuentas ni permisos de importación',async t=>{
  const env=setup(t);let tries=0
  const sender=()=>{tries++;return answer([0])}
  assert.equal(radioMode(request(),env),'ready')
  assert.equal(radioMode(request(),{...env,OPENAI_API_KEY:''}),'setup')
  assert.equal(radioMode(request(foreign),env),'local')
  for(const r of [request(foreign),request(''),request(owner,data,{Origin:'https://other.test'}),request(owner,data,{'X-Music-Upload':'1'})])
    assert.equal((await aiRadio(r,env,sender)).status,403)
  assert.equal((await aiRadio(request(),{...env,OPENAI_API_KEY:''},sender)).status,503)
  for(const body of [{...data,ids:[data.seed]},{...data,ids:[]},{...data,ids:[ids[0],ids[0]]},{...data,prompt:'z'.repeat(190)},{...data,mode:'X'}])
    assert.equal((await aiRadio(request(owner,body),env,sender)).status,400)
  assert.equal((await aiRadio(request(owner,{...data,seed:'m500-112'}),env,sender)).status,409)
  assert.equal(tries,0)
})
test('Solo envía etiquetas verificadas y filtra temas ajenos privados, negativos y resultados inventados',async t=>{
  const env=setup(t)
  let payload,header,url
  const response=await aiRadio(request(),env,async(u,o)=>{
    url=u;header=o.headers.Authorization;payload=JSON.parse(o.body)
    return answer([1,1,97,-1,0,'1',2])
  },at)
  assert.equal(response.status,200)
  assert.equal(header,'Bearer '+key)
  assert.equal(url,'https://api.openai.com/v1/responses')
  assert.equal(payload.store,false)
  assert.equal(payload.text.format.strict,true)
  for(const secret of [key,owner,foreign,code,'secret-revision','Personal','never-show',...ids,data.seed,'Track 2','Track 3'])
    assert.equal(JSON.stringify(payload).includes(secret),false)
  const choices=JSON.parse(payload.input).opciones
  assert.deepEqual(choices.map(t=>t.tema),['Track 1','Track 4','Track 5'])
  assert.equal(choices[0].favorita,true)
  assert.deepEqual((await response.json()).ids,[ids[3],ids[0],ids[4]])
})
test('Límite diario y espera atómicos, sin reintentos ocultos ni datos del proveedor en errores',async t=>{
  const env=setup(t)
  let calls=0
  const sender=()=>{calls++;return calls===1?new Response(key,{status:401}):answer([0])}
  const go=n=>aiRadio(request(),env,sender,at+n)
  const first=await go(0)
  assert.equal(first.status,502)
  assert.ok(!(await first.text()).includes(key))
  assert.equal((await go(9999)).status,429)
  for(let n=1;n<20;n++)assert.equal((await go(n*10000)).status,200)
  assert.equal((await go(210000)).status,429)
  assert.equal(calls,20)
  assert.equal((await go(86400000)).status,200)
  assert.equal(env.db.prepare('SELECT attempts FROM radio_usage').get().attempts,1)
})
test('Rechaza desvíos, no reenvía la clave y distingue cuota, autorización y demora',async t=>{
  const env=setup(t)
  let calls=0
  for(const [status,code,expect] of [[307,'','Redirección'],[401,'invalid_api_key','clave'],[429,'insufficient_quota','saldo'],
    [429,'rate_limit_exceeded','limitó'],[403,'','proyecto'],[404,'model_not_found','modelo'],[400,'bad_request','formato']]){
    const send=async(url,opts)=>{
      calls++
      assert.equal(opts.redirect,'manual')
      return Response.json({error:{code,message:'test-private-details'}},{status,headers:{Location:'https://invalid.test'}})
    }
    const res=await aiRadio(request(),env,send,at+10000*calls)
    assert.equal(res.status,502)
    const message=(await res.json()).error
    assert.ok(message.includes(expect)&&!message.includes('test-private-details')&&!message.includes(key))
  }
  assert.equal(calls,7)
  const timeout=await aiRadio(request(),env,async()=>{throw new DOMException('timeout','TimeoutError')},at+10000*calls)
  assert.equal(timeout.status,504)
})
