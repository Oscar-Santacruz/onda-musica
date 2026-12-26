import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {Miniflare} from 'miniflare'
import {fingerprint} from '../public/library.js'
import {parseRange} from '../worker/music.mjs'

let worker,mp3,id,track
const origin='https://onda.test'
const meta={title:'Canción',artist:'Música',album:'Viaje',duration:128.79}
const query=(endpoint,opts={},owner='test-a')=>worker.dispatchFetch(origin+endpoint,{...opts,headers:{
  ...(owner?{'oai-authenticated-user-id':owner}:{}),
  'X-Onda':'1',Origin:origin,...opts.headers
}})
const update=(endpoint,data)=>query(endpoint,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(data)})
const put=(path,body)=>query(path,{method:'PUT',body,headers:{'content-type':'audio/mpeg','x-onda-song':Buffer.from(JSON.stringify(meta)).toString('base64')}})
before(async()=>{
  const modules=[{type:'ESModule',path:'worker/test-entry.mjs',contents:"import {musicAPI} from './music.mjs'; export default {fetch:musicAPI}"},
    ...['music','playlist-links','import','devices','jam','community','corrections','empty-plan'].map(name=>({type:'ESModule',path:'worker/'+name+'.mjs'}))]
  worker=new Miniflare({modules,compatibilityDate:'2026-05-15',d1Databases:['DB'],r2Buckets:['BUCKET'],cf:false})
  const db=await worker.getD1Database('DB')
  for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())
    for(const stmt of (await readFile('drizzle/'+file,'utf8')).split('--> statement-breakpoint'))await db.prepare(stmt).run()
  mp3=await readFile('public/audio/0.mp3')
  id=await fingerprint(new Blob([mp3]))
})
after(async()=>await worker?.dispose())
test('La API exige identidad y rechaza escrituras de otro origen',async()=>{
  assert.equal((await query('/api/library',{},null)).status,401)
  assert.equal((await query('/api/collection',{method:'PATCH',headers:{Origin:'https://otro.test'}})).status,403)
  const invalid=Buffer.alloc(555)
  assert.equal((await put('/api/tracks/m555-12345678',invalid)).status,400)
})
test('Subir un MP3 y repetir la carga no crea dos copias',async()=>{
  const r=await put('/api/tracks/'+id,mp3)
  const data=await r.json()
  assert.equal(r.status,201,JSON.stringify(data))
  track=data.track
  assert.equal(track.title,meta.title)
  assert.equal(track.size,mp3.length)
  assert.equal((await (await put('/api/tracks/'+id,mp3)).json()).duplicate,true)
  const lib=await (await query('/api/library')).json()
  assert.equal(lib.tracks.length,1)
  assert.equal((await query('/api/library?since='+lib.revision)).status,204)
  assert.equal((await (await query('/api/library',{},'test-b')).json()).tracks.length,0)
  assert.equal((await query(`/api/tracks/${id}/audio`,{},'test-b')).status,404)
})
test('La reproducción completa coincide byte por byte y se puede adelantar por rangos',async()=>{
  const url=`/api/tracks/${id}/audio`
  const head=await query(url,{method:'HEAD'})
  assert.equal(head.status,200)
  assert.equal(head.headers.get('content-length'),String(mp3.length))
  assert.equal(head.headers.get('accept-ranges'),'bytes')
  const full=await query(url)
  assert.equal(full.status,200)
  assert.deepEqual(Buffer.from(await full.arrayBuffer()),mp3)
  for(const range of ['bytes=0-1','bytes=12345-45678','bytes=-80','bytes=0-','bytes=1200000-']){
    const {offset,length}=parseRange(range,mp3.length)
    const r=await query(url,{headers:{Range:range}})
    assert.equal(r.status,206)
    assert.equal(r.headers.get('content-range'),`bytes ${offset}-${offset+length-1}/${mp3.length}`)
    assert.deepEqual(Buffer.from(await r.arrayBuffer()),mp3.subarray(offset,offset+length))
  }
  assert.equal((await query(url,{headers:{Range:'bytes=99999999-'}})).status,416)
})
test('Cambios desde dos sesiones conservan playlists y favoritos de la misma cuenta',async()=>{
  const listID='p1765000000000'
  const op={type:'list',name:'Mi playlist',id:listID,add:[id],drop:[]}
  const responses=await Promise.all([update('/api/collection',{ops:[{type:'favorite',id,on:true}]}),update('/api/collection',{ops:[op]})])
  assert.deepEqual(responses.map(r=>r.status),[200,200])
  const shared=await (await query('/api/library')).json()
  assert.deepEqual(shared.favs,[id])
  assert.deepEqual(shared.lists,[{name:op.name,id:listID,ids:[id]}])
  const other=await (await query('/api/library',{},'test-b')).json()
  assert.deepEqual(other.lists,[])
  assert.deepEqual(other.favs,[])
})
test('Actualización de portada, control de versiones y eliminación de copias de cuenta',async()=>{
  const path='/api/tracks/'+id
  const edit={...meta,title:'Nueva canción',revision:track.revision,cover:'data:image/jpeg;base64,/9j/2Q=='}
  const r=await update(path,edit)
  assert.equal(r.status,200)
  assert.equal((await update(path,edit)).status,409)
  const updated=(await r.json()).track
  assert.equal(updated.art,true)
  const cover=await query(path+'/cover')
  assert.equal(cover.headers.get('content-type'),'image/jpeg')
  assert.equal(Buffer.from(await cover.arrayBuffer()).toString('base64'),'/9j/2Q==')
  assert.equal((await query(path,{method:'DELETE',headers:{'X-Onda-Revision':track.revision}})).status,409)
  assert.equal((await query(path,{method:'DELETE',headers:{'X-Onda-Revision':updated.revision}})).status,200)
  assert.equal((await query(path+'/audio')).status,404)
  const lib=await (await query('/api/library')).json()
  assert.deepEqual(lib.tracks,[])
  assert.deepEqual(lib.lists[0].ids,[])
  assert.deepEqual(lib.favs,[])
  const bucket=await worker.getR2Bucket('BUCKET')
  assert.equal((await bucket.list()).objects.length,0)
})
import {Cloud,combineTracks} from '../public/cloud.js'
test('El cliente de PC carga el MP3 y un cliente nuevo reproduce y guarda la copia del teléfono',async()=>{
  const sourceFetch=globalThis.fetch
  globalThis.fetch=(path,opts)=>query(path,opts,'ota-user')
  try{
    const existing={favs:[id,'o0'],lists:[{id:'p1765555555555',name:'Auto',ids:[id,'o0']}]}
    const pc=new Cloud(existing,()=>{})
    const incoming={favs:[],lists:[]}
    const phone=new Cloud(incoming,()=>{})
    await pc.pull()
    await phone.pull()
    const file=new Blob([mp3],{type:'audio/mpeg'})
    const local={...meta,added:Date.now(),id,size:file.size,cover:'data:image/jpeg;base64,/9j/2Q=='}
    const record=await pc.upload(local,file)
    assert.equal(record.art,true)
    pc.trackChanges()
    await pc.flush()
    const localView=combineTracks([local],pc.tracks)
    assert.equal(localView.length,1)
    assert.equal(localView[0].local,true)
    assert.equal(localView[0].cloud,true)
    assert.equal(localView[0].url,undefined)
    assert.equal(await phone.pull(),true)
    assert.deepEqual(incoming.favs,[id])
    assert.deepEqual(incoming.lists,[{id:'p1765555555555',name:'Auto',ids:[id]}])
    const streaming=combineTracks([],phone.tracks)
    assert.equal(streaming[0].url,`/api/tracks/${id}/audio`)
    assert.equal(streaming[0].local,false)
    const bytes=await phone.download(streaming[0])
    assert.deepEqual(Buffer.from(await bytes.arrayBuffer()),mp3)
    incoming.lists[0].name='Auto y viajes'
    incoming.favs=[]
    phone.trackChanges()
    await phone.flush()
    assert.equal(await pc.pull(),true)
    assert.equal(existing.lists[0].name,'Auto y viajes')
    assert.deepEqual(existing.favs,['o0'])
    assert.deepEqual(existing.lists[0].ids,[id,'o0'])
    assert.equal(await pc.pull(),false)
    await phone.remove(streaming[0])
    await pc.pull()
    assert.equal(pc.tracks.size,0)
    const restored=combineTracks([local],pc.tracks)
    assert.equal(restored[0].local,true)
    assert.equal(restored[0].cloud,undefined)
  }finally{globalThis.fetch=sourceFetch}
})
test('Sin conexión, las canciones locales y sus listas no se envían a la cuenta',async()=>{
  const pref={favs:['local'],lists:[{id:'p1765555555555',name:'PC',ids:['local']}]}
  const pc=new Cloud(pref,()=>{})
  const originalFetch=globalThis.fetch
  try{
    globalThis.fetch=()=>{throw new TypeError('sin conexión')}
    await assert.rejects(pc.pull(),/conectar/)
    pc.trackChanges()
    assert.equal(pc.pending.length,0)
    assert.equal(pref.lists[0].ids[0],'local')
  }finally{globalThis.fetch=originalFetch}
})
test('Se guarda YouTube sin MP3 previos, se actualiza en la otra sesión y se aísla por cuenta',async()=>{
  const original=globalThis.fetch
  try{
    globalThis.fetch=(path,opts)=>query(path,opts,'yt-owner')
    const device=()=>new Cloud({favs:[],lists:[]},()=>{})
    const phone=device(),pc=device()
    await Promise.all([phone.pull(),pc.pull()])
    const key='PLC77007E23FF423C6',name='Para manejar'
    assert.equal((await phone.linkPlaylist('add',key,name)).youtube.length,1)
    assert.ok(await pc.pull())
    assert.deepEqual(pc.youtube,[{id:key,name}])
    const same=await pc.linkPlaylist('add',key,'Otra lista')
    assert.equal(same.duplicate,true)
    assert.equal(same.youtube[0].name,name)
    await pc.linkPlaylist('rename',key,'Nocturna')
    await phone.pull()
    assert.equal(phone.youtube[0].name,'Nocturna')
    assert.deepEqual((await (await query('/api/library',{},'yt-other')).json()).youtube,[])
    const mp3Blob=new Blob([mp3],{type:'audio/mpeg'})
    await phone.upload({...meta,id,size:mp3.length,added:Date.now()},mp3Blob)
    phone.prefs.favs=[id]
    phone.trackChanges()
    await phone.flush()
    await pc.pull()
    assert.equal(pc.youtube[0].name,'Nocturna')
    assert.deepEqual(pc.prefs.favs,[id])
    await pc.remove(pc.tracks.get(id))
    await phone.pull()
    assert.equal(phone.youtube[0].name,'Nocturna')
    await phone.linkPlaylist('remove',key)
    await pc.pull()
    assert.deepEqual(pc.youtube,[])
    assert.equal((await query('/api/youtube',{method:'PATCH'},null)).status,401)
    assert.equal((await query('/api/youtube',{method:'PATCH',headers:{Origin:'https://other.test'}})).status,403)
    assert.equal((await update('/api/youtube',{type:'add',id:'bad?list',name:'No'})).status,400)
  }finally{globalThis.fetch=original}
})
test('Dos dispositivos agregan playlists al mismo tiempo',async()=>{
  const write=id=>query('/api/youtube',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,name:id,type:'add'})},'yt-concurrent')
  const ids=['PL_longtest101','PL_longtest202']
  assert.deepEqual((await Promise.all(ids.map(write))).map(r=>r.status),[200,200])
  const result=await (await query('/api/library',{},'yt-concurrent')).json()
  assert.deepEqual(result.youtube.map(x=>x.id).sort(),ids)
})

