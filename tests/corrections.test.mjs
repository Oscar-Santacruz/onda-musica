import {test,after,before} from 'node:test'
import assert from 'node:assert/strict'
import {readdir,readFile} from 'node:fs/promises'
import {Miniflare} from 'miniflare'

const origin='https://music.test'
const beforeInfo={title:'Título de la colección',artist:'Dato anterior',album:'Colección'}
const plan=Array.from({length:440},(_,i)=>({
  id:'m500-'+i.toString(16).padStart(64,'0'),size:500,before:beforeInfo,
  after:{title:'Tema '+i,artist:i<330?'Intérprete '+i:'Artista desconocido',album:'Sin álbum'},
  status:i<330?'seguro':i<348?'titulo':'revisar'
}))
let worker,db
const group='?grupo=14'
const fetchGroup=(owner,body,headers)=>fetchPlan(owner,body,headers,group)
const fetchPlan=(owner,body,headers={},query='')=>worker.dispatchFetch(origin+'/api/corrections'+query,{
  headers:{...(owner?{'oai-authenticated-user-id':owner}:{}),Origin:origin,'X-Onda':'1','Content-Type':'application/json',...headers},
  ...(body?{method:'POST',body:JSON.stringify(body)}:{})
})
const snapshot=owner=>db.prepare('SELECT * FROM music WHERE owner=? ORDER BY id').bind(owner).all().then(r=>r.results)
const state=owner=>db.prepare('SELECT * FROM collection WHERE owner=?').bind(owner).first()
before(async()=>{
  const modules=[
    {type:'ESModule',path:'worker/test-entry.mjs',contents:"import {musicAPI} from './music.mjs'; export default {fetch:musicAPI}"},
    {type:'ESModule',path:'worker/empty-plan.mjs',contents:
      'const plan='+JSON.stringify(plan)+'; export async function openPlan(tracks,extra){'+
      'if(!extra)return plan; const sizes=new Map(tracks.map(t=>[t.id,t.size]));'+
      'if(!plan.every(p=>sizes.get(p.id)===p.size))return null;'+
      'return plan.slice(348,362).map(p=>({...p,status:"titulo"}))}'},
    ...['music','playlist-links','import','devices','jam','community','corrections'].map(name=>({type:'ESModule',path:'worker/'+name+'.mjs'}))
  ]
  worker=new Miniflare({modules,compatibilityDate:'2026-05-15',d1Databases:['DB'],r2Buckets:['BUCKET'],cf:false})
  db=await worker.getD1Database('DB')
  for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())
    for(const stmt of (await readFile('drizzle/'+file,'utf8')).split('--> statement-breakpoint'))await db.prepare(stmt).run()
  const ids=JSON.stringify(plan.map(p=>p.id))
  for(const owner of ['a','b','c']){
    await db.prepare("INSERT INTO music(owner,id,object_key,title,artist,album,duration,size,added,revision,artwork) SELECT ?,value,'audio/'||key,?,?,?,180,500,key,'r-'||key,'YQ==' FROM json_each(?)")
      .bind(owner,beforeInfo.title,beforeInfo.artist,beforeInfo.album,ids).run()
    await db.prepare("INSERT INTO collection(owner,revision,data) VALUES(?,'initial',?)").bind(owner,JSON.stringify({favs:[plan[0].id],lists:[{name:'Mi lista',ids:[plan[1].id]}]})).run()
  }
})
after(async()=>await worker?.dispose())
test('La vista previa es privada, de solo lectura y exige que las 440 huellas coincidan',async()=>{
  assert.equal((await fetchPlan(null)).status,401)
  assert.equal((await fetchPlan('a',null,{'X-Music-Upload':'x'})).status,403)
  assert.equal((await fetchPlan('none')).status,404)
  const tracks=await snapshot('a')
  const preview=await fetchPlan('a')
  assert.equal(preview.status,200)
  assert.match(preview.headers.get('Cache-Control'),/no-store/)
  const data=await preview.json()
  assert.equal(data.total,440)
  assert.equal(data.review,92)
  assert.equal(data.pending,348)
  assert.equal(data.changes.length,348)
  assert.equal(data.changes.filter(t=>t.onlyTitle).length,18)
  assert.equal(data.changes[0].title,'Tema 0')
  assert.equal(JSON.stringify(data).includes(beforeInfo.artist),false)
  assert.deepEqual(await snapshot('a'),tracks)
  assert.equal((await state('a')).revision,'initial')
})
test('Solo se admite confirmación explícita desde la cuenta y la vista previa recién revisada',async()=>{
  const {preview}=await (await fetchPlan('a')).json()
  const body={preview,confirm:true}
  assert.equal((await fetchPlan('a',body,{Origin:'https://other.test'})).status,403)
  assert.equal((await fetchPlan('a',body,{'X-Music-Upload':'1'.repeat(64)})).status,403)
  assert.equal((await fetchPlan('a',{preview})).status,400)
  assert.equal((await fetchPlan('a',{...body,tracks:[]})).status,400)
  assert.equal((await fetchPlan('c',body)).status,409)
  await db.prepare("UPDATE music SET revision='new' WHERE owner='a' AND added=3").run()
  assert.equal((await fetchPlan('a',body)).status,409)
  assert.equal((await state('a')).revision,'initial')
})
test('Una sola aprobación actualiza y verifica las 348 pistas, sin afectar otra cuenta, audio ni listas',async()=>{
  const tracks=await snapshot('a'),others=await snapshot('b'),collection=await state('a')
  const {preview}=await (await fetchPlan('a')).json()
  const response=await fetchPlan('a',{preview,confirm:true})
  const result=await response.json()
  assert.equal(response.status,200,JSON.stringify(result))
  assert.equal(result.applied,348)
  assert.equal(result.complete,348)
  assert.equal(result.pending,0)
  const updated=await snapshot('a')
  for(const [i,t] of updated.entries()){
    if(i>=348)assert.deepEqual(t,tracks[i])
    else{
      assert.notEqual(t.revision,tracks[i].revision)
      assert.deepEqual(t,{...tracks[i],...plan[i].after,revision:t.revision})
    }
  }
  assert.deepEqual(await snapshot('b'),others)
  const revised=await state('a')
  assert.notEqual(revised.revision,collection.revision)
  assert.equal(revised.data,collection.data)
  assert.equal((await (await fetchPlan('a',{preview,confirm:true})).json()).applied,0)
  assert.deepEqual(await state('a'),revised)
})
test('Se preservan temas editados, compartidos y ajenos al lote; las huellas incompletas cierran la operación',async()=>{
  await db.prepare("UPDATE music SET share_id='public',shared_at=8 WHERE owner='b' AND added=0").run()
  await db.prepare("UPDATE music SET artist='Mi edición' WHERE owner='b' AND added=1").run()
  await db.prepare("UPDATE music SET size=501 WHERE owner='b' AND added=439").run()
  assert.equal((await fetchPlan('b')).status,404)
  await db.prepare("UPDATE music SET size=500 WHERE owner='b' AND added=439").run()
  await db.prepare("INSERT INTO music(owner,id,object_key,title,artist,album,duration,size,added,revision) VALUES('b','other','key','Otro','Artista','Álbum',50,190,12,'rev')").run()
  const {preview,skipped}=await (await fetchPlan('b')).json()
  assert.equal(skipped,2)
  const earlier=await snapshot('b')
  const result=await (await fetchPlan('b',{preview,confirm:true})).json()
  assert.equal(result.applied,346)
  const updated=await snapshot('b')
  for(const i of [0,1,440])assert.deepEqual(updated[i],earlier[i])
})
test('El grupo de 14 solo admite su selector exacto y exige la biblioteca y la sesión completas',async()=>{
  assert.equal((await fetchGroup(null)).status,401)
  assert.equal((await fetchGroup('none')).status,404)
  assert.equal((await fetchGroup('c',null,{'X-Music-Upload':'x'})).status,403)
  for(const query of ['?grupo','?grupo=014','?grupo=15','?grupo=14&grupo=14','?grupo=14&grupo=15','?group=14']){
    assert.equal((await fetchPlan('c',null,{},query)).status,400)
    assert.equal((await fetchPlan('c',{confirm:true,preview:'0'.repeat(64)},{},query)).status,400)
  }
  await db.prepare("UPDATE music SET size=501 WHERE owner='c' AND added=439").run()
  assert.equal((await fetchGroup('c')).status,404)
  await db.prepare("UPDATE music SET size=500 WHERE owner='c' AND added=439").run()
})
test('Las dos vistas no se autorizan entre sí; confirmar 14 solo modifica las 14 pistas adicionales',async()=>{
  const original=await snapshot('c')
  const main=await (await fetchPlan('c')).json()
  const extra=await (await fetchGroup('c')).json()
  assert.equal(extra.total,14)
  assert.equal(extra.pending,14)
  assert.equal(extra.changes.filter(t=>t.onlyTitle).length,14)
  const body={confirm:true,preview:extra.preview}
  assert.equal((await fetchPlan('c',body)).status,409)
  assert.equal((await fetchGroup('c',{confirm:true,preview:main.preview})).status,409)
  assert.equal((await fetchGroup('a',body)).status,409)
  assert.equal((await fetchGroup('c',body,{Origin:'https://other.test'})).status,403)
  assert.deepEqual(await snapshot('c'),original)
  const result=await (await fetchGroup('c',body)).json()
  assert.equal(result.applied,14)
  assert.equal(result.complete,14)
  assert.equal(result.pending,0)
  for(const [i,t] of (await snapshot('c')).entries()){
    if(i<348||i>=362)assert.deepEqual(t,original[i])
    else assert.deepEqual(t,{...original[i],...plan[i].after,revision:t.revision})
  }
  assert.deepEqual(await (await fetchPlan('c')).json(),main)
  assert.equal((await fetchGroup('c',{confirm:true,preview:main.preview})).status,409)
  assert.equal((await (await fetchGroup('c',body)).json()).applied,0)
})
test('El grupo de 14 también deja intactas las compartidas y editadas',async()=>{
  await db.prepare("UPDATE music SET share_id='shared',shared_at=1 WHERE owner='b' AND added=348").run()
  await db.prepare("UPDATE music SET title='Edición' WHERE owner='b' AND added=349").run()
  const original=await snapshot('b')
  const {preview,skipped}=await (await fetchGroup('b')).json()
  assert.equal(skipped,2)
  const result=await (await fetchGroup('b',{confirm:true,preview})).json()
  assert.equal(result.applied,12)
  assert.deepEqual((await snapshot('b')).slice(348,350),original.slice(348,350))
})

test('La corrección masiva protege temas compartidos únicamente dentro de una playlist',async()=>{
  const key='p1717000300000',owner='c'
  const list={id:key,name:'Pública',ids:[plan[4].id]}
  const params={favs:[],lists:[list]}
  const prior=await (await fetchPlan(owner)).json()
  await db.prepare('UPDATE collection SET data=? WHERE owner=?').bind(JSON.stringify(params),owner).run()
  await db.prepare('INSERT INTO playlist_links(owner,list_id,code) VALUES(?,?,?)').bind(owner,key,crypto.randomUUID()).run()
  assert.equal((await fetchPlan(owner,{confirm:true,preview:prior.preview})).status,409)
  const view=await (await fetchPlan(owner)).json()
  assert.equal(view.skipped,prior.skipped+1)
  const result=await (await fetchPlan(owner,{confirm:true,preview:view.preview})).json()
  assert.equal(result.applied,prior.pending-1)
  assert.equal((await snapshot(owner))[4].title,beforeInfo.title)
})
