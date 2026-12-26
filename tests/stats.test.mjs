import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {archiveOld,playbackAPI} from '../worker/stats.mjs'
import {playlistInfo} from '../worker/playlist-links.mjs'
import {meter} from '../public/meter.js'
import {series,rowsCSV} from '../public/stats.js'
const origin='https://musica.test',admin='admin',day=86400000
const at=Date.parse('2026-12-21T02:31:15Z'),code=crypto.randomUUID(),other=crypto.randomUUID()
const path='/api/listen/'+code+'/audio'
const event={play:crypto.randomUUID(),path,device:'phone',context:'home',via:'stream',delay:240,stalls:0,seeks:1,pauses:0,seconds:30,error:false,closed:false}
function setup(t){
  const db=new DatabaseSync(':memory:');t.after(()=>db.close())
  for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+file,'utf8'))
  const add=db.prepare("INSERT INTO music(owner,id,object_key,title,artist,album,genre,duration,size,added,revision,catalog_code) VALUES('musician',?,'r2-secret','Mi tema','Banda','Disco','Pop',?,8000000,1,'hidden',?)")
  add.run('m12-a',200,code);add.run('m12-b',10,other);add.run('m12-c',120,null)
  const env={MUSIC_PUBLIC_OWNER:admin,MUSIC_GUEST_SECRET:crypto.randomUUID(),DB:{
    prepare(s){const stmt=db.prepare(s);return {bind(...params){return {first:()=>stmt.get(...params),
      all:()=>({results:stmt.all(...params)}),run:()=>({meta:stmt.run(...params)})}}}},
    batch:statements=>statements.map(x=>x.all())
  }}
  const api=(body,user,params='',time=at,extra={})=>playbackAPI(new Request(origin+(body?'/api/plays':'/api/stats'+params),{
    method:body?'POST':'GET',headers:{'X-Onda':'1','Content-Type':'application/json',Origin:origin,
      ...(user?{'oai-authenticated-user-id':user}:{cookie:'__Host-musica_prueba=guest-authenticated-in-worker'}),...extra},
    body:body?JSON.stringify(body):undefined}),env,time)
  const stats=async(u=admin,q='?scope=all',time=at)=>{const r=await api(null,u,q,time);assert.equal(r.status,200);return r.json()}
  return {api,stats,db,env}
}
test('Una sesión, un contador. Duplicados y eventos atrasados no cambian las métricas.',async t=>{
  const {stats,api}=setup(t)
  for(const e of [event,event,{...event,seconds:181,closed:true,stalls:1},event,{...event,seconds:199,closed:true}]){
    assert.equal((await api(e,'person')).status,204)
  }
  const d=await stats()
  assert.equal(d.summary.plays,1);assert.equal(d.summary.seconds,181);assert.equal(d.summary.complete,1)
  assert.equal(d.summary.stalls,1);assert.equal(d.hour[0].label,23);assert.equal(d.day[0].label,'2026-12-20')
  assert.equal(d.historical,1);assert.equal(d.genre[0].label,'Pop');assert.equal(d.catalog.songs,2)
  assert.equal((await stats('person','?days=1')).summary.plays,1)
  assert.equal((await stats('nobody','?days=90')).summary.plays,0)
  assert.equal((await stats(admin,'?scope=all&track='+other)).summary.plays,0)
  for(const secret of ['r2-secret','hidden','musician','person',event.play])assert.ok(!JSON.stringify(d).includes(secret))
})
test('Temas breves, abandonos y errores. Se omiten los MP3 privados y los enlaces inválidos.',async t=>{
  const {api,stats}=setup(t)
  for(const [seconds,mod] of [[1,{}],[9,{path:'/api/listen/'+other+'/audio'}],[7,{}],[0,{error:true}],
    [70,{path:'/api/tracks/m12-c/audio'}],[70,{path:'/api/tracks/m12-a/audio'}],[70,{path:'https://other.test'}]]){
    assert.equal((await api({...event,play:crypto.randomUUID(),seconds,closed:true,...mod},'member')).status,204)
  }
  const {summary:s}=await stats()
  assert.equal(s.starts,3);assert.equal(s.plays,1);assert.equal(s.short,1);assert.equal(s.errors,1);assert.equal(s.seconds,16)
  await api({...event,path:'/api/tracks/m12-a/audio',via:'local'},'musician')
  assert.equal((await stats()).summary.listeners,2)
})
test('El acceso al panel es personal. Validación de altas, perfiles y origen.',async t=>{
  const {api,stats}=setup(t)
  assert.equal((await api(null,null)).status,401)
  assert.equal((await api(null,'member','?scope=all')).status,403)
  assert.equal((await api(null,admin,'?days=9999')).status,400)
  assert.equal((await api(event,'member','',at,{Origin:'https://bad.test'})).status,403)
  assert.equal((await api(event,'member','',at,{'X-Music-Upload':'bad'})).status,403)
  for(const bad of [{device:'secret'},{seconds:-1},{play:'abc'},{context:'<span>'},{seeks:5000},{pad:'y'.repeat(2000)}]){
    assert.equal((await api({...event,...bad},admin)).status,400)
  }
  await api(event,null)
  assert.equal((await stats()).member[0].label,0)
  assert.equal((await stats('member','')).summary.starts,0)
})
test('Otros oyentes excluye mi cuenta en cada dispositivo y distingue cuentas de pases de invitado',async t=>{
  const {api,stats}=setup(t)
  const post=(name,device,seconds=40)=>api({...event,play:crypto.randomUUID(),device,seconds},name)
  await post(admin,'computer')
  await post(admin,'phone')
  assert.equal((await stats(admin,'?scope=others')).summary.starts,0)
  await post('persona-1','computer')
  await post('persona-1','phone')
  await post('persona-2','tablet')
  await post('persona-3','computer',6)
  await post(null,'phone')
  await post(null,'phone')
  assert.equal((await api(null,'persona-1','?scope=others')).status,403)
  assert.equal((await api(null,null,'?scope=others')).status,401)
  const report=await stats(admin,'?scope=others&track='+code+'&days=1')
  assert.equal(report.scope,'others')
  assert.equal(report.summary.listeners,3)
  assert.equal(report.summary.starts,6)
  assert.equal(report.summary.plays,5)
  assert.equal(report.summary.seconds,206)
  assert.deepEqual(report.member.map(m=>[m.label,m.listeners]),[[0,1],[1,2]])
  assert.equal(report.tracks[0].plays,5)
  assert.equal(report.tracks[0].listeners,3)
  assert.equal(report.historical,undefined)
  assert.equal((await stats()).summary.plays,7)
  assert.equal((await stats(admin,'?scope=me')).summary.plays,2)
  assert.ok(rowsCSV(report).includes('Otros oyentes'))
  assert.ok(!JSON.stringify(report).includes('persona-1'))
})
test('Las playlists compartidas se verifican con el permiso y la revisión actuales',async t=>{
  const {api,stats,db,env}=setup(t)
  const invite=crypto.randomUUID()
  db.prepare('INSERT INTO collection(owner,revision,data) VALUES(?,?,?)').run('musician','r',JSON.stringify({lists:[{id:'p1',name:'Compartida',ids:['m12-a']}]}))
  db.prepare('INSERT INTO playlist_links(owner,list_id,code) VALUES(?,?,?)').run('musician','p1',invite)
  const path=(await playlistInfo(env.DB,invite)).tracks[0].source
  for(const key of [path,path.replace(/\/[a-f0-9]{24}\//,'/000000000000000000000000/')]){
    await api({...event,path:key,play:crypto.randomUUID(),context:'shared'},null)
  }
  db.exec('DELETE FROM playlist_links')
  await api({...event,path,play:crypto.randomUUID(),context:'shared'},null)
  assert.equal((await stats()).summary.plays,1)
})
test('Después de 90 días se conserva el total sin guardar quién escuchó',async t=>{
  const {api,stats,db,env}=setup(t)
  await api(event,'member')
  await archiveOld(env.DB,at+89*day);assert.equal(db.prepare('SELECT count(*) n FROM playback').get().n,1)
  await archiveOld(env.DB,at+90*day);await archiveOld(env.DB,at+90*day)
  assert.equal(db.prepare('SELECT count(*) n FROM playback').get().n,0)
  const report=await stats(admin,'?scope=all&days=90',at+90*day)
  assert.equal(report.historical,1);assert.equal(report.summary.plays,0)
})
test('Los reintentos no evaden el límite de inicios por oyente',async t=>{
  const {api,stats}=setup(t)
  for(let i=0;i<27;i++)await api({...event,play:crypto.randomUUID()},'member')
  assert.equal((await stats()).summary.starts,24)
})
test('El reloj ignora la espera, el salto y la pausa. Repetir inicia otro identificador.',()=>{
  let ms=0,on=true
  const out=[],audio=Object.assign(new EventTarget(),{currentTime:0,paused:false,readyState:4,getAttribute:()=>path})
  const win=new EventTarget()
  meter(audio,()=>({path}),{clock:()=>ms,allowed:()=>on,report:d=>out.push(d),windowRef:win,doc:new EventTarget()})
  const fire=k=>audio.dispatchEvent(new Event(k)),advance=n=>{ms+=n*1000;audio.currentTime+=n;fire('timeupdate')}
  fire('play');fire('playing');advance(9);fire('seeking');audio.currentTime=150;fire('seeked')
  advance(11);fire('waiting');ms+=100000;fire('playing');advance(10)
  assert.equal(out.length,1);assert.equal(out[0].seconds,30)
  fire('pause');ms+=90000;fire('playing');advance(9);fire('ended')
  assert.equal(out.at(-1).seconds,39);assert.equal(out.at(-1).play,out[0].play)
  assert.equal(out.at(-1).stalls,1);assert.equal(out.at(-1).seeks,1);assert.equal(out.at(-1).pauses,1)
  audio.currentTime=0;fire('play');fire('playing');advance(16);fire('musica-change')
  assert.notEqual(out.at(-1).play,out[0].play)
  const n=out.length
  on=false;win.dispatchEvent(new Event('musica-privacy'));fire('playing');advance(35);fire('ended');assert.equal(out.length,n)
})
test('El gráfico incluye días vacíos y el CSV neutraliza fórmulas de etiquetas MP3',()=>{
  const d={days:3,since:'2026-12-19',day:[{label:'2026-12-20',plays:5}],hour:[],tracks:[{title:' =DANGER()',artist:'Nombre "X"'}]}
  assert.deepEqual(series(d,false).map(p=>p.plays),[0,5,0]);assert.equal(series(d,true).length,24)
  assert.ok(rowsCSV(d).includes("' =DANGER()"));assert.ok(rowsCSV(d).includes('Nombre ""X""'))
})

test('Gustos por cuenta, eventos de fiesta y con cortes fuera del perfil, pausa y reinicio',async t=>{
  const {env,api,stats}=setup(t)
  const taste=(user,body=null,extra={},suffix='')=>playbackAPI(new Request(origin+'/api/taste'+suffix,{
    method:body?'POST':'GET',headers:{'X-Onda':'1',Origin:origin,'Content-Type':'application/json',
      ...(user?{'oai-authenticated-user-id':user}:{}),...extra},body:body?JSON.stringify(body):undefined}),env,at+30000)
  const profile=async user=>(await taste(user)).json()
  assert.equal((await taste('')).status,401)
  assert.equal((await taste('person',null,{'X-Music-Upload':'forbidden'})).status,403)
  const prefs={learning:true,genres:['Rock'],updated:0,reset:false}
  assert.equal((await taste('person',prefs,{Origin:'https://otro.test'})).status,403)
  assert.equal((await taste('person',{...prefs,genres:Array(13).fill('Rock')})).status,400)
  for(const e of [{seconds:190,chosen:true,context:'taste'},{seconds:6},{seconds:5,stalls:1},{seconds:5,error:true},{seconds:120,context:'jam'}]){
    assert.equal((await api({...event,play:crypto.randomUUID(),seeks:0,closed:true,...e},'person')).status,204)
  }
  const saved=await (await taste('person',prefs)).json()
  assert.equal(saved.history.length,1)
  const {plays,complete,brief,chosen}=saved.history[0]
  assert.deepEqual([plays,complete,brief,chosen],[1,1,1,1])
  assert.equal((await stats('person','')).summary.pickedComplete,1)
  assert.deepEqual((await profile('person')).genres,['Rock'])
  assert.deepEqual((await profile(admin)).history,[])
  assert.deepEqual((await profile('another')).genres,[])
  assert.equal((await taste('person',prefs)).status,409)
  assert.deepEqual((await (await taste('person',null,{},'?history=0')).json()).history,[])
  const stopped=await(await taste('person',{...prefs,updated:saved.updated,learning:false})).json()
  assert.deepEqual(stopped.history,[])
  const reset=await(await taste('person',{...prefs,updated:stopped.updated,reset:true})).json()
  assert.deepEqual(reset.history,[])
  assert.deepEqual(reset.genres,['Rock'])
  assert.equal((await stats('person','')).summary.plays,2)
})