import {pack,wouldOverflow,sendBatch} from '../public/batch.js'
import {createHash} from 'node:crypto'
const postBody=(path,data,owner='alpha',headers={})=>query(path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)},owner)
const libraryFor=async owner=>(await (await query('/api/library',{},owner)).json()).tracks
const shared=async(owner='alpha',search='')=>(await (await query('/api/community'+search,{},owner)).json()).tracks
const send=(body,owner='alpha',headers={})=>query('/api/import',{method:'POST',body,headers:{'Content-Type':'application/vnd.musica.batch',...headers}},owner)
const clearCooldown=async owner=>(await worker.getD1Database('DB')).prepare('UPDATE music_import SET lease_until=0 WHERE owner=?').bind(owner).run()
const asItem=async bytes=>{
  const file=new Blob([bytes]),id=await fingerprint(file)
  return {file,track:{...meta,id,size:file.size}}
}
test('Un lote conserva los bytes, filtra entradas inválidas, no duplica y limita la concurrencia',async()=>{
  const songs=await Promise.all([mp3,await readFile('public/audio/1.mp3'),Buffer.alloc(12288)].map(asItem))
  songs[0].track.cover='/9j/2Q=='
  const batch=pack(songs)
  assert.equal((await send(batch.slice(0,4096),null)).status,401)
  const r=await send(batch)
  const data=await r.json()
  assert.equal(r.status,200,JSON.stringify(data))
  assert.deepEqual(data.inserted,songs.slice(0,2).map(x=>x.track.id))
  assert.deepEqual(data.rejected,[songs[2].track.id])
  assert.equal((await send(batch)).status,429)
  await clearCooldown('alpha')
  const again=await (await send(batch)).json()
  assert.equal(again.duplicates.length,2)
  assert.equal(again.inserted.length,0)
  assert.equal((await libraryFor('alpha')).length,2)
  assert.equal((await shared('beta')).length,0)
  assert.equal((await libraryFor('beta')).length,0)
  for(const song of songs.slice(0,2)){
    const r=await query('/api/tracks/'+song.track.id+'/audio',{},'alpha')
    assert.deepEqual(Buffer.from(await r.arrayBuffer()),Buffer.from(await song.file.arrayBuffer()))
  }
  const rejected=pack([songs[0],songs[0]]).slice(0,4096)
  assert.equal((await send(rejected,'beta')).status,400)
  assert.equal((await send(batch.slice(0,4096),'beta')).status,400)
  assert.equal((await libraryFor('beta')).length,0)
})
test('Solo el propietario publica con permiso, un tercero escucha por rango, puede reportar y se puede retirar',async()=>{
  const [song]=await libraryFor('alpha')
  const payload={tracks:[song],rights:'own-or-authorized-v1'}
  assert.equal((await postBody('/api/community',{tracks:[song]})).status,400)
  assert.equal((await (await postBody('/api/community',payload,'beta')).json()).added,0)
  assert.equal((await (await postBody('/api/community',payload)).json()).added,1)
  assert.equal((await (await postBody('/api/community',payload)).json()).added,0)
  const [t]=await shared('beta')
  assert.ok(t&&!t.mine&&!t.owner&&!t.object_key&&!t.revision&&t.id!==song.id)
  assert.equal((await shared('beta','?mine=1')).length,0)
  assert.equal((await shared('alpha','?mine=1&q=Viaje')).length,1)
  assert.equal((await shared('beta','?q=Ninguna')).length,0)
  const path='/api/community/'+t.id
  assert.equal((await query(path+'/audio',{},null)).status,401)
  assert.equal((await query(path,{method:'DELETE'},'beta')).status,404)
  assert.equal((await query('/api/tracks/'+song.id+'/audio',{},'beta')).status,404)
  const range=await query(path+'/audio',{headers:{Range:'bytes=4-900'}},'beta')
  assert.equal(range.status,206)
  assert.deepEqual(Buffer.from(await range.arrayBuffer()),mp3.subarray(4,901))
  assert.equal((await query(path+'/cover',{},'beta')).status,200)
  assert.equal((await postBody(path+'/report',{reason:'rights'},'beta')).status,200)
  assert.equal((await shared('beta')).length,0)
  assert.equal((await query(path+'/audio',{},'beta')).status,404)
  assert.equal((await query(path+'/audio',{method:'HEAD'},'charlie')).status,200)
  assert.equal((await query(path,{method:'DELETE'},'alpha')).status,200)
  assert.equal((await query(path+'/audio',{},'charlie')).status,404)
  assert.equal((await query(path+'/cover',{},'charlie')).status,404)
  assert.equal((await libraryFor('alpha')).length,2)
})
test('La PC puede importar canciones públicas pero no leer la biblioteca, y el permiso se puede revocar',async()=>{
  const key='1'.repeat(64),digest=createHash('sha256').update(key).digest('hex')
  const headers={'X-Music-Upload':key}
  const p='/api/import'
  const check=()=>postBody(p+'/check',{ids:[id]},null,headers)
  assert.equal((await check()).status,401)
  assert.equal((await postBody(p+'/authorize',{digest,allowPrivateUpload:true},'device')).status,400)
  assert.equal((await postBody(p+'/authorize',{digest,allowPublicUpload:true},'device')).status,200)
  assert.deepEqual((await (await check()).json()).existing,[])
  assert.equal((await query('/api/library',{headers},null)).status,403)
  assert.equal((await postBody('/api/community',{},null,headers)).status,403)
  assert.equal((await send(pack([await asItem(mp3)]),null,headers)).status,200)
  assert.deepEqual((await (await check()).json()).existing,[id])
  const deviceSongs=await libraryFor('device')
  assert.equal(deviceSongs.length,1)
  assert.ok(deviceSongs[0].catalogCode)
  assert.equal((await query('/api/listen/'+deviceSongs[0].catalogCode+'/audio',{method:'HEAD'},null)).status,200)
  assert.equal((await shared('beta')).length,0)
  assert.equal((await postBody(p+'/finish',{},null,headers)).status,200)
  assert.equal((await check()).status,401)
})
test('El cliente limita el tamaño y reintenta la sobrecarga con espera',async()=>{
  const item=await asItem(mp3)
  assert.equal(wouldOverflow(12,4096,128),true)
  assert.equal(wouldOverflow(1,47*1024*1024,2*1024*1024),true)
  assert.equal(wouldOverflow(0,0,77*1024*1024),false)
  const real=global.fetch, waits=[]
  let n=0
  try{
    global.fetch=async (url,o)=>n++?send(o.body,'retry'):new Response('',{status:429,headers:{'Retry-After':'4'}})
    const data=await sendBatch([item],()=>{},async n=>waits.push(n))
    assert.deepEqual(data.inserted,[id])
    assert.equal(n,2)
    assert.ok(waits[0]>=4000)
  }finally{global.fetch=real}
})

