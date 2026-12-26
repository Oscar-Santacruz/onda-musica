import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {Miniflare} from 'miniflare'
import {loadDirectory,rate,nextAllowed} from '../public/directory.js'
import {curate} from '../public/curator.js'
import {catalog,suggest} from '../public/discover.js'
import {applyChanges} from '../worker/music.mjs'
import {diffGroups,mergeGroups} from '../public/cloud.js'
import {pack} from '../public/batch.js'
import {fingerprint} from '../public/library.js'

const publisher='authorized-publisher',other='second-private-owner',origin='https://musica.test'
const modules=[{type:'ESModule',path:'worker/test-public.mjs',contents:"import {musicAPI} from './music.mjs';export default {fetch:musicAPI}"},
  ...['music','playlist-links','import','jam','community','devices','corrections','empty-plan'].map(name=>({type:'ESModule',path:'worker/'+name+'.mjs'}))]
let site,db,mp3,code,foreign,revision,oldId
const fetchPage=(path,owner,opts={})=>site.dispatchFetch(origin+path,{...opts,headers:{Origin:origin,'X-Onda':'1',...(owner?{'oai-authenticated-user-id':owner}:{}),...opts.headers}})
const read=async(path,owner)=>{const r=await fetchPage(path,owner);assert.equal(r.status,200,path);return r.json()}
const toggle=(owner,data)=>fetchPage('/api/tracks/'+oldId+'/catalog',owner,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
before(async()=>{
  site=new Miniflare({modules,compatibilityDate:'2026-05-15',d1Databases:['DB'],r2Buckets:['BUCKET'],bindings:{MUSIC_PUBLIC_OWNER:publisher},cf:false})
  db=await site.getD1Database('DB')
  for(const file of (await readdir('drizzle')).filter(x=>x.endsWith('.sql')).sort())
    for(const s of (await readFile('drizzle/'+file,'utf8')).split('--> statement-breakpoint'))await db.prepare(s).run()
  mp3=await readFile('public/audio/0.mp3')
  oldId='m'+mp3.length+'-deadbeef';revision=crypto.randomUUID()
  const bucket=await site.getR2Bucket('BUCKET')
  await bucket.put('keep-me-private',mp3)
  foreign=crypto.randomUUID()
  const insert=`INSERT INTO music (owner,id,object_key,title,artist,album,duration,size,added,revision,artwork,catalog_code)
     VALUES(?,?,?,?,'Grupo','Disco',122,?,?,?,'/9j/2Q==',?)`
  await db.prepare(insert).bind(publisher,oldId,'keep-me-private','Original',mp3.length,5000,revision,null).run()
  await db.prepare(insert).bind(other,oldId,'second-key','Oculta',mp3.length,6000,crypto.randomUUID(),null).run()
  // Real catalog pagination, even with equal timestamps and more than one batch of old tracks.
  for(let start=0;start<504;start+=72)await db.batch(Array.from({length:72},(_,index)=>{
    const i=start+index
    return db.prepare(insert).bind(publisher,'m511-'+i,'key'+i,'Pista '+i,511,2000,crypto.randomUUID(),null)
  }))
})
after(async()=>site?.dispose())
test('El catálogo conserva la biblioteca histórica publicada y respeta los MP3 privados de otras cuentas',async()=>{
  const items=await loadDirectory(read)
  assert.equal(items.length,505)
  const first=items[0]
  code=first.catalogCode
  assert.equal(first.title,'Original')
  assert.equal(first.url,'/api/listen/'+code+'/audio')
  assert.equal(new Set(items.map(t=>t.id)).size,505)
  const data=JSON.stringify(await read('/api/catalog?owner='+other))
  for(const secret of ['keep-me-private',oldId,revision,foreign,'Oculta','object_key',publisher,other,'favs','dislikes'])assert.ok(!data.includes(secret),secret)
  assert.equal((await fetchPage('/api/library')).status,401)
  assert.equal((await fetchPage('/api/catalog?offset=-22')).status,400)
  assert.equal((await fetchPage('/api/catalog',undefined,{method:'POST'})).status,401)
  assert.equal((await fetchPage('/api/tracks/'+oldId+'/audio',null)).status,401)
  assert.equal((await fetchPage(first.cover)).status,200)
  assert.equal((await fetchPage('/api/listen/'+foreign+'/cover')).status,404)
  assert.equal((await fetchPage('/api/listen/'+foreign+'/audio',other,{method:'HEAD'})).status,404)
  const r=await fetchPage(first.url,null,{headers:{Range:'bytes=31-212'}})
  assert.equal(r.status,206)
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),mp3.subarray(31,213))
  assert.equal((await read('/api/library',publisher)).tracks[0].catalogCode,code)
  assert.equal((await fetchPage('/api/catalog',null,{headers:{'X-Music-Upload':'abc'}})).status,403)
})
test('Solo el titular puede retirar una canción y se invalidan su audio y portada sin borrar el MP3',async()=>{
  const data={on:false,code,revision}
  assert.equal((await toggle(null,data)).status,401)
  assert.equal((await toggle(other,data)).status,409)
  assert.equal((await toggle(publisher,{...data,revision:'stale'})).status,409)
  assert.equal((await toggle(publisher,data)).status,200)
  assert.equal((await fetchPage('/api/listen/'+code+'/audio')).status,404)
  assert.equal((await fetchPage('/api/listen/'+code+'/cover')).status,404)
  assert.equal((await fetchPage('/api/tracks/'+oldId+'/audio',publisher,{method:'HEAD'})).status,200)
  assert.equal((await loadDirectory(read)).length,504)
  assert.equal((await toggle(publisher,{on:true,revision})).status,200)
  assert.notEqual((await read('/api/catalog')).tracks[0].code,code)
  assert.equal((await fetchPage('/api/listen/'+code+'/audio')).status,404)
})
test('Todas las cuentas publican MP3 individuales y lotes automáticamente, sin duplicar sus copias propias',async()=>{
  const meta={title:'Nueva canción',artist:'Grupo',album:'Álbum',duration:123}
  const id=await fingerprint(new Blob([mp3]))
  for(const user of [other,publisher]){
    const put=await fetchPage('/api/tracks/'+id,user,{method:'PUT',headers:{'Content-Type':'audio/mpeg','X-Onda-Song':Buffer.from(JSON.stringify(meta)).toString('base64')},body:mp3})
    assert.equal(put.status,201)
    assert.ok((await put.json()).track.catalogCode)
    const blob=new Blob([await readFile('public/audio/1.mp3')])
    const body=pack([{file:blob,track:{id:await fingerprint(blob),size:blob.size,...meta,title:'Nueva por lote'}}])
    const result=await fetchPage('/api/import',user,{method:'POST',body,headers:{'Content-Type':body.type}})
    assert.equal((await result.json()).inserted.length,1)
  }
  const all=await loadDirectory(read)
  assert.equal(all.length,509)
  assert.equal(new Set(all.map(t=>t.catalogCode)).size,509)
  for(const title of ['Nueva canción','Nueva por lote'])assert.equal(all.filter(t=>t.title===title).length,2)
  for(const user of [other,publisher]){
    const own=(await read('/api/library',user)).tracks.filter(t=>t.catalogCode)
    const rest=await loadDirectory(path=>read(path,user),true)
    assert.equal(own.length+rest.length,all.length)
    assert.ok(rest[0].added>0&&rest[0].added%60000===0)
    assert.equal('added' in (await read('/api/catalog')).tracks[0],false)
    assert.ok(!own.some(t=>rest.some(a=>a.catalogCode===t.catalogCode)))
    assert.equal((await loadDirectory(path=>read(path,user))).length,509)
  }
  assert.equal((await loadDirectory(read,true)).length,509)
  const track=(await read('/api/library',other)).tracks.find(t=>t.id===id)
  const url='/api/listen/'+track.catalogCode+'/audio'
  const withdraw=user=>fetchPage('/api/tracks/'+id+'/catalog',user,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({on:false,revision:track.revision,code:track.catalogCode})})
  assert.equal((await withdraw(publisher)).status,409)
  assert.equal((await fetchPage(url,null,{method:'HEAD'})).status,200)
  assert.equal((await withdraw(other)).status,200)
  assert.equal((await fetchPage(url,null,{method:'HEAD'})).status,404)
  const retry=await fetchPage('/api/tracks/'+id,other,{method:'PUT',headers:{'Content-Type':'audio/mpeg','X-Onda-Song':Buffer.from(JSON.stringify(meta)).toString('base64')},body:mp3})
  assert.equal((await retry.json()).duplicate,true)
  assert.equal((await loadDirectory(read)).length,508)
  assert.equal((await fetchPage(url,null,{method:'HEAD'})).status,404)
})
test('Menos de esta es reversible, se sincroniza y no modifica playlists ni la valoración de otros usuarios',async()=>{
  const a={favs:[oldId],lists:[{id:'p1234567891234',ids:[oldId],name:'Ruta'}],dislikes:[]}
  const b=structuredClone(a)
  const publicId='a-'+(await read('/api/catalog')).tracks[0].code
  rate(b,oldId,'dislikes');rate(b,publicId,'dislikes')
  const ops=diffGroups(a,b)
  const synced=applyChanges(a,ops,new Set([oldId]))
  assert.deepEqual(synced.dislikes,[publicId,oldId])
  assert.deepEqual(synced.favs,[])
  assert.deepEqual(synced.lists,b.lists)
  const local={favs:['o7'],lists:[]}
  mergeGroups(local,synced,new Set([oldId]),new Set())
  assert.deepEqual(local.dislikes,[publicId,oldId])
  assert.deepEqual(local.favs,['o7'])
  assert.equal(rate(local,oldId,'dislikes'),false)
  assert.deepEqual(local.dislikes,[publicId])
  rate(local,publicId,'favs')
  assert.deepEqual(local.dislikes,[])
  const r=await fetchPage('/api/collection',publisher,{method:'PATCH',body:JSON.stringify({ops}),headers:{'Content-Type':'application/json'}})
  assert.equal(r.status,200)
  assert.deepEqual((await read('/api/library',publisher)).dislikes,[publicId,oldId])
  assert.deepEqual((await read('/api/library',other)).dislikes,[])
  assert.equal(JSON.stringify(await read('/api/catalog')).includes('dislikes'),false)
})
test('La radio, el DJ, las sugerencias y el avance de cola omiten temas marcados, incluso en repetición',()=>{
  const songs=catalog(['Aire','Fiesta','Calor','Viento'].map((title,i)=>({id:'m'+i,title,artist:'Grupo',duration:120,genre:'Rock'})))
  const dislikes=['m1','m2'],prefs={dislikes}
  for(const opts of [{seed:songs[0]},{prompt:'Fiesta Rock'},{mode:'discover'}]){
    const selection=curate(songs,{...opts,prefs})
    assert.ok(selection.tracks.length)
    assert.ok(selection.tracks.every(t=>!dislikes.includes(t.id)))
  }
  const sets=suggest(songs,[],[],dislikes)
  assert.ok(sets.length)
  assert.ok(sets.every(s=>s.ids.every(id=>!dislikes.includes(id))))
  const ids=songs.map(t=>t.id)
  assert.equal(nextAllowed(ids,0,dislikes),3)
  assert.equal(nextAllowed(ids,3,dislikes),-1)
  assert.equal(nextAllowed(ids,3,dislikes,true),0)
  assert.equal(nextAllowed(ids,0,ids,true),-1)
})

