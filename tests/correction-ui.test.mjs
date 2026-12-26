import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {reviewCorrections} from '../public/corrections.js'

const plan={total:3,pending:2,complete:0,review:1,skipped:0,preview:'version-a',
  changes:[{title:'Tema',artist:'Grupo',album:'Sin álbum',previousTitle:'Antes',onlyTitle:false},
    {title:'Otro tema',artist:'Artista desconocido',album:'Sin álbum',previousTitle:'Antes',onlyTitle:true}]}
function setup(t,...responses){
  const root={isConnected:true,querySelector(){return this.btn={disabled:false}}}
  const calls=[]
  t.mock.method(globalThis,'fetch',async(path,opts)=>{
    calls.push([path,opts.method||'GET',opts.body&&JSON.parse(opts.body)])
    const response=responses.shift()
    return Response.json(response,{status:response.error?409:200})
  })
  const refresh=t.mock.fn()
  const start=(aliases=false)=>reviewCorrections(root,{refresh,esc:String,aliases})
  return {root,refresh,start,calls}
}
test('El enlace de acceso vuelve a la revisión y no confirma por URL',async()=>{
  const html=await readFile('shell.html','utf8')
  const shell=await readFile('app/shell.ts','utf8')
  assert.ok(html.includes('data-correction-login="__CORRECTION_LOGIN__"'))
  assert.ok(shell.includes("chatGPTSignInPath('/?corregir=1')"))
})
test('La vista previa no escribe; la confirmación envía solo su versión una vez y refresca la biblioteca',async t=>{
  const {root,start,calls,refresh}=setup(t,plan,{...plan,complete:2,pending:0,changes:[],applied:2})
  await start()
  assert.deepEqual(calls,[['/api/corrections','GET',undefined]])
  assert.match(root.innerHTML,/Otro tema/)
  assert.match(root.innerHTML,/Autorizar y corregir/)
  const button=root.btn
  await Promise.all([button.onclick(),button.onclick()])
  assert.deepEqual(calls.slice(1),[['/api/corrections','POST',{confirm:true,preview:'version-a'}]])
  assert.equal(refresh.mock.callCount(),1)
  assert.match(root.innerHTML,/2 canciones/)
  assert.doesNotMatch(root.innerHTML,/Autorizar y corregir/)
})
test('Si cambió la biblioteca, reintentar solo obtiene otra vista previa',async t=>{
  const {root,start,calls,refresh}=setup(t,plan,{error:'La biblioteca cambió.'},{...plan,preview:'version-b'})
  await start()
  await root.btn.onclick()
  assert.match(root.innerHTML,/La biblioteca cambió/)
  assert.doesNotMatch(root.innerHTML,/Autorizar y corregir/)
  await root.btn.onclick()
  assert.deepEqual(calls.map(c=>c[1]),['GET','POST','GET'])
  assert.equal(refresh.mock.callCount(),0)
  assert.match(root.innerHTML,/Autorizar y corregir/)
})
test('Al volver a abrir un lote ya aplicado no se puede aplicar dos veces',async t=>{
  const {root,start,calls}=setup(t,{...plan,pending:0,complete:2,changes:[]})
  await start()
  assert.equal(calls.length,1)
  assert.match(root.innerHTML,/No hay cambios pendientes/)
  assert.doesNotMatch(root.innerHTML,/Autorizar y corregir/)
})

const aliasesPlan={...plan,total:14,pending:1,complete:13,review:0,changes:[plan.changes[1]]}
const aliasesURL='/api/corrections?grupo=14'
test('El acceso del grupo de 14 vuelve a su propia revisión desde el iPhone o PC',async()=>{
  const html=await readFile('shell.html','utf8')
  const shell=await readFile('app/shell.ts','utf8')
  const app=await readFile('public/app.js','utf8')
  assert.ok(html.includes('data-alias-login="__ALIAS_LOGIN__"'))
  assert.ok(shell.includes("chatGPTSignInPath('/?corregir=14')"))
  assert.ok(app.includes("dataset.aliasLogin"))
  assert.ok(app.includes("corrections.js?v=11"))
})
test('Los 14 títulos se identifican como creativos y no se aplican hasta confirmar',async t=>{
  const {root,start,calls,refresh}=setup(t,aliasesPlan,{...aliasesPlan,complete:14,pending:0,changes:[],applied:1})
  await start(true)
  assert.deepEqual(calls,[[aliasesURL,'GET',undefined]])
  assert.match(root.innerHTML,/creativos|inventados/i)
  assert.match(root.innerHTML,/no (?:son )?los originales/i)
  assert.match(root.innerHTML,/Artista desconocido/)
  assert.match(root.innerHTML,/Sin álbum/)
  assert.match(root.innerHTML,/MP3/)
  assert.match(root.innerHTML,/Nada se publica en Comunidad/)
  assert.doesNotMatch(root.innerHTML,/recuperados/)
  assert.match(root.innerHTML,/Autorizar y corregir/)
  const button=root.btn
  await Promise.all([button.onclick(),button.onclick()])
  assert.deepEqual(calls.slice(1),[[aliasesURL,'POST',{confirm:true,preview:'version-a'}]])
  assert.equal(refresh.mock.callCount(),1)
  assert.match(root.innerHTML,/14 de 14/)
})
test('Reintentar una vista vencida no cambia de grupo ni vuelve a confirmar',async t=>{
  const {root,start,calls}=setup(t,aliasesPlan,{error:'Cambió la biblioteca.'},aliasesPlan)
  await start(true)
  await root.btn.onclick()
  await root.btn.onclick()
  assert.deepEqual(calls.map(([url,method])=>[url,method]),[[aliasesURL,'GET'],[aliasesURL,'POST'],[aliasesURL,'GET']])
})
test('El enlace de 14 no muestra ni permite aplicar un plan de otro grupo',async t=>{
  const {root,start}=setup(t,plan)
  await start(true)
  assert.doesNotMatch(root.innerHTML,/Otro tema|Autorizar y corregir/)
  assert.match(root.innerHTML,/Volver a revisar/)
})
