const shareRE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const q=(db,s,...args)=>db.prepare(s).bind(...args)
const visible=`shared_at IS NOT NULL AND share_id IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM music_reports r WHERE r.share_id=music.share_id AND r.reporter=?)`
const rights='own-or-authorized-v1'
export async function community(req,env,viewer,url,h){
  const {DB:db}=env
  const {json,problem,invalid,readBody,bump,trackRE,serveAudio,serveCover}=h
  const path=url.pathname, params=url.searchParams
  if(path==='/api/community/requests')return songRequests(req,db,viewer,params,h)
  const unavailable=()=>problem(404,'Este aporte ya no está disponible.')
  if(path==='/api/community'&&req.method==='GET'){
    const mine=params.get('mine')==='1', text=(params.get('q')||'').trim()
    const args=[viewer,viewer]
    let where=visible
    if(mine){where+=' AND owner=?';args.push(viewer)}
    if(text.length>120)return invalid()
    if(text){
      where+=` AND instr(lower(title||' '||artist||' '||album),lower(?))>0`
      args.push(text)
    }
    if(params.has('cursor')){
      const [time,token]=params.get('cursor').split('.')
      if(!Number.isSafeInteger(+time)||!shareRE.test(token))return invalid()
      where+=' AND (shared_at, share_id)<(?,?)'
      args.push(+time,token)
    }
    const data=await q(db,`SELECT share_id AS id,title,artist,album,duration,shared_at AS added,
      artwork IS NOT NULL AS art,owner=? AS mine FROM music WHERE ${where}
      ORDER BY shared_at DESC,share_id DESC LIMIT 41`,...args).all()
    const tracks=data.results.slice(0,40),last=tracks.at(-1)
    return json({tracks,next:data.results.length>40?last.added+'.'+last.id:null})
  }
  if(path==='/api/community'&&req.method==='POST'){
    const b=await readBody(req)
    if(b?.rights!==rights)return problem(400,'Confirmá que podés compartir esta música.')
    const items=b.tracks
    if(!Array.isArray(items)||!items.length||items.length>30||
       !items.every(t=>typeof t?.id==='string'&&trackRE.test(t.id)&&typeof t.revision==='string'&&t.revision.length<=64)||
       new Set(items.map(t=>t.id)).size!==items.length)return invalid()
    const date=Date.now()
    const changes=await db.batch([...items.map(t=>q(db,`UPDATE music SET share_id=?,shared_at=?
      WHERE owner=? AND id=? AND revision=? AND share_id IS NULL`,crypto.randomUUID(),date,viewer,t.id,t.revision)),
      bump(db,viewer)])
    const added=items.filter((_,i)=>changes[i].meta.changes).length
    return json({added,skipped:items.length-added})
  }
  const match=/^\/api\/community\/([^/]+)(?:\/(audio|cover|report))?$/.exec(path)
  if(!match||!shareRE.test(match[1]))return unavailable()
  const [,id,part]=match
  if(!part&&req.method==='GET'){
    const row=await q(db,`SELECT share_id AS id,title,artist,album,duration,shared_at AS added,
      artwork IS NOT NULL AS art,owner=? AS mine FROM music WHERE share_id=? AND ${visible}`,viewer,id,viewer).first()
    return row?json({track:row}):unavailable()
  }
  if(!part&&req.method==='DELETE'){
    const [result]=await db.batch([q(db,`UPDATE music SET share_id=NULL,shared_at=NULL
      WHERE owner=? AND share_id=?`,viewer,id),bump(db,viewer)])
    return result.meta.changes?json({removed:true}):unavailable()
  }
  if(part==='report'&&req.method==='POST'){
    const b=await readBody(req)
    if(!['rights','content','spam'].includes(b?.reason))return invalid()
    const r=await q(db,`INSERT OR IGNORE INTO music_reports(share_id,reporter,reason,reported)
      SELECT share_id,?,?,? FROM music WHERE share_id=? AND owner<>?`,viewer,b.reason,Date.now(),id,viewer).run()
    return r.meta.changes?json({hidden:true}):unavailable()
  }
  if(['audio','cover'].includes(part)&&['HEAD','GET'].includes(req.method)){
    const fields=part==='audio'?'object_key,size':'artwork,revision'
    const row=await q(db,`SELECT ${fields} FROM music WHERE share_id=? AND ${visible}`,id,viewer).first()
    if(!row)return unavailable()
    return part==='audio'?serveAudio(req,env,id,row):serveCover(req,row)
  }
  return problem(405,'Método no admitido.')
}

// Each row represents one account's vote, never a file or an upload grant.
function validField(x,max){
  return typeof x==='string'&&x.length<=max&&!/[\x00-\x1f\x7f<>\u202a-\u202e]|https?:|www\.|@|\d{7,}/i.test(x)
}
const normalize=x=>x.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
async function songRequests(req,db,viewer,params,{json,problem,invalid,readBody}){
  if(req.method==='GET'){
    const offset=Number(params.get('offset')||0)
    if(!Number.isSafeInteger(offset)||offset<0||offset>10000)return invalid()
    const term=(params.get('q')||'').trim()
    if(term.length>120)return invalid()
    const mine=params.get('mine')==='1'
    // Match only songs already visible to this viewer. Removing an upload
    // or hiding a contribution reopens the request automatically.
    const {results}=await q(db,`WITH ranked AS (
        SELECT song_key,title,artist,COUNT(*) AS votes,MAX(voter=?) AS mine,MIN(created) AS created
        FROM song_requests GROUP BY song_key
        HAVING (?=0 OR MAX(voter=?)=1) AND instr(song_key,?)>0
        ORDER BY votes DESC,created DESC,song_key LIMIT 41 OFFSET ?)
      SELECT title,artist,votes,mine,
       (SELECT share_id FROM music WHERE ${visible} AND lower(trim(music.title))=lower(ranked.title)
         AND (ranked.artist='' OR lower(trim(music.artist))=lower(ranked.artist))
         ORDER BY shared_at DESC LIMIT 1) AS available
      FROM ranked ORDER BY votes DESC,created DESC,song_key`,viewer,mine?1:0,viewer,normalize(term),offset,viewer).all()
    return json({items:results.slice(0,40),more:results.length>40})
  }
  if(req.method!=='POST')return problem(405,'Método no admitido.')
  const b=await readBody(req)
  if(!validField(b?.title,120)||!validField(b?.artist??'',90))return problem(400,'Usá solo título y artista, sin enlaces ni datos de contacto.')
  const title=b.title.trim().replace(/\s+/g,' '),artist=(b.artist||'').trim().replace(/\s+/g,' ')
  if(!normalize(title)||artist&&!normalize(artist))return invalid()
  const key=normalize(title)+'|'+normalize(artist)
  if(b.action==='remove'){
    await q(db,'DELETE FROM song_requests WHERE song_key=? AND voter=?',key,viewer).run()
    return json({ok:true})
  }
  if(b.action!=='request')return invalid()
  const result=await q(db,`INSERT OR IGNORE INTO song_requests(song_key,voter,title,artist,created)
    SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM song_requests WHERE voter=?)<100
    AND (SELECT COUNT(*) FROM song_requests WHERE voter=? AND created>?)<25`,
    key,viewer,title,artist,Date.now(),viewer,viewer,Date.now()-3600000).run()
  if(!result.meta.changes){
    if(await q(db,'SELECT 1 FROM song_requests WHERE song_key=? AND voter=?',key,viewer).first())return json({already:true})
    return problem(429,'Llegaste al límite de pedidos. Intentá más tarde o retirá un pedido anterior.')
  }
  return json({ok:true})
}