test('Un aporte editado o eliminado deja de estar disponible y nunca reaparece por una reimportación',async()=>{
  const owner='editing', other='listener'
  const file=await asItem(mp3)
  assert.equal((await send(pack([file]),owner)).status,200)
  const publish=async()=>{
    const [track]=await libraryFor(owner)
    const result=await postBody('/api/community',{tracks:[track],rights:'own-or-authorized-v1'},owner)
    assert.equal((await result.json()).added,1)
    return (await shared(owner,'?mine=1'))[0].id
  }
  const path=async id=>(await query('/api/community/'+id+'/audio',{method:'HEAD'},other)).status
  const original=await publish()
  const [track]=await libraryFor(owner)
  assert.equal(await path(original),200)
  const save=await query('/api/tracks/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...track,title:'Privado'})},owner)
  assert.equal(save.status,200)
  assert.equal(await path(original),404)
  const second=await publish()
  assert.notEqual(original,second)
  const [song]=await libraryFor(owner)
  assert.equal((await query('/api/tracks/'+id,{method:'DELETE',headers:{'X-Onda-Revision':song.revision}},owner)).status,200)
  await clearCooldown(owner)
  assert.equal((await send(pack([file]),owner)).status,200)
  assert.equal(await path(second),404)
  assert.equal((await shared(owner,'?mine=1')).length,0)
})
test('La comunidad admite selección múltiple, paginación estable y no filtra los datos de la cuenta',async()=>{
  const db=await worker.getD1Database('DB'), owner='pagination-user'
  const rows=Array.from({length:41},(_,i)=>({id:'m128-'+i.toString(16).padStart(64,'0'),revision:'test-'+i}))
  await db.batch(rows.map(({id,revision})=>db.prepare(`INSERT INTO music(owner,id,object_key,title,artist,album,duration,size,added,revision)
    VALUES(?,?,?,'Contenido local','Alias','Test',1,128,1,?)`).bind(owner,id,'example/'+revision,revision)))
  const share=tracks=>postBody('/api/community',{tracks,rights:'own-or-authorized-v1'},owner)
  assert.equal((await share(rows)).status,400)
  assert.equal((await (await share(rows.slice(0,30))).json()).added,30)
  assert.equal((await (await share(rows.slice(30))).json()).added,11)
  const first=await (await query('/api/community?q=Alias',{},'someone')).json()
  assert.equal(first.tracks.length,40)
  assert.ok(first.next)
  const last=await shared('someone','?q=Alias&cursor='+first.next)
  assert.equal(last.length,1)
  assert.equal(new Set([...first.tracks,...last].map(t=>t.id)).size,41)
  assert.ok(!JSON.stringify(first).includes(owner))
  assert.ok(!JSON.stringify(first).includes('example/'))
  assert.equal((await shared('someone','?mine=1')).length,0)
})
test('El importador rechaza autorizaciones vencidas, de otro origen o revocadas por el usuario',async()=>{
  const owner='pairing-test',key='2'.repeat(64),digest=createHash('sha256').update(key).digest('hex')
  const grant={digest,allowPublicUpload:true}
  const check=()=>postBody('/api/import/check',{ids:[id]},null,{'X-Music-Upload':key})
  assert.equal((await postBody('/api/import/authorize',grant,owner,{Origin:'https://otro.test'})).status,403)
  assert.equal((await postBody('/api/import/authorize',grant,owner)).status,200)
  assert.equal((await check()).status,200)
  const db=await worker.getD1Database('DB')
  await db.prepare('UPDATE music_import SET expires=0 WHERE owner=?').bind(owner).run()
  assert.equal((await check()).status,401)
  assert.equal((await postBody('/api/import/authorize',grant,owner)).status,200)
  assert.equal((await query('/api/import/authorize',{method:'DELETE'},owner)).status,200)
  assert.equal((await check()).status,401)
})

test('Pedidos reúne votos, los retira por cuenta y no filtra una biblioteca privada',async()=>{
  const p='/api/community/requests'
  const track={title:'Canción',artist:'Música'},body={action:'request',...track}
  const list=async(viewer='alice',suffix='')=>(await (await query(p+suffix,{},viewer)).json()).items
  assert.equal((await query(p,{},null)).status,401)
  assert.equal((await postBody(p,{...body,title:'<img>'})).status,400)
  assert.equal((await postBody(p,body,'alice')).status,200)
  assert.equal((await (await postBody(p,{...body,title:' CANCION '},'alice')).json()).already,true)
  assert.equal((await postBody(p,body,'bob')).status,200)
  assert.deepEqual((await list())[0],{...track,votes:2,mine:1,available:null})
  assert.equal((await list('other','?mine=1')).length,0)
  assert.equal((await list('bob','?q=Cancion')).length,1)
  const song=await (await put('/api/tracks/'+id,mp3)).json()
  assert.equal((await list())[0].available,null)
  const share=await postBody('/api/community',{rights:'own-or-authorized-v1',tracks:[{id,revision:song.track.revision}]},'test-a')
  assert.equal((await share.json()).added,1)
  const shared=(await list())[0].available
  assert.ok(shared)
  const direct=await (await query('/api/community/'+shared,{},'alice')).json()
  assert.equal(direct.track.title,track.title)
  assert.equal(direct.track.owner,undefined)
  assert.equal(direct.track.object_key,undefined)
  assert.equal((await query('/api/community/'+shared,{},null)).status,401)
  assert.equal((await postBody('/api/community/'+shared+'/report',{reason:'spam'},'alice')).status,200)
  assert.equal((await list())[0].available,null)
  assert.equal((await query('/api/community/'+shared,{},'alice')).status,404)
  assert.equal((await list('bob'))[0].available,shared)
  await query('/api/community/'+shared,{method:'DELETE'})
  assert.equal((await list('bob'))[0].available,null)
  await postBody(p,{...body,action:'remove'},'alice')
  assert.equal((await list())[0].votes,1)
  assert.equal((await list())[0].mine,0)
  await postBody(p,{...body,action:'remove'},'bob')
  assert.equal((await list()).length,0)
})
test('Control remoto aislado, requiere autorización y confirma una sola ejecución',async()=>{
  const p='/api/devices',state={title:'Tema',artist:'Artista',volume:.7,playing:true,position:23,duration:216}
  const join={action:'join',label:'PC',state}
  assert.equal((await query(p,{},null)).status,401)
  assert.equal((await postBody(p,join,'alpha',{'X-Music-Upload':'test'})).status,403)
  const {id:target,secret}=await (await postBody(p,join)).json()
  const list=async who=>(await (await query(p,{},who)).json()).devices
  assert.ok(target&&secret)
  assert.equal((await list('beta')).length,0)
  assert.equal((await list('alpha'))[0].secret,undefined)
  const send={action:'send',id:target,requestId:crypto.randomUUID(),op:'next'}
  assert.equal((await postBody(p,send,'beta')).status,404)
  assert.equal((await postBody(p,{...send,op:'start',track:'m500-abcdef0',value:12})).status,400)
  assert.equal((await postBody(p,{...send,op:'volume',value:20})).status,400)
  assert.equal((await postBody(p,send)).status,200)
  assert.equal((await postBody(p,{...send,requestId:crypto.randomUUID()})).status,409)
  const pulse={action:'pulse',id:target,secret,state}
  assert.equal((await postBody(p,{...pulse,secret:crypto.randomUUID()})).status,404)
  assert.deepEqual((await (await postBody(p,pulse)).json()).command,{op:'next',id:send.requestId})
  await postBody(p,{...pulse,ack:send.requestId,result:'ok'})
  assert.equal((await list('alpha'))[0].ack,send.requestId)
  await postBody(p,send)
  assert.equal((await (await postBody(p,pulse)).json()).command,null)
  const sharedId='a-'+(await (await query('/api/catalog',{},null)).json()).tracks[0].code
  const begin={...send,op:'start',value:0,track:sharedId,requestId:crypto.randomUUID()}
  assert.equal((await postBody(p,{...begin,queue:[sharedId,'a-'+crypto.randomUUID()]})).status,400)
  assert.equal((await postBody(p,begin)).status,200)
  const fromCatalog=await (await postBody(p,{...pulse,state:{...state,track:sharedId}})).json()
  assert.equal(fromCatalog.command.track,sharedId)
  assert.equal((await list('alpha'))[0].state.track,sharedId)
  await postBody(p,{action:'leave',id:target},'beta')
  assert.equal((await list('alpha')).length,1)
  await postBody(p,{action:'leave',id:target})
  assert.equal((await postBody(p,pulse)).status,404)
  const stale=await (await postBody(p,join)).json()
  await (await worker.getD1Database('DB')).prepare('UPDATE player_devices SET updated=0 WHERE id=?').bind(stale.id).run()
  assert.equal((await list('alpha')).length,0)
  assert.equal((await postBody(p,{...pulse,...stale})).status,404)
})
test('Dos inicios simultáneos reservan una sola salida por cuenta. La clave del receptor no se comparte',async()=>{
  const path='/api/devices',owner='auto-output-a'
  const route=(label,extra={},who=owner)=>postBody(path,{action:'route',label,...extra},who)
  const pair=await Promise.all(['PC Windows','iPhone'].map(async name=>good(await route(name))))
  assert.equal(pair.filter(x=>x.starting).length,1)
  const key=pair.find(x=>x.receiver).receiver
  assert.ok(key.id&&key.secret)
  const state={playing:true,position:4,duration:200,volume:.7,title:'Sonando',track:'o1'}
  const pulse=playing=>postBody(path,{action:'pulse',...key,state:{...state,playing}},owner)
  assert.equal((await pulse(false)).status,200)
  assert.equal((await good(await route('Antes de que el navegador habilite audio'))).starting,true)
  assert.equal((await pulse(true)).status,200)
  const answer=await good(await route('Otro equipo'))
  assert.equal(answer.target.id,key.id)
  assert.equal(answer.target.state.playing,true)
  assert.equal(answer.target.state.track,'o1')
  assert.equal(JSON.stringify(answer).includes(key.secret),false)
  assert.equal(answer.target.starting,false)
  assert.equal((await route('otro',{id:key.id,secret:crypto.randomUUID()})).status,404)
  assert.equal((await route('otro',key,'auto-output-b')).status,404)
  assert.ok((await good(await route('Otra cuenta',{},'auto-output-b'))).receiver)
  assert.equal((await route('Otro equipo',{},null)).status,401)
  assert.equal((await pulse(false)).status,200)
  const reused=await good(await route(key.label,key))
  assert.equal(reused.receiver.id,key.id)
  assert.equal((await good(await query(path,{},owner))).devices.length,1)
  const db=await worker.getD1Database('DB')
  await db.prepare('UPDATE player_devices SET updated=0 WHERE owner=?').bind(owner).run()
  const next=await good(await route('iPhone'))
  assert.notEqual(next.receiver.id,key.id)
  assert.equal((await pulse(true)).status,404)
})
test('La detección automática también reconoce salidas anteriores que el usuario habilitó desde Dispositivos',async()=>{
  const owner='auto-output-legacy',path='/api/devices'
  const register=async(label,playing)=>good(await postBody(path,{action:'join',label,
    state:{playing,position:1,duration:89,volume:.6,title:'Demo',track:'o0'}},owner))
  const pc=await register('PC Windows',true)
  await register('iPhone',false)
  const response=await good(await postBody(path,{action:'route',label:'Mac'},owner))
  assert.equal(response.target.id,pc.id)
  assert.equal(response.target.label,'PC Windows')
  assert.equal(response.receiver,undefined)
})
test('El género se guarda en la cuenta y se ve en el catálogo público',async()=>{
  const song=(await (await query('/api/library')).json()).tracks.find(s=>s.id===id)
  const res=await update('/api/tracks/'+id,{...song,genre:'Funk'})
  assert.equal((await res.json()).track.genre,'Funk')
  assert.equal((await (await query('/api/library')).json()).tracks.find(s=>s.id===id).genre,'Funk')
  const directory=await (await query('/api/catalog',{},null)).json()
  assert.equal(directory.tracks.find(t=>t.code===song.catalogCode).genre,'Funk')
})

const jam=(action,extra={},account=null)=>postBody('/api/jam',{action,...extra},account)
const sampleJam={name:'Patio',consent:'titles-only-v1',tracks:['A','B','C','D'].map((title,i)=>({id:'m500-abcd'+i,title,artist:'ABC',category:'House',url:'private',cover:'secret'}))}
const good=async resp=>{
  const data=await resp.json()
  assert.equal(resp.status,200,JSON.stringify(data).slice(0,120))
  return data
}
test('Jam protege el audio y permite un perfil por cuenta de ChatGPT en varios dispositivos',async()=>{
  const owner='host-A',other='listener-A'
  assert.equal((await jam('create',sampleJam)).status,403)
  assert.equal((await jam('create',{...sampleJam,consent:''},owner)).status,400)
  const {code,tracks}=await good(await jam('create',sampleJam,owner))
  assert.equal(tracks[0].id,sampleJam.tracks[0].id)
  assert.equal((await jam('create',sampleJam,owner)).status,409)
  assert.equal((await jam('sync',{code})).status,403)
  const auth={code,alias:'Invitado',token:crypto.randomUUID(),guest:true}
  const join=await good(await jam('join',auth,other))
  assert.equal(join.host,false)
  assert.deepEqual(Object.keys(join.tracks[0]).sort(),['artist','category','title'])
  for(const secret of ['private','secret','host-A','listener-A',auth.token,'m500-abcd','people'])assert.ok(!JSON.stringify(join).includes(secret))
  assert.equal((await jam('sync',auth)).status,403)
  assert.equal((await jam('sync',auth,'outsider')).status,403)
  const row=await good(await jam('add',{...auth,song:0},other))
  const phone={...auth,token:crypto.randomUUID()}
  const rejoin=await good(await jam('join',phone,other))
  assert.equal(rejoin.guests,1)
  const twice=await good(await jam('vote',{...phone,song:0,on:true},other))
  assert.equal(twice.queue[0].votes,1)
  assert.equal(row.version,twice.version)
  assert.deepEqual(await good(await jam('sync',{...phone,version:row.version},other)),{same:true})
  for(const action of ['first','approve','take','close','drop','rotate','settings','block','fill','idle']){
    assert.equal((await jam(action,{...auth,song:0},other)).status,403,action)
  }
  const m=await good(await jam('mine',{},owner))
  assert.equal(m.guests,1)
  assert.ok(!JSON.stringify(m).includes('listener-A'))
  await good(await jam('block',{code,member:m.people[0].key},owner))
  assert.equal((await jam('join',phone,other)).status,403)
  await good(await jam('close',{code},owner))
  assert.deepEqual(await good(await jam('mine',{},owner)),{empty:true})
})
test('Jam admite invitados sin cuenta, votos concurrentes, aprobación, límite, bloqueo y renovación de QR',async()=>{
  const owner='host-B',ticket=await good(await jam('create',{...sampleJam,moderate:true},owner))
  const {code}=ticket
  const host=(action,data={})=>jam(action,{code,...data},owner)
  const guests=Array.from({length:4},(_,i)=>({token:crypto.randomUUID(),alias:'Amigo '+i,code,guest:true}))
  await Promise.all(guests.map(async g=>good(await jam('join',g))))
  await Promise.all(guests.map(async g=>good(await jam('add',{...g,song:0}))))
  const poll=await good(await host('sync'))
  assert.equal(poll.queue.length,1)
  assert.equal(poll.queue[0].votes,4)
  assert.equal(poll.queue[0].approved,false)
  assert.equal((await host('take',{song:0})).status,409)
  await good(await host('approve',{song:0}))
  await good(await host('settings',{...ticket.settings,limit:1,locked:true,moderate:false}))
  assert.equal((await jam('join',{code,alias:'Otro',token:crypto.randomUUID()})).status,403)
  const g=guests.find(x=>x.alias!==poll.queue[0].by)
  await good(await jam('add',{...g,song:1}))
  assert.equal((await jam('add',{...g,song:2})).status,409)
  const first=await good(await host('first',{song:1}))
  assert.equal(first.queue[0].song,1)
  const take=await good(await host('take',{song:1}))
  assert.equal(take.now,1)
  assert.deepEqual(take.played,[1])
  await good(await host('idle',{song:1}))
  await good(await host('fill',{songs:[0,2,2,3]}))
  const rotated=await good(await host('rotate'))
  assert.notEqual(rotated.code,code)
  assert.equal(rotated.guests,0)
  assert.deepEqual(rotated.queue.map(r=>r.song),[0,2,3])
  assert.equal((await jam('sync',g)).status,404)
  const db=await worker.getD1Database('DB')
  await db.prepare('UPDATE live_jams SET expires=0 WHERE owner=?').bind(owner).run()
  assert.equal((await jam('sync',{code:rotated.code},owner)).status,404)
})
test('El celular envía una cola a la PC, recibe confirmación y maneja tiempo, volumen, orden y fin de tema',async()=>{
  const {executeCommand,describe}=await import('../public/devices.js')
  const library=['o0','o1','o2','o3'],owner='pc-radio',path='/api/devices'
  const pc={get id(){return this.queue[this.pos]},get track(){return {title:'Tema '+this.id,artist:'B'}},
    queue:[library[0]],pos:0,elapsed:0,duration:200,volume:.74,repeat:2,playing:false,
    play(){this.playing=true},pause(){this.playing=false},volumeTo(level,mute){this.volume=level;this.muted=mute},
    jump(i,auto=true){this.pos=i;this.playing=auto},seek(v){this.elapsed=v},notify(){},save(){},
    enqueue(t,next){this.queue.splice(next?this.pos+1:this.queue.length,0,t)},remove(i){this.queue.splice(i,1)}}
  const post=async data=>good(await postBody(path,data,owner))
  const {id:receiver,secret}=await post({action:'join',label:'PC',state:describe(pc)})
  const pulse=(ack={})=>post({action:'pulse',id:receiver,secret,state:describe(pc),...ack})
  const send=async(op,data={})=>{
    const requestId=crypto.randomUUID()
    await post({action:'send',op,value:0,requestId,id:receiver,...data})
    const {command,active}=await pulse()
    assert.equal(active,true)
    assert.equal(command.id,requestId)
    const result=await executeCommand(command,pc,async()=>library)
    assert.equal(result,'ok')
    assert.equal((await pulse({ack:command.id,result})).command,null)
    const [d]=(await good(await query(path,{},owner))).devices
    assert.equal(d.ack,command.id)
    return d.state
  }
  await post({action:'watch',id:receiver})
  assert.equal((await pulse()).active,true)
  const s=await send('start',{value:23,track:'o1',single:true,queue:['o1','o2','o3']})
  assert.deepEqual([s.track,s.position,s.repeat,...s.next],['o1',23,0,'o2','o3'])
  assert.equal((await send('pause')).playing,false)
  assert.equal((await send('play')).playing,true)
  assert.equal((await send('seek',{value:77})).position,77)
  assert.equal((await send('volume',{value:.19})).volume,.19)
  assert.equal((await send('repeat',{value:1})).repeat,1)
  assert.equal((await send('soon',{track:'o0'})).next[0],'o0')
  assert.equal((await send('remove',{value:1})).next[0],'o2')
  assert.equal((await send('jump',{value:2})).track,'o3')
  assert.equal((await postBody(path,{action:'send',op:'start',value:0,requestId:crypto.randomUUID(),id:receiver,track:'o1',queue:['o1','m30-aabb']},owner)).status,400)
  pc.finished=crypto.randomUUID();pc.playing=false
  await pulse()
  assert.equal((await good(await query(path,{},owner))).devices[0].state.finished,pc.finished)
  assert.equal((await good(await query(path,{},'another-profile'))).devices.length,0)
})

test('Solo el dueño crea y anula el enlace de una canción. Audio y carátula con enlace funcionan sin cuenta',async()=>{
  const owner='test-listener-A',other='test-listener-B',path='/api/tracks/'+id,link=path+'/link'
  const upload=()=>query(path,{method:'PUT',body:mp3,headers:{'content-type':'audio/mpeg','x-onda-song':Buffer.from(JSON.stringify(meta)).toString('base64')}},owner)
  const created=await upload()
  assert.equal(created.status,201)
  const info=await created.json()
  const cover='data:image/jpeg;base64,/9j/AAAA'
  const track=(await good(await query(path,{method:'PATCH',body:JSON.stringify({...meta,cover,revision:info.track.revision}),headers:{'Content-Type':'application/json'}},owner))).track
  const consent={confirm:'link-anyone-authorized-v1',revision:track.revision}
  assert.equal((await query(link,{},null)).status,401)
  assert.equal((await query(link,{},other)).status,404)
  assert.equal((await postBody(link,consent,null)).status,401)
  assert.equal((await postBody(link,consent,other)).status,409)
  assert.equal((await postBody(link,{revision:consent.revision},owner)).status,400)
  assert.equal((await postBody(link,consent,owner,{'X-Music-Upload':'pc'})).status,403)
  assert.equal((await postBody(link,consent,owner,{Origin:'https://outsider.example'})).status,403)
  const [a,b]=await Promise.all([1,2].map(async()=>good(await postBody(link,consent,owner))))
  assert.equal(a.code,b.code)
  assert.equal((await good(await query(link,{},owner))).code,a.code)
  assert.notEqual(a.code,track.revision)
  const library=await good(await query('/api/library',{},owner))
  assert.equal(library.tracks[0].hasLink,true)
  assert.ok(!JSON.stringify(library).includes(a.code))
  const listen='/api/listen/'+a.code
  const external=(url,options={})=>worker.dispatchFetch(origin+url,options)
  const clip=await external(listen+'/audio',{headers:{Range:'bytes=20-109'}})
  assert.equal(clip.status,206)
  assert.equal(clip.headers.get('Content-Range'),'bytes 20-109/'+mp3.length)
  assert.equal(clip.headers.get('ETag'),'"'+a.code+'"')
  assert.match(clip.headers.get('Cache-Control'),/no-store/)
  assert.deepEqual(Buffer.from(await clip.arrayBuffer()),mp3.subarray(20,110))
  assert.equal((await external(listen+'/audio',{method:'HEAD'})).headers.get('Content-Length'),String(mp3.length))
  assert.equal((await external(listen+'/cover')).headers.get('Content-Type'),'image/jpeg')
  assert.equal((await query(listen+'/audio',{method:'HEAD'},other)).status,200)
  assert.equal((await external('/api/listen/'+track.revision+'/audio')).status,404)
  assert.equal((await external(listen)).status,401)
  assert.equal((await external('/api/library')).status,401)
  assert.equal((await external(path+'/audio')).status,401)
  assert.equal((await external(listen+'/audio',{method:'DELETE'})).status,401)
  const revoke=(data,account=owner)=>query(link,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)},account)
  assert.equal((await revoke(a,other)).status,409)
  assert.equal((await revoke(a)).status,200)
  assert.equal((await external(listen+'/audio')).status,404)
  assert.equal((await external(listen+'/cover')).status,404)
  assert.equal((await query(path+'/audio',{method:'HEAD'},owner)).status,200)
  const newer=await good(await postBody(link,consent,owner))
  assert.notEqual(newer.code,a.code)
  assert.equal((await revoke(a)).status,409)
  assert.equal((await external('/api/listen/'+newer.code+'/audio',{method:'HEAD'})).status,200)
  const edited=await good(await query(path,{method:'PATCH',body:JSON.stringify({...meta,title:'Un nombre privado',revision:track.revision}),headers:{'Content-Type':'application/json'}},owner))
  assert.equal((await external('/api/listen/'+newer.code+'/audio')).status,404)
  assert.equal((await postBody(link,consent,owner)).status,409)
  const last=await good(await postBody(link,{...consent,revision:edited.track.revision},owner))
  await good(await query(path,{method:'DELETE',headers:{'X-Onda-Revision':edited.track.revision}},owner))
  assert.equal((await upload()).status,201)
  assert.equal((await external('/api/listen/'+last.code+'/audio')).status,404)
})

