import {managePlaylist,playlistMedia} from './playlist-links.mjs'
import {jamAPI} from './jam.mjs'
import {devices} from './devices.mjs'
import {community} from './community.mjs'
import {grantFromRequest,importBatch,manageImport} from './import.mjs'
const trackRE=/^m\d{1,10}-[a-f0-9]{1,64}$/
const sampleID=id=>typeof id==='string'&&/^o[0-8]$/.test(id)
const listRE=/^p\d{10,18}$/
const MAX_AUDIO=80*1024*1024
const noCache={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}
const json=(value,status=200)=>Response.json(value,{status,headers:noCache})
const problem=(status,error)=>json({error},status)
const missing=()=>problem(404,'La canción ya no está en tu cuenta.')
const invalid=()=>problem(400,'Revisá el archivo o los datos enviados.')
const conflict=()=>problem(409,'La biblioteca cambió en otro dispositivo. Actualizá y volvé a intentar.')
const fields='id,title,artist,album,genre,duration,size,added,revision,artwork IS NOT NULL as art,share_id AS shareId,listen_code IS NOT NULL as hasLink'
const empty={favs:[],lists:[]}
const makeRevision=()=>crypto.randomUUID()
const label=(s,n=240)=>typeof s==='string'&&s.trim().length>0&&s.length<=n
const sql=(db,query,...args)=>db.prepare(query).bind(...args)
const bump=(db,owner)=>sql(db,'INSERT INTO collection (owner,revision) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET revision=excluded.revision',owner,makeRevision())
const genre=s=>typeof s==='string'?s.trim().replace(/[\x00-\x1f]/g,'').slice(0,60):''
const validInfo=t=>[t?.title,t?.artist,t?.album].every(s=>label(s))
const toTrack=t=>({id:t.id,title:t.title,artist:t.artist,album:t.album,genre:t.genre||'',duration:t.duration,
  size:t.size,added:t.added,revision:t.revision,art:Boolean(t.art),shareId:t.shareId||null,...(t.hasLink?{hasLink:true}:{})})
const getInfo=(db,owner,id)=>sql(db,`SELECT ${fields} FROM music WHERE owner=? AND id=?`,owner,id).first()

