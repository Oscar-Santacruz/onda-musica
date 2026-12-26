// The grant identifies a playlist in one account. Its current contents come
// from collection.data on every read, including range requests and covers.
const sql=(db,query,...args)=>db.prepare(query).bind(...args)
const validCode=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
const oneList=`SELECT g.owner,g.listed,l.value AS list
  FROM playlist_links g JOIN collection c ON c.owner=g.owner
  CROSS JOIN json_each(c.data,'$.lists') l
  WHERE g.code=? AND json_extract(l.value,'$.id')=g.list_id`

// A link in the directory can only play tracks currently in the public catalogue.
// Legacy direct grants owned by other accounts keep their original scope.
const joinSong=id=>`((m.owner=t.owner AND m.id=${id} AND (t.listed=0 OR m.catalog_code<>''))
  OR (m.catalog_code<>'' AND substr(${id},1,2)='a-' AND m.catalog_code=substr(${id},3)))`
const slot=`WITH src AS MATERIALIZED (${oneList}), target AS MATERIALIZED (
  SELECT owner,listed,json_extract(list,?) AS song FROM src)`

// Only the opted-in publisher requested indexing of existing lists. The marker
// and links commit together. A later revocation never triggers another import.
export async function indexOwnerLists(env){
  const owner=env.MUSIC_PUBLIC_OWNER,db=env.DB
  if(!owner)return
  if(!await sql(db,'SELECT 1 FROM collection WHERE owner=? AND playlists_indexed=0',owner).first())return
  await db.batch([
    sql(db,`UPDATE playlist_links SET listed=1 WHERE owner=? AND EXISTS
      (SELECT 1 FROM collection WHERE owner=? AND playlists_indexed=0)`,owner,owner),
    sql(db,`INSERT OR IGNORE INTO playlist_links(owner,list_id,code,listed)
      SELECT c.owner,json_extract(l.value,'$.id'),lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||
        substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),1
      FROM collection c CROSS JOIN json_each(c.data,'$.lists') l
      WHERE c.owner=? AND c.playlists_indexed=0 AND json_extract(l.value,'$.id') IS NOT NULL`,owner),
    sql(db,'UPDATE collection SET playlists_indexed=1,revision=? WHERE owner=? AND playlists_indexed=0',crypto.randomUUID(),owner)
  ])
}
export async function publicPlaylists(env,offset,complete=false,home=false,viewer=null){
  if(!offset)await indexOwnerLists(env)
  // Keep lightweight previews for older clients. The home player needs the
  // entire ordered set of public keys to play a list without a second tap.
  const {results}=await sql(env.DB,`WITH target AS MATERIALIZED (
    SELECT g.owner,g.listed,g.code,l.value AS list FROM playlist_links g
    JOIN collection c ON c.owner=g.owner CROSS JOIN json_each(c.data,'$.lists') l
    WHERE g.listed=1 AND json_extract(l.value,'$.id')=g.list_id
    ORDER BY g.code LIMIT 25 OFFSET ?)
    SELECT t.code,json_extract(t.list,'$.name') AS name,coalesce(m.catalog_code,CASE WHEN s.value GLOB 'o[0-8]' THEN s.value END) AS song
      ${home?',m.title,m.artist,m.duration,m.artwork IS NOT NULL AS art':''}
      ${home&&viewer?',CASE WHEN m.owner=? THEN m.id END AS libraryId':''}
    FROM target t LEFT JOIN json_each(t.list,'$.ids') s
    LEFT JOIN music m ON ${joinSong('s.value')}
    ORDER BY t.code,s.key`,offset,...(home&&viewer?[viewer]:[])).all()
  const page=new Map(),tracks=new Map()
  for(const r of results){
    if(!page.has(r.code))page.set(r.code,{code:r.code,name:r.name,ids:[],count:0})
    if(page.size>24)break
    const item=page.get(r.code)
    if(!r.song)continue
    item.count++
    if(complete||home||item.ids.length<200)item.ids.push(r.song)
    // Only the authenticated /api/library request can resolve its own ID.
    // The public path never even selects private identifiers.
    if(home&&validCode(r.song)&&!tracks.has(r.song)){
      tracks.set(r.song,{code:r.song,title:r.title,artist:r.artist,duration:r.duration,art:!!r.art,
        ...(r.libraryId?{libraryId:r.libraryId}:{})})
    }
  }
  return {items:[...page.values()].slice(0,24).filter(l=>l.count),next:page.size>24?offset+24:null,
    ...(home?{tracks:[...tracks.values()]}:{})}
}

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
      m.title,m.artist,m.duration,m.revision,m.artwork IS NOT NULL AS art,
      CASE WHEN m.catalog_code<>'' THEN m.genre END AS genre
    FROM target t LEFT JOIN json_each(t.list,'$.ids') s
    LEFT JOIN music m ON ${joinSong('s.value')} ORDER BY s.key`,code).all()
  if(!results.length)return null
  const tracks=[]
  for(let i=0;i<results.length;i+=64){
    const rows=await Promise.all(results.slice(i,i+64).map(async r=>{
      if(!r.revision)return /^o[0-8]$/.test(r.song)?{sample:r.song}:null
      const tag=await mediaTag(code,r.revision)
      const path='/api/listas/'+code+'/'+r.position+'/'+tag
      return {title:r.title,artist:r.artist,duration:r.duration,...(r.genre?{genre:r.genre}:{}),
        source:path+'/audio',cover:r.art?path+'/cover':''}
    }))
    tracks.push(...rows.filter(Boolean))
  }
  return {name:results[0].name,tracks}
}
export async function playlistStat(db,code,position,tag){
  if(!validCode(code)||!/^([0-9]|[1-9]\d{1,5})$/.test(position))return null
  const row=await sql(db,`${slot}
    SELECT m.revision,m.catalog_code AS code,m.duration FROM target t CROSS JOIN music m
    ON ${joinSong('t.song')}`,code,'$.ids['+position+']').first()
  return row&&tag===await mediaTag(code,row.revision)?row:null
}
export async function playlistMedia(req,env,match,{serveCover,serveAudio,problem}){
  const [,code,position,tag,part]=match
  const missing=()=>problem(404,'Esta canción ya no está disponible en el enlace.')
  if(!validCode(code))return missing()
  const fields=part==='audio'?'m.object_key,m.size':'m.artwork'
  const row=await sql(env.DB,`${slot}
    SELECT m.revision,${fields} FROM target t CROSS JOIN music m
    ON ${joinSong('t.song')}`,code,'$.ids['+position+']').first()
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
      sql(db,`INSERT OR IGNORE INTO playlist_links(owner,list_id,code,listed)
        SELECT owner,?,?,? FROM collection WHERE owner=? AND revision=?`,id,crypto.randomUUID(),Number(body.listed===true),owner,state.revision),
      sql(db,'UPDATE collection SET revision=? WHERE owner=? AND revision=?',crypto.randomUUID(),owner,state.revision),
      lookup()])
    if(changed.meta.changes&&read.results[0])return json(read.results[0])
  }
  return conflict()
}