import {playlistInfo} from '../worker/playlist-links.mjs'
test('Playlist compartida en vivo, aislada por cuenta y revocable independientemente de sus canciones',async()=>{
  const db=await worker.getD1Database('DB')
  const owner='playlist-A',other='playlist-B',list='p1783471187364',name='Verano & <fiesta>'
  const ep='/api/playlists/'+list+'/link'
  const mine=async()=>good(await query('/api/library',{},owner))
  const external=(url,options={})=>worker.dispatchFetch(origin+url,options)
  const patch=(path,data)=>query(path,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)},owner)
  const save=(...ops)=>patch('/api/collection',{ops})
  const change=(add=[],drop=[],extra={})=>({type:'list',id:list,name,add,drop,...extra})
  const upload=async(i,account=owner)=>{
    const bytes=await readFile('public/audio/'+i+'.mp3')
    const key=await fingerprint(new Blob([bytes]))
    const resp=await query('/api/tracks/'+key,{method:'PUT',body:bytes,headers:{'content-type':'audio/mpeg','x-onda-song':Buffer.from(JSON.stringify({...meta,title:'Tema '+i+' de '+account})).toString('base64')}},account)
    assert.equal(resp.status,201)
    return (await resp.json()).track
  }
  const a=await upload(0),b=await upload(1),c=await upload(2)
  await upload(0,other)
  await good(await patch('/api/tracks/'+a.id,{...a,cover:'data:image/jpeg;base64,/9j/2Q=='}))
  await good(await save(change([b.id,a.id])))
  const grant={name,ids:[b.id,a.id],confirm:'playlist-anyone-live-v1'}
  assert.equal((await external(ep)).status,401)
  assert.equal((await postBody(ep,grant,null)).status,401)
  assert.equal((await postBody(ep,grant,other)).status,404)
  assert.equal((await postBody(ep,grant,owner,{Origin:'https://otro.example'})).status,403)
  assert.equal((await postBody(ep,grant,owner,{'X-Music-Upload':'pc'})).status,403)
  assert.equal((await postBody(ep,{...grant,confirm:''},owner)).status,400)
  assert.equal((await postBody(ep,{...grant,ids:[]},owner)).status,400)
  assert.equal((await postBody(ep,{...grant,ids:[b.id,c.id]},owner)).status,409)
  assert.equal((await postBody(ep,{...grant,name:'otra lista'},owner)).status,409)
  const [one,two]=await Promise.all([1,2].map(async()=>good(await postBody(ep,grant,owner))))
  assert.ok(one.code)
  assert.equal(one.code,two.code)
  assert.deepEqual(await good(await query(ep,{},owner)),one)
  assert.equal((await good(await query(ep,{},other))).code,null)
  const lib=await mine()
  assert.equal(lib.lists[0].hasLink,true)
  assert.ok(!lib.tracks.some(t=>t.hasLink||t.shareId))
  assert.ok(!JSON.stringify(lib).includes(one.code))
  const view=()=>playlistInfo(db,one.code)
  const published=await view()
  assert.equal(published.name,name)
  assert.deepEqual(published.tracks.map(t=>t.title),[b.title,a.title])
  for(const secret of [other,list,a.id,b.id,c.id,a.revision,b.revision,c.title,'object_key','/api/tracks/'])assert.ok(!JSON.stringify(published).includes(secret))
  const [first,second]=published.tracks
  assert.equal((await external(second.cover)).headers.get('Content-Type'),'image/jpeg')
  assert.equal((await external(second.source,{method:'HEAD'})).headers.get('Content-Length'),String(mp3.length))
  const part=await external(second.source,{headers:{Range:'bytes=23-49'}})
  assert.equal(part.status,206)
  assert.equal(part.headers.get('Content-Range'),'bytes 23-49/'+mp3.length)
  assert.deepEqual(Buffer.from(await part.arrayBuffer()),mp3.subarray(23,50))
  assert.equal((await external(second.source.replace('/1/','/0/'))).status,404)
  assert.equal((await external(second.source.replace('/1/','/2/'))).status,404)
  assert.equal((await external(first.source,{method:'DELETE'})).status,401)
  assert.equal((await external('/api/listen/'+one.code+'/audio')).status,404)
  assert.equal((await external('/api/tracks/'+c.id+'/audio')).status,401)
  const updated='Después'
  await good(await save(change([c.id],[b.id],{rename:true,name:updated})))
  const live=await view()
  assert.equal(live.name,updated)
  assert.deepEqual(live.tracks.map(t=>t.title),[a.title,c.title])
  assert.equal((await external(first.source,{method:'HEAD'})).status,404)
  assert.equal((await external(second.cover)).status,404)
  assert.equal((await external(live.tracks[0].source,{method:'HEAD'})).status,200)
  const song=await good(await postBody('/api/tracks/'+c.id+'/link',{revision:c.revision,confirm:'link-anyone-authorized-v1'},owner))
  const revoke=(code,account=owner)=>query(ep,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})},account)
  assert.equal((await revoke(one.code,other)).status,409)
  assert.equal((await revoke(one.code)).status,200)
  assert.equal(await view(),null)
  assert.equal((await external(live.tracks[0].source)).status,404)
  assert.equal((await external(live.tracks[0].cover)).status,404)
  assert.equal((await external('/api/listen/'+song.code+'/audio',{method:'HEAD'})).status,200)
  assert.ok(!(await mine()).lists[0].hasLink)
  const next=await good(await postBody(ep,{...grant,name:updated,ids:[a.id,c.id]},owner))
  assert.notEqual(next.code,one.code)
  assert.equal((await revoke(one.code)).status,409)
  const beforeDelete=await playlistInfo(db,next.code)
  await good(await query('/api/tracks/'+c.id,{method:'DELETE',headers:{'X-Onda-Revision':c.revision}},owner))
  assert.equal((await external(beforeDelete.tracks[1].source)).status,404)
  assert.equal((await playlistInfo(db,next.code)).tracks.length,1)
  await good(await save({type:'delete',id:list},change([a.id])))
  assert.equal(await playlistInfo(db,next.code),null)
  assert.equal((await external(beforeDelete.tracks[0].source)).status,404)
  assert.equal((await query('/api/tracks/'+a.id+'/audio',{method:'HEAD'},owner)).status,200)
})