test('Directorio público. Solo se indexan las listas históricas del editor y las nuevas que se publican',async()=>{
  const id='p1234567800000',legacy='p1234567800001',brand='p1234567800002'
  const dbList=(owner,key,name,ids)=>db.prepare(`INSERT INTO collection(owner,revision,data) VALUES(?,?,?)
    ON CONFLICT(owner) DO UPDATE SET data=excluded.data,playlists_indexed=0`).bind(owner,'start',JSON.stringify({
      favs:['privado-fav'],dislikes:['rechazo'],lists:[{id:key,name,ids}],youtube:[{name:'Oculta'}]})).run()
  await dbList(publisher,id,'Lista A',['m511-1','m511-2'])
  await dbList(other,legacy,'Sin permiso',[oldId])
  const known=crypto.randomUUID()
  await db.prepare('INSERT INTO playlist_links(owner,list_id,code) VALUES(?,?,?)').bind(publisher,id,known).run()
  const directory=()=>read('/api/public-playlists')
  const d=await directory()
  assert.equal(d.items.length,1)
  assert.equal(d.items[0].code,known)
  assert.equal(d.items[0].count,2)
  for(const text of [publisher,other,id,legacy,'m511','Sin permiso','privado-fav','rechazo','Oculta','owner'])assert.ok(!JSON.stringify(d).includes(text))
  const [a,b]=d.items[0].ids.map(code=>'a-'+code)
  const save=(...ops)=>fetchPage('/api/collection',other,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({ops})})
  const op={type:'list',name:'Con otras canciones',id:brand,add:[b,oldId,a],drop:[],publish:true}
  assert.equal((await save(op)).status,200)
  const list=(await directory()).items.find(l=>l.name===op.name)
  assert.deepEqual(list.ids,[b.slice(2),a.slice(2)])
  const {playlistInfo}=await import('../worker/playlist-links.mjs')
  const published=await playlistInfo(db,list.code)
  assert.deepEqual(published.tracks.map(t=>t.title),['Pista 2','Pista 1'])
  assert.ok((await read('/api/library',other)).lists.find(l=>l.id===brand).published)
  await db.prepare("UPDATE music SET catalog_code='' WHERE catalog_code=?").bind(b.slice(2)).run()
  assert.equal((await playlistInfo(db,list.code)).tracks.length,1)
  assert.equal((await fetchPage(published.tracks[0].source)).status,404)
  assert.equal((await directory()).items.find(l=>l.name===op.name).count,1)
  const revoke=await fetchPage('/api/playlists/'+id+'/link',publisher,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:known})})
  assert.equal(revoke.status,200)
  await read('/api/library',publisher)
  assert.equal((await directory()).items.length,1)
  assert.equal(await playlistInfo(db,known),null)
  assert.equal((await fetchPage('/api/public-playlists?offset=-1')).status,400)
  assert.equal((await save({type:'delete',id:brand})).status,200)
  assert.deepEqual((await directory()).items,[])
})

