import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {accountLink} from '../public/account.js?v=11'
import {readRoute} from '../public/links.js?v=9'

const endpoint='/api/community/all'
const plan={total:45,shared:5,pending:40,importCode:'ABCD1234',importExpires:Date.now()+3600000,includingImport:false}
const active={...plan,shared:45,pending:0,includingImport:true}
const idle={...plan,importCode:null,importExpires:null}
async function setup(t,...responses){
  const {reviewContribution}=await import('../public/contribute-all.js?v=16')
  const calls=[],refresh=t.mock.fn()
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    calls.push([path,options.method||'GET',options.headers['X-Onda'],options.body&&JSON.parse(options.body)])
    const reply=responses.shift()
    return Response.json(reply,{status:reply.error?409:200})
  })
  const root={isConnected:true,
    set innerHTML(value){this.html=value;this.nodes={}},
    querySelector(selector){
      if(!this.html.includes('id="'+selector.slice(1)+'"'))return null
      return this.nodes[selector]??={checked:false,disabled:false}
    }}
  const el=id=>root.querySelector('#all-'+id)
  const accept=()=>{el('rights').checked=true;el('rights').onchange();return el('submit')}
  await reviewContribution(root,{esc:String,refresh,publisher:true})
  return {calls,refresh,root,el,accept}
}

test('La ruta se consume una vez y el enlace de acceso vuelve a la revisión',async t=>{
  const app=await readFile('public/app.js','utf8')
  const html=await readFile('shell.html','utf8')
  assert.ok(html.includes('app.js?v=__RELEASE__'))
  assert.ok(app.includes('contribute-all.js?v=16'))
  assert.ok(app.includes("btn('directory','Catálogo público'"))
  assert.ok(app.includes("signInLink(false,'/?aportar=todo')"))
  assert.ok(app.includes("launch.searchParams.delete('aportar')"))
  assert.ok(app.includes("btn('contribute-all'"))
  const url=new URL('https://music.test/?aportar=todo')
  assert.equal(readRoute(url),null)
  const before=globalThis.location
  t.after(()=>{globalThis.location=before})
  globalThis.location=url
  const href=accountLink('/signin-with-chatgpt?return_to=%2F','/?aportar=todo')
  assert.equal(new URL(href,url).searchParams.get('return_to'),'/?aportar=todo')
})

test('Solo un GET al abrir, alcance visible, sin permiso ni envío hasta confirmar',async t=>{
  const {root,calls,el,accept,refresh}=await setup(t,plan,{...active,added:40})
  assert.deepEqual(calls,[[endpoint,'GET','1',undefined]])
  for(const text of ['40 sin aportar a Comunidad','5 compartidos','ABCD1234','vence','miembros','MP3 original','portada','etiquetas','permiso','otras importaciones'])
    assert.ok(root.html.includes(text),text)
  assert.match(root.html,/Catálogo público.*independientes/)
  assert.doesNotMatch(root.html,/privados/)
  assert.equal(el('rights').checked,false)
  assert.equal(el('submit').disabled,true)
  await el('submit').onclick()
  assert.equal(calls.length,1)
  const button=accept()
  await Promise.all([button.onclick(),button.onclick()])
  assert.deepEqual(calls.slice(1),[[endpoint,'POST','1',{rights:'own-or-authorized-v1',
    confirm:'all-and-current-import-v1',importCode:plan.importCode,importExpires:plan.importExpires}]])
  assert.equal(refresh.mock.callCount(),1)
  assert.match(root.html,/40 MP3/)
  assert.ok(el('stop'))
})
test('No autoriza una importación futura si no había ninguna activa',async t=>{
  const {root,calls,accept,el}=await setup(t,idle,{...idle,shared:45,pending:0,added:40})
  assert.match(root.html,/No hay una importación activa/)
  await accept().onclick()
  assert.equal(calls[1][3].importCode,null)
  assert.equal(calls[1][3].importExpires,null)
  assert.equal(el('stop'),null)
  assert.equal(el('submit'),null)
})
test('Si cambia el lote no se reenvía la autorización: otra vista previa y casilla vacía',async t=>{
  const {calls,root,el,accept}=await setup(t,plan,{error:'Cambió la importación.'},{...plan,importCode:'EFGH5678'})
  await accept().onclick()
  assert.match(root.html,/Cambió la importación/)
  await el('retry').onclick()
  assert.deepEqual(calls.map(c=>c[1]),['GET','POST','GET'])
  assert.match(root.html,/EFGH5678/)
  assert.match(root.html,/Catálogo público.*independientes/)
  assert.equal(el('rights').checked,false)
  assert.equal(el('submit').disabled,true)
})
test('Detener solo corta los aportes restantes del lote, sin tocar los ya publicados',async t=>{
  const {calls,root,el}=await setup(t,active,{...active,includingImport:false})
  assert.equal(el('submit'),null)
  const stop=el('stop')
  await Promise.all([stop.onclick(),stop.onclick()])
  assert.deepEqual(calls.slice(1),[[endpoint,'DELETE','1',undefined]])
  assert.match(root.html,/ya compartidos/)
  assert.match(root.html,/Catálogo público.*independientes/)
  assert.equal(el('stop'),null)
})
test('Aunque no haya MP3 pendientes, se puede incluir la importación actual',async t=>{
  const {el}=await setup(t,{...active,includingImport:false})
  assert.ok(el('rights'))
  assert.equal(el('submit').disabled,true)
})
test('Si falta el vencimiento hay que volver a revisar antes de autorizar',async t=>{
  const {el,calls}=await setup(t,{...plan,importExpires:null})
  assert.equal(el('submit'),null)
  assert.ok(el('retry'))
  assert.equal(calls.length,1)
})
test('Cerrar la revisión nunca publica',async t=>{
  const {calls,root,accept}=await setup(t,plan)
  const button=accept()
  root.isConnected=false
  await button.onclick()
  assert.equal(calls.length,1)
})