test('Una playlist con muestras sincroniza su orden al compartirla, incluso sin otros MP3',async()=>{
  const owner='demo-playlist',key='p1787533921334',name='Sólo demos',original=globalThis.fetch
  globalThis.fetch=(path,opts)=>query(path,opts,owner)
  try{
    const list={id:key,name,ids:['o2','o0','o8']}
    const pc=new Cloud({favs:[],lists:[list]},()=>{})
    await pc.pull()
    pc.prefs.lists[0].syncSamples=true
    pc.trackChanges()
    await pc.flush()
    const {code}=await good(await postBody('/api/playlists/'+key+'/link',{...list,confirm:'playlist-anyone-live-v1'},owner))
    const db=await worker.getD1Database('DB')
    const phone=new Cloud({favs:[],lists:[]},()=>{})
    await phone.pull()
    assert.equal(phone.prefs.lists[0].hasLink,true)
    assert.deepEqual(phone.prefs.lists[0].ids,list.ids)
    phone.prefs.lists[0].ids=['o0','o5','o2']
    phone.trackChanges()
    await phone.flush()
    await pc.pull()
    assert.deepEqual(pc.prefs.lists[0].ids,phone.prefs.lists[0].ids)
    assert.deepEqual((await playlistInfo(db,code)).tracks.map(x=>x.sample),['o0','o5','o2'])
    phone.prefs.lists=[]
    phone.trackChanges()
    await phone.flush()
    await pc.pull()
    assert.deepEqual(pc.prefs.lists,[])
    assert.equal(await playlistInfo(db,code),null)
  }finally{globalThis.fetch=original}
})