test('Inicio público entrega la lista completa en orden incluso con más de 200 canciones',async()=>{
  const results=await db.prepare("SELECT catalog_code FROM music WHERE owner=? AND catalog_code<>'' ORDER BY id DESC LIMIT 261").bind(publisher).all()
  const keys=results.results.map(row=>row.catalog_code)
  assert.equal(keys.length,261)
  const owner='home-long-list',id='p1234567811234',link=crypto.randomUUID()
  const ids=keys.map(k=>'a-'+k)
  ids.splice(202,0,'m123456-privado','a-'+foreign)
  await db.prepare('INSERT INTO collection(owner,revision,data,playlists_indexed) VALUES(?,?,?,1)')
    .bind(owner,crypto.randomUUID(),JSON.stringify({lists:[{id,name:'Lista larga',ids}]})).run()
  await db.prepare('INSERT INTO playlist_links(owner,list_id,code,listed) VALUES(?,?,?,1)').bind(owner,id,link).run()
  const preview=(await read('/api/public-playlists')).items.find(l=>l.code===link)
  assert.equal(preview.count,261)
  assert.deepEqual(preview.ids,keys.slice(0,200))
  const page=await read('/api/public-playlists?complete=1&offset=0')
  assert.deepEqual(page.items.find(l=>l.code===link),{code:link,name:'Lista larga',count:261,ids:keys})
  assert.equal((await fetchPage('/api/public-playlists?complete=1&offset=-1')).status,400)
})