export function parseRange(raw,size){
  if(!raw)return null
  const match=/^bytes=(\d*)-(\d*)$/i.exec(raw.trim())
  if(!match||!match[1]&&!match[2])return false
  const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]))
  const end=match[1]&&match[2]?Math.min(Number(match[2]),size-1):size-1
  if(!Number.isSafeInteger(start)||start>=size||start>end)return false
  return {offset:start,length:end-start+1}
}
async function audio(req,env,owner,id){
  const record=await sql(env.DB,'SELECT object_key,size FROM music WHERE owner=? AND id=?',owner,id).first()
  return serveAudio(req,env,id,record)
}
async function serveAudio(req,env,id,record){
  if(!record)return missing()
  const {size,object_key:key}=record
  const etag='"'+id+'"'
  const ifRange=req.headers.get('If-Range')
  const range=parseRange(!ifRange||ifRange===etag?req.headers.get('Range'):null,size)
  const headers={...noCache,'Content-Type':'audio/mpeg','Accept-Ranges':'bytes',ETag:etag}
  if(range===false)return new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes *'+'/'+size}})
  if(range)headers['Content-Range']=`bytes ${range.offset}-${range.offset+range.length-1}/${size}`
  headers['Content-Length']=String(range?.length??size)
  let stream=null
  if(req.method!=='HEAD'){
    const obj=await env.BUCKET.get(key,range?{range}:undefined)
    if(!obj)return missing()
    stream=obj.body
  }
  return new Response(stream,{headers,status:range?206:200})
}
async function cover(req,env,owner,id){
  const t=await sql(env.DB,'SELECT artwork,revision FROM music WHERE owner=? AND id=?',owner,id).first()
  return serveCover(req,t)
}
function serveCover(req,t){
  if(!t?.artwork)return missing()
  const bytes=Uint8Array.from(atob(t.artwork),c=>c.charCodeAt(0))
  return new Response(req.method==='HEAD'?null:bytes,{headers:{...noCache,
    'Content-Type':'image/jpeg','Content-Length':String(bytes.length),ETag:'"'+t.revision+'"'}})
}
function isAudio(bytes){
  if(bytes[0]===73&&bytes[1]===68&&bytes[2]===51&&bytes[3]>=2&&bytes[3]<=4)return true
  for(let i=0;i+3<bytes.length;i++){
    if(bytes[i]===255&&(bytes[i+1]&0xe6)===0xe2&&(bytes[i+2]&0xf0)!==0xf0&&(bytes[i+2]&0x0c)!==0x0c)return true
  }
  return false
}
async function upload(req,env,owner,id){
  const {DB:db,BUCKET:bucket}=env
  const size=Number(id.slice(1,id.indexOf('-')))
  const length=req.headers.get('content-length')
  if(length!==null&&Number(length)!==size)return invalid()
  if(size>MAX_AUDIO)return problem(413,'El límite por canción es de 80 MB.')
  if(!req.body||!Number.isSafeInteger(size)||size<128||!id.startsWith('m'+size+'-')||req.headers.get('content-type')!=='audio/mpeg')return invalid()
  let meta
  try{
    const raw=atob(req.headers.get('X-Onda-Song')||'')
    meta=JSON.parse(new TextDecoder().decode(Uint8Array.from(raw,c=>c.charCodeAt(0))))
  }catch{return invalid()}
  if(!validInfo(meta)||!Number.isFinite(meta.duration)||meta.duration<=0||meta.duration>86400)return invalid()
  const existing=await getInfo(db,owner,id)
  if(existing){
    // Finishing before the upload ends can reset the connection on a retry.
    // Consume the already bounded duplicate without writing a second object.
    let received=0
    try{
      await req.body.pipeTo(new WritableStream({write(chunk){
        received+=chunk.byteLength
        if(received>size)throw new TypeError('Tamaño incorrecto')
      }}))
    }catch{return invalid()}
    if(received!==size)return invalid()
    return json({track:toTrack(existing),duplicate:true})
  }
  const rev=makeRevision(),key='audio/'+rev+'.mp3'
  let keep=false
  // Intermediate proxies may strip Content-Length. Use a bounded stream accepted by R2.
  const pipe=new FixedLengthStream(size)
  let saved
  try{
    const result=await Promise.all([
      bucket.put(key,pipe.readable,{httpMetadata:{contentType:'audio/mpeg'}}),
      req.body.pipeTo(pipe.writable)
    ])
    saved=result[0]
  }catch(err){
    if(err instanceof TypeError)return invalid()
    throw err
  }
  if(!saved)return problem(502,'No se guardó la canción.')
  try{
    if(saved.size!==size)return invalid()
    const first=await bucket.get(key,{range:{offset:0,length:Math.min(2048,size)}})
    if(!first||!isAudio(new Uint8Array(await first.arrayBuffer())))return invalid()
    const added=Number.isSafeInteger(meta.added)&&meta.added>0&&meta.added<Date.now()+86400000?meta.added:Date.now()
    const [insert]=await db.batch([
      sql(db,`INSERT OR IGNORE INTO music(owner,id,object_key,title,artist,album,genre,duration,size,added,revision) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
         owner,id,key,meta.title,meta.artist,meta.album,genre(meta.genre),meta.duration,size,added,rev),bump(db,owner)])
    keep=insert.meta.changes===1
    const track=await getInfo(db,owner,id)
    return track?json({track:toTrack(track),duplicate:!keep},keep?201:200):conflict()
  }finally{
    if(!keep)await bucket.delete(key)
  }
}
async function readBody(req){
  if(!req.headers.get('content-type')?.startsWith('application/json'))return null
  const size=Number(req.headers.get('content-length'))
  if(!req.body||size>1000000)return null
  const reader=req.body.getReader(),decoder=new TextDecoder()
  let value='',total=0
  try{
    while(true){
      const part=await reader.read()
      if(part.done)break
      total+=part.value.length
      if(total>1000000){await reader.cancel();return null}
      value+=decoder.decode(part.value,{stream:true})
    }
    return JSON.parse(value+decoder.decode())
  }catch{return null}
}
async function edit(req,env,owner,id){
  const b=await readBody(req)
  if(!validInfo(b)||!label(b.revision,60))return invalid()
  let photo=null
  if(b.cover){
    if(typeof b.cover!=='string'||b.cover.length>600000||!/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]*={0,2}$/.test(b.cover))return invalid()
    photo=b.cover.slice(23)
    try{atob(photo)}catch{return invalid()}
  }
  const db=env.DB,rev=makeRevision()
  const [ret]=await db.batch([sql(db,`UPDATE music SET title=?, artist=?, album=?, genre=COALESCE(?,genre), revision=?, share_id=NULL, shared_at=NULL, listen_code=NULL,
     artwork=CASE WHEN ?=1 THEN ? ELSE artwork END WHERE owner=? AND id=? AND revision=?`,
    b.title,b.artist,b.album,Object.hasOwn(b,'genre')?genre(b.genre):null,rev,Object.hasOwn(b,'cover')?1:0,photo,owner,id,b.revision),bump(db,owner)])
  if(!ret.meta.changes)return conflict()
  const track=await getInfo(db,owner,id)
  return track?json({track:toTrack(track)}):missing()
}
function filtered(state,ids){
  return {
    favs:state.favs.filter(id=>ids.has(id)),
    youtube:state.youtube||[],
    lists:state.lists.map(l=>({...l,ids:l.ids.filter(id=>ids.has(id)||l.syncSamples&&sampleID(id))}))
  }
}
async function catalog(env,owner,revision){
  const db=env.DB
  if(revision){
    const latest=await sql(db,'SELECT revision FROM collection WHERE owner=?',owner).first()
    if((latest?.revision||'new')===revision)return new Response(null,{status:204,headers:noCache})
  }
  const [collection,rows,links]=await db.batch([
    sql(db,'SELECT revision,data FROM collection WHERE owner=?',owner),
    sql(db,`SELECT ${fields} FROM music WHERE owner=? ORDER BY added DESC,id`,owner),
    sql(db,'SELECT list_id FROM playlist_links WHERE owner=?',owner)])
  const state=collection.results[0]
  const items=rows.results.map(toTrack)
  const groups=filtered(state?JSON.parse(state.data):empty,new Set(items.map(t=>t.id)))
  const active=new Set(links.results.map(x=>x.list_id))
  for(const list of groups.lists)if(active.has(list.id))list.hasLink=true
  return json({tracks:items,revision:state?.revision||'new',...groups})
}
async function remove(req,env,owner,id){
  const db=env.DB
  const [a,b]=await db.batch([
    sql(db,'SELECT object_key,revision FROM music WHERE owner=? AND id=?',owner,id),
    sql(db,'SELECT data,revision FROM collection WHERE owner=?',owner)])
  const track=a.results[0],state=b.results[0]
  if(!track)return json({removed:true})
  if(!state||track.revision!==req.headers.get('X-Onda-Revision'))return conflict()
  const collection=JSON.parse(state.data)
  collection.favs=collection.favs.filter(t=>t!==id)
  for(const l of collection.lists)l.ids=l.ids.filter(t=>t!==id)
  const next=makeRevision()
  const [res,removed]=await db.batch([
    sql(db,`UPDATE collection SET revision=?,data=? WHERE owner=? AND revision=?
      AND EXISTS(SELECT 1 FROM music WHERE owner=? AND id=? AND revision=?)`,
      next,JSON.stringify(collection),owner,state.revision,owner,id,track.revision),
    sql(db,`DELETE FROM music WHERE owner=? AND id=? AND revision=?
      AND EXISTS(SELECT 1 FROM collection WHERE owner=? AND revision=?)`,owner,id,track.revision,owner,next)])
  if(!res.meta.changes||!removed.meta.changes)return conflict()
  await env.BUCKET.delete(track.object_key)
  return json({removed:true})
}

// Apply song-level changes so unrelated playlists can be edited on two devices.
export function applyChanges(state,ops,ids){
  const data=filtered(state,ids)
  for(const op of ops){
    if(!op||typeof op!=='object')return null
    if(op.type==='favorite'){
      if(!ids.has(op.id)||typeof op.on!=='boolean')continue
      data.favs=data.favs.filter(x=>x!==op.id)
      if(op.on)data.favs.unshift(op.id)
      continue
    }
    if(!listRE.test(op.id)||typeof op.id!=='string')return null
    if(op.type==='delete'){
      data.lists=data.lists.filter(l=>l.id!==op.id)
      continue
    }
    if(op.type!=='list'||!Array.isArray(op.add)||!Array.isArray(op.drop)||!label(op.name,64))return null
    let list=data.lists.find(l=>l.id===op.id)
    const syncSamples=op.syncSamples===true||list?.syncSamples
    const adding=op.add.filter(x=>ids.has(x)||syncSamples&&sampleID(x))
    if(!list){
      if(!adding.length)continue
      list={id:op.id,name:op.name,ids:[]}
      data.lists.unshift(list)
    }
    if(syncSamples)list.syncSamples=true
    if(op.rename)list.name=op.name
    const dropping=new Set(op.drop)
    list.ids=[...new Set([...list.ids.filter(x=>!dropping.has(x)),...adding])]
    if(Array.isArray(op.order)&&op.order.length===list.ids.length){
      const entries=new Set(op.order)
      if(entries.size===list.ids.length&&list.ids.every(x=>entries.has(x)))list.ids=op.order
    }
  }
  return data
}
async function groups(req,env,owner){
  const b=await readBody(req)
  if(!Array.isArray(b?.ops)||b.ops.length>2000)return invalid()
  const db=env.DB
  for(let n=0;n<3;n++){
    const [a,rows]=await db.batch([sql(db,'SELECT revision,data FROM collection WHERE owner=?',owner),sql(db,'SELECT id FROM music WHERE owner=?',owner)])
    const record=a.results[0]
    const data=applyChanges(record?JSON.parse(record.data):empty,b.ops,new Set(rows.results.map(r=>r.id)))
    if(!data)return invalid()
    const blob=JSON.stringify(data)
    if(new TextEncoder().encode(blob).length>950000)return problem(413,'La colección de playlists es demasiado grande.')
    const next=makeRevision()
    const writes=[record?
      sql(db,'UPDATE collection SET revision=?,data=? WHERE owner=? AND revision=?',next,blob,owner,record.revision):
      sql(db,'INSERT OR IGNORE INTO collection(owner,revision,data) VALUES(?,?,?)',owner,next,blob)]
    const deleted=b.ops.filter(op=>op.type==='delete').map(op=>op.id)
    // A deleted playlist's link must never revive, even if an offline client
    // later recreates a list with the same ID. Use the same transaction.
    if(deleted.length)writes.push(sql(db,`DELETE FROM playlist_links WHERE owner=?
      AND list_id IN (SELECT value FROM json_each(?))
      AND EXISTS(SELECT 1 FROM collection WHERE owner=? AND revision=?)`,owner,JSON.stringify(deleted),owner,next))
    const [res]=await db.batch(writes)
    if(res.meta.changes===1)return json({ok:true})
  }
  return conflict()
}
// Preserve legacy playlist keys. A video uses v: followed by its YouTube ID.
// Both types store just a reference and alias, separate from MP3s.
export function changeYouTube(previous, action){
  const {type,id,name}=action||{}
  if(typeof id!=='string'||!/^(?:[A-Za-z0-9_-]{8,128}|LM|LL|WL|v:[A-Za-z0-9_-]{11})$/.test(id))return null
  if(!['add','rename','remove'].includes(type))return null
  if(type!=='remove'&&(!label(name,80)||/[\u0000-\u001f\u007f]/.test(name)))return null
  const item=previous.find(x=>x.id===id)
  if(type==='remove')return {youtube:previous.filter(x=>x.id!==id)}
  if(type==='rename'){
    if(!item)return {missing:true}
    return {youtube:previous.map(x=>x.id===id?{id,name:name.trim()}:x)}
  }
  if(item)return {youtube:previous,duplicate:true}
  return {youtube:[{id,name:name.trim()},...previous]}
}

async function updateYouTube(req,env,owner){
  const action=await readBody(req)
  const db=env.DB
  for(let n=0;n<4;n++){
    const rec=await sql(db,'SELECT revision,data FROM collection WHERE owner=?',owner).first()
    const state=rec?JSON.parse(rec.data):{favs:[],lists:[]}
    const result=changeYouTube(state.youtube||[],action)
    if(!result)return problem(400,'Revisá el enlace o el nombre de YouTube.')
    if(result.missing)return problem(404,'Ese enlace ya no está en tu cuenta.')
    if(result.duplicate)return json(result)
    state.youtube=result.youtube
    const data=JSON.stringify(state)
    if(new TextEncoder().encode(data).length>950000)return problem(413,'La biblioteca está llena.')
    // Compare revisions so a simultaneous MP3 edit can never be overwritten.
    const statement=rec
      ?sql(db,'UPDATE collection SET revision=?,data=? WHERE owner=? AND revision=?',makeRevision(),data,owner,rec.revision)
      :sql(db,'INSERT OR IGNORE INTO collection (owner,revision,data) VALUES (?,?,?)',owner,makeRevision(),data)
    if((await statement.run()).meta.changes===1)return json(result)
  }
  return conflict()
}
// A listening link is independent of both the private file ID and the community feed.
// Only its owner can create or revoke it. Each media request checks the live grant.
const linkPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export async function listenInfo(db,code){
  if(!linkPattern.test(code))return null
  return sql(db,'SELECT title,artist,duration,artwork IS NOT NULL AS art FROM music WHERE listen_code=?',code).first()
}
async function listenMedia(req,env,code,part){
  const unavailable=()=>problem(404,'El enlace está desactivado o la canción ya no está disponible.')
  if(!linkPattern.test(code))return unavailable()
  const fields=part==='audio'?'object_key,size':'artwork'
  const row=await sql(env.DB,`SELECT ${fields} FROM music WHERE listen_code=?`,code).first()
  if(!row||part==='cover'&&!row.artwork)return unavailable()
  return part==='audio'?serveAudio(req,env,code,row):serveCover(req,{artwork:row.artwork,revision:code})
}
async function manageLink(req,db,owner,id){
  if(req.method==='GET'){
    const row=await sql(db,'SELECT listen_code AS code,revision FROM music WHERE owner=? AND id=?',owner,id).first()
    return row?json(row):missing()
  }
  if(req.method!=='POST'&&req.method!=='DELETE')return problem(405,'Método no admitido.')
  const data=await readBody(req)
  if(!data||!label(data.revision,60))return invalid()
  let statement
  if(req.method==='POST'){
    if(data.confirm!=='link-anyone-authorized-v1')return invalid()
    statement=sql(db,`UPDATE music SET listen_code=COALESCE(listen_code,?)
      WHERE owner=? AND id=? AND revision=? RETURNING listen_code AS code,revision`,
      crypto.randomUUID(),owner,id,data.revision)
  }else{
    if(typeof data.code!=='string'||!linkPattern.test(data.code))return invalid()
    statement=sql(db,`UPDATE music SET listen_code=NULL
      WHERE owner=? AND id=? AND revision=? AND listen_code=? RETURNING listen_code AS code,revision`,
      owner,id,data.revision,data.code)
  }
  const [result]=await db.batch([statement,bump(db,owner)])
  return result.results[0]?json(result.results[0]):conflict()
}
export async function musicAPI(request,env){
  let owner=request.headers.get('oai-authenticated-user-id')
  const url=new URL(request.url)
  const {pathname:path}=url,method=request.method
  const hasKey=request.headers.has('X-Music-Upload')
  if(hasKey&&(method!=='POST'||!['/api/import','/api/import/check','/api/import/finish'].includes(path)))
    return problem(403,'Este permiso solo permite importar MP3 privados.')
  const listen=['GET','HEAD'].includes(method)&&/^\/api\/listen\/([0-9a-f-]{36})\/(audio|cover)$/.exec(path)
  const listMedia=['GET','HEAD'].includes(method)&&/^\/api\/listas\/([0-9a-f-]{36})\/(0|[1-9]\d{0,5})\/([a-f0-9]{24})\/(audio|cover)$/.exec(path)
  if(!hasKey&&!owner&&!listen&&!listMedia&&path!=='/api/jam')return problem(401,'Iniciá sesión en Música para sincronizar.')
  if(!['GET','HEAD'].includes(method)){
    const source=request.headers.get('Origin')
    if(request.headers.get('X-Onda')!=='1'||request.headers.get('Sec-Fetch-Site')==='cross-site'||source&&source!==url.origin)
      return problem(403,'Origen de solicitud no admitido.')
  }
  if(!env.DB||!env.BUCKET)return problem(503,'La sincronización no está disponible.')
  try{
    if(listMedia)return await playlistMedia(request,env,listMedia,{serveAudio,serveCover,problem})
    if(listen)return await listenMedia(request,env,listen[1],listen[2])
    if(path==='/api/import'||path.startsWith('/api/import/')){
      const grant=hasKey?await grantFromRequest(request,env.DB):null
      if(hasKey){
        if(!grant||owner&&owner!==grant.owner)return problem(401,'La PC aún no tiene permiso o el permiso venció.')
        owner=grant.owner
      }
      if(path==='/api/import'&&method==='POST')return await importBatch(request,env,owner,grant,{json,problem,bump,isAudio})
      return await manageImport(request,env.DB,owner,grant,path,{readBody,json,problem,invalid})
    }
    if(path==='/api/community'||path.startsWith('/api/community/'))return await community(request,env,owner,url,
      {json,problem,invalid,readBody,bump,trackRE,serveAudio,serveCover})
    if(path==='/api/jam')return await jamAPI(request,env.DB,owner,{json,problem,invalid,readBody,trackRE})
    if(path==='/api/devices')return await devices(request,env.DB,owner,{invalid,problem,readBody,json,trackRE})
    if(path==='/api/library'&&method==='GET')return await catalog(env,owner,url.searchParams.get('since'))
    if(path==='/api/youtube'&&method==='PATCH')return await updateYouTube(request,env,owner)
    if(path==='/api/collection'&&method==='PATCH')return await groups(request,env,owner)
    const list=/^\/api\/playlists\/(p\d{10,18})\/link$/.exec(path)
    if(list)return await managePlaylist(request,env.DB,owner,list[1],{readBody,invalid,json,problem,bump,conflict})
    const match=/^\/api\/tracks\/([^/]+)(?:\/(audio|cover|link))?$/.exec(path)
    if(!match||!trackRE.test(match[1]))return missing()
    const [,id,part]=match
    if(part==='link')return await manageLink(request,env.DB,owner,id)
    if(part&&['GET','HEAD'].includes(method))return await (part==='audio'?audio:cover)(request,env,owner,id)
    if(!part){
      if(method==='PUT')return await upload(request,env,owner,id)
      if(method==='PATCH')return await edit(request,env,owner,id)
      if(method==='DELETE')return await remove(request,env,owner,id)
    }
    return problem(405,'Método no admitido.')
  }catch(e){
    console.error('Fallo en biblioteca de Música',method,e.name)
    return problem(503,'No se pudo acceder a tu biblioteca. Volvé a intentar.')
  }
}