test('Motor de sonido · exige sesión y escritura propia, deduplica y conserva ID3, audio y permisos',async()=>{
  const path='/api/acoustic'
  const trackId='m1250-0aefd'
  const owner='acoustic-owner'
  const item={id:trackId,sound:[1,480,62,61,39,55,13,100,53,36,36,32,22,14,11,6]}
  const post=(items,person=owner,headers={})=>query(path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify({items})},person)
  const db=await worker.getD1Database('DB')
  const code=crypto.randomUUID()
  await db.prepare("INSERT INTO music(owner,id,object_key,title,artist,album,duration,size,added,revision,bpm,catalog_code) VALUES(?,?,'ignore','Tema','Autor','Álbum',190,1250,1,'v',111,?)").bind(owner,trackId,code).run()
  assert.equal((await post([item],null)).status,401)
  assert.equal((await post([item],owner,{Origin:'https://other.test'})).status,403)
  assert.equal((await post([item],null,{'X-Music-Upload':'abc'})).status,403)
  for(const bad of [[],[item,item],[{...item,sound:[1]}],[{...item,sound:[1,999,...item.sound.slice(2)]}],[{...item,sound:[1,460,'t',...item.sound.slice(3)]}],[{...item,id:'a-'+code}],Array(33).fill(item)])assert.equal((await post(bad)).status,400)
  const miss=await post([item],'different-owner')
  assert.equal(miss.status,200)
  assert.deepEqual((await miss.json()).saved,[])
  const pull=async()=> (await query('/api/library',{},owner)).json()
  const before=await pull()
  assert.equal(before.tracks[0].acoustic,undefined)
  const reply=await post([item])
  const data=await reply.json()
  assert.equal(reply.status,200,JSON.stringify(data))
  assert.deepEqual(data,{saved:[trackId],changed:1})
  const after=await pull()
  assert.notEqual(after.revision,before.revision)
  assert.deepEqual(after.tracks[0],{...before.tracks[0],acoustic:item.sound})
  assert.deepEqual(await (await post([item])).json(),{saved:[trackId],changed:0})
  assert.equal((await pull()).revision,after.revision)
  assert.equal((await query('/api/library?since='+after.revision,{},owner)).status,204)
  const pub=await (await query('/api/catalog',{},null)).json()
  assert.deepEqual(pub.tracks.find(t=>t.code===code)?.acoustic,item.sound)
  assert.ok(!JSON.stringify(pub).includes(trackId))
})