test('Inicio rápido. Una consulta devuelve los temas públicos necesarios. Los ID privados sólo viajan a su cuenta',async()=>{
  const path='/api/public-playlists?complete=1&home=1&offset=0'
  const personal='/api/library?complete=1&home=1&offset=0'
  const playlist=(await read(path)).items.find(item=>item.name==='Lista larga')
  assert.equal(playlist.count,261)
  const owner='another-list-maker',list_id='p1234567890199'
  const data={lists:[{id:list_id,name:'Repetidos',ids:['a-'+playlist.ids[0],'a-'+playlist.ids[2],oldId,'o2']}]}
  await db.prepare('INSERT INTO collection(owner,revision,data,playlists_indexed) VALUES(?,?,?,1)').bind(owner,crypto.randomUUID(),JSON.stringify(data)).run()
  await db.prepare('INSERT INTO playlist_links(owner,list_id,code,listed) VALUES(?,?,?,1)').bind(owner,list_id,crypto.randomUUID()).run()
  const guest=await read(path)
  assert.equal(guest.tracks.length,261)
  assert.deepEqual(new Set(guest.tracks.map(t=>t.code)),new Set(playlist.ids))
  assert.deepEqual(guest.items.find(l=>l.name==='Repetidos').ids,[playlist.ids[0],playlist.ids[2],'o2'])
  for(const row of guest.tracks)assert.deepEqual(Object.keys(row).sort(),['art','artist','code','duration','title'])
  for(const k of [other,publisher,oldId,foreign,revision,'object_key','libraryId','artwork','m511-','acoustic'])assert.ok(!JSON.stringify(guest).includes(k))
  assert.deepEqual(await read(path,publisher),guest)
  assert.deepEqual(await read(personal,other),guest)
  assert.deepEqual(await read(personal,owner),guest)
  assert.equal((await fetchPage(personal)).status,401)
  const mine=await read(personal,publisher)
  assert.ok(mine.tracks.every(t=>/^m/.test(t.libraryId)))
  assert.deepEqual(mine.tracks.map(({libraryId,...t})=>t),guest.tracks)
  assert.equal((await fetchPage('/api/library?home=1&offset=-1',publisher)).status,400)
})
