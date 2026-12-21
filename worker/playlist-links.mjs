// The grant identifies a playlist in one account. Its current contents come
// from collection.data on every read, including range requests and covers.
const sql=(db,query,...args)=>db.prepare(query).bind(...args)
const validCode=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
const oneList=`SELECT g.owner,l.value AS list
  FROM playlist_links g JOIN collection c ON c.owner=g.owner
  CROSS JOIN json_each(c.data,'$.lists') l
  WHERE g.code=? AND json_extract(l.value,'$.id')=g.list_id`

// A position is sufficient for the indexed lookup, but on a reshuffle a stale
// player must never play a different file under the previous title. Bind it to
// a revision without putting private file identifiers or revisions in URLs.
async function mediaTag(code,revision){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code+'/'+revision))
  return Array.from(new Uint8Array(digest,0,12),v=>v.toString(16).padStart(2,'0')).join('')
}
export async function playlistInfo(db,code){
  if(!validCode(code))return null
  const {results}=await sql(db,`WITH target AS MATERIALIZED (${oneList})
    SELECT json_extract(t.list,'$.name') AS name,s.key AS position,s.value AS song,
      m.title,m.artist,m.duration,m.revision,m.artwork IS NOT NULL AS art
    FROM target t LEFT JOIN json_each(t.list,'$.ids') s
    LEFT JOIN music m ON m.owner=t.owner AND m.id=s.value ORDER BY s.key`,code).all()
  if(!results.length)return null
  const tracks=[]
  for(let i=0;i<results.length;i+=64){
    const rows=await Promise.all(results.slice(i,i+64).map(async r=>{
      if(!r.revision)return /^o[0-8]$/.test(r.song)?{sample:r.song}:null
      const tag=await mediaTag(code,r.revision)
      const path='/api/listas/'+code+'/'+r.position+'/'+tag
      return {title:r.title,artist:r.artist,duration:r.duration,
        source:path+'/audio',cover:r.art?path+'/cover':''}
    }))
    tracks.push(...rows.filter(Boolean))
  }
  return {name:results[0].name,tracks}
}
export async function playlistMedia(req,env,match,{serveCover,serveAudio,problem}){
  const [,code,position,tag,part]=match
  const missing=()=>problem(404,'Esta canción ya no está disponible en el enlace.')
  if(!validCode(code))return missing()
  const fields=part==='audio'?'m.object_key,m.size':'m.artwork'
  const row=await sql(env.DB,`WITH target AS MATERIALIZED (${oneList})
    SELECT m.revision,${fields} FROM target t CROSS JOIN music m
    ON m.owner=t.owner AND m.id=json_extract(t.list,?)`,code,'$.ids['+position+']').first()
  if(!row||part==='cover'&&!row.artwork||tag!==await mediaTag(code,row.revision))return missing()
  return part==='audio'?serveAudio(req,env,tag,row):serveCover(req,{artwork:row.artwork,revision:tag})
}
export async function managePlaylist(req,db,owner,id,{readBody,invalid,json,problem,bump,conflict}){
  const lookup=()=>sql(db,'SELECT code FROM playlist_links WHERE owner=? AND list_id=?',owner,id)
  if(req.method==='GET')return json(await lookup().first()||{code:null})
  if(!['POST','DELETE'].includes(req.method))return problem(405,'Método no admitido.')
  const body=await readBody(req)
  if(req.method==='DELETE'){
    if(!validCode(body?.code))return invalid()
    const [res]=await db.batch([
      sql(db,'DELETE FROM playlist_links WHERE owner=? AND list_id=? AND code=?',owner,id,body.code),
      bump(db,owner)])
    return res.meta.changes?json({code:null}):conflict()
  }
  if(body?.confirm!=='playlist-anyone-live-v1'||!Array.isArray(body.ids)||!body.ids.length||typeof body.name!=='string')return invalid()
  // Resolve membership on the server. Never grant access to an arbitrary
  // client-supplied set of files, or to a list changed since confirmation.
  for(let attempt=0;attempt<3;attempt++){
    const state=await sql(db,'SELECT revision,data FROM collection WHERE owner=?',owner).first()
    const list=state&&JSON.parse(state.data).lists.find(item=>item.id===id)
    if(!list)return problem(404,'La playlist todavía no está en tu cuenta. Sincronizala y volvé a intentar.')
    if(list.name!==body.name||list.ids.length!==body.ids.length||list.ids.some((x,i)=>x!==body.ids[i]))return conflict()
    const [,changed,read]=await db.batch([
      sql(db,`INSERT OR IGNORE INTO playlist_links(owner,list_id,code)
        SELECT owner,?,? FROM collection WHERE owner=? AND revision=?`,id,crypto.randomUUID(),owner,state.revision),
      sql(db,'UPDATE collection SET revision=? WHERE owner=? AND revision=?',crypto.randomUUID(),owner,state.revision),
      lookup()])
    if(changed.meta.changes&&read.results[0])return json(read.results[0])
  }
  return conflict()
}
