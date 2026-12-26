// Account-scoped playback. Only the receiver can publish its own heartbeat.
// A route request reserves a silent output briefly while its first MP3 loads.
const onlineMs=65000
const pendingMs=22000
const openingMs=8000
const validId=x=>typeof x==='string'&&/^[0-9a-f-]{36}$/.test(x)
const short=(s,n)=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,n):''
const number=(n,max)=>Number.isFinite(n)&&n>=0&&n<=max
const query=(db,s,...args)=>db.prepare(s).bind(...args)
const code=()=>crypto.randomUUID()
const publicId=/^a-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const trackId=id=>typeof id==='string'&&(/^(o[0-8]|m\d{1,10}-[a-f0-9]{1,64})$/.test(id)||publicId.test(id))
function state(s){
  if(!s||!number(s.position,86400)||!number(s.duration,86400)||!number(s.volume,1))return null
  const next=Array.isArray(s.next)?s.next.slice(0,18).map(id=>trackId(id)?id:''):[]
  const browser=['Chrome','Edge','Firefox','Safari','Opera'].includes(s.browser)?s.browser:undefined
  return JSON.stringify({browser,playing:s.playing===true,title:short(s.title,240),artist:short(s.artist,240),
    position:s.position,duration:s.duration,volume:s.volume,muted:s.muted===true,
    track:trackId(s.track)?s.track:'',repeat:[0,1,2].includes(s.repeat)?s.repeat:0,
    shuffle:s.shuffle===true,next,remaining:number(s.remaining,100000)?s.remaining:next.length,finished:validId(s.finished)?s.finished:''})
}
async function command(db,owner,b){
  const {op,value,track}=b
  if(['play','pause','previous','next','shuffle','mute','clear'].includes(op))return {op}
  if(op==='volume'&&number(value,1)||op==='seek'&&number(value,86400)||
    op==='repeat'&&[0,1,2].includes(value)||['jump','remove'].includes(op)&&Number.isInteger(value)&&value>=1&&value<=18)return {op,value}
  if(!['start','enqueue','soon'].includes(op)||!trackId(track)||!number(value,86400))return null
  const list=op==='start'&&b.queue!==undefined?b.queue:[track]
  if(!Array.isArray(list)||!list.length||list.length>500||!list.every(trackId)||!list.includes(track))return null
  const owned=[...new Set(list.filter(i=>i[0]==='m'))]
  if(owned.length){
    const row=await query(db,'SELECT COUNT(*) AS n FROM music WHERE owner=? AND id IN (SELECT value FROM json_each(?))',owner,JSON.stringify(owned)).first()
    if(row.n!==owned.length)return null
  }
  const shared=[...new Set(list.filter(i=>i.startsWith('a-')).map(i=>i.slice(2)))]
  if(shared.length){
    const row=await query(db,`SELECT COUNT(*) AS n FROM music WHERE catalog_code<>'' AND catalog_code IN (SELECT value FROM json_each(?))`,JSON.stringify(shared)).first()
    if(row.n!==shared.length)return null
  }
  return {op,track,value,...(op==='start'&&b.queue?{queue:list,shuffle:b.shuffle===true,single:b.single===true}:{})}
}
const visible=(row,now)=>{
  const {startingUntil,...details}=JSON.parse(row.state)
  return {...row,ageMs:Math.max(0,now-row.updated),starting:startingUntil>now,state:details}
}
// A batch is one D1 transaction. Two idle browsers that press Play together
// cannot both win permission to open a local audio stream. Neither a normal
// list request nor a remote command claims the output.
async function route(db,owner,b,now,{invalid,problem,json}){
  const since=now-onlineMs,reuse=b.id!==undefined
  const label=short(b.label,40)
  if(!label||reuse&&(!validId(b.id)||!validId(b.secret)))return invalid()
  const id=reuse?b.id:code(),secret=reuse?b.secret:code()
  const active=`owner=? AND id<>? AND updated>=? AND
    (json_extract(state,'$.playing')=1 OR json_extract(state,'$.startingUntil')>?
     OR (pending IS NOT NULL AND sent>=? AND json_extract(pending,'$.op') IN ('play','start','jump','next','previous')))`
  const parameters=[owner,id,since,now,now-pendingMs]
  const begin=JSON.stringify({playing:false,startingUntil:now+openingMs,position:0,duration:0,volume:1,track:'',next:[]})
  const reserve=reuse?
    query(db,`UPDATE player_devices SET updated=?,state=json_set(state,'$.startingUntil',?)
      WHERE owner=? AND id=? AND secret=? AND updated>=? AND NOT EXISTS
      (SELECT 1 FROM player_devices WHERE ${active})`,now,now+openingMs,owner,id,secret,since,...parameters):
    query(db,`INSERT INTO player_devices(owner,id,secret,label,updated,state)
      SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM player_devices WHERE ${active})
      AND (SELECT COUNT(*) FROM player_devices WHERE owner=?)<10`,owner,id,secret,label,now,begin,...parameters,owner)
  const [,claimed,other]=await db.batch([
    query(db,'DELETE FROM player_devices WHERE owner=? AND updated<?',owner,since),
    reserve,
    query(db,`SELECT id,label,state,updated,ack,result FROM player_devices WHERE ${active}
      ORDER BY json_extract(state,'$.playing') DESC,updated DESC,id LIMIT 1`,...parameters)
  ])
  if(claimed.meta.changes)return json({receiver:{id,secret,label}})
  const row=other.results[0]
  if(row){
    const target=visible(row,now)
    return json(target.state.playing?{target}:{starting:true})
  }
  return reuse?problem(404,'La sesión de salida venció.'):problem(429,'Desconectá un equipo antes de agregar otro.')
}
export async function devices(req,db,owner,{invalid,problem,readBody,json,trackRE}){
  const now=Date.now(),since=now-onlineMs
  const gone=()=>problem(404,'El dispositivo se desconectó. Volvé a habilitarlo en Música.')
  if(req.method==='GET'){
    const {results}=await query(db,`SELECT id,label,state,updated,ack,result,(pending IS NOT NULL AND sent>=?) AS pending FROM player_devices
      WHERE owner=? AND updated>=? ORDER BY label,id LIMIT 10`,now-pendingMs,owner,since).all()
    return json({devices:results.map(t=>visible(t,now))})
  }
  if(req.method!=='POST')return problem(405,'Método no admitido.')
  const b=await readBody(req)
  if(!b)return invalid()
  if(b.action==='route')return route(db,owner,b,now,{invalid,problem,json})
  if(b.action==='join'){
    const label=short(b.label,40),details=state(b.state)
    if(!label||!details)return invalid()
    const id=code(),secret=code()
    const [,added]=await db.batch([
      query(db,'DELETE FROM player_devices WHERE owner=? AND updated<?',owner,since),
      query(db,`INSERT INTO player_devices(owner,id,secret,label,updated,state)
          SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM player_devices WHERE owner=?)<10`,
        owner,id,secret,label,now,details,owner)])
    if(!added.meta.changes)return problem(429,'Desconectá un dispositivo antes de agregar otro.')
    return json({id,secret,label})
  }
  if(!validId(b.id))return invalid()
  if(b.action==='leave'){
    await query(db,'DELETE FROM player_devices WHERE owner=? AND id=?',owner,b.id).run()
    return json({ok:true})
  }
  if(b.action==='watch'){
    const r=await query(db,'UPDATE player_devices SET watched=? WHERE id=? AND owner=? AND updated>=?',now,b.id,owner,since).run()
    return r.meta.changes?json({ok:true}):gone()
  }
  if(b.action==='send'){
    const next=await command(db,owner,b)
    if(!next||!validId(b.requestId))return invalid()
    // One outstanding command per target. Repeating a request is idempotent.
    const r=await query(db,`UPDATE player_devices SET pending=?,sent=?,command_id=?
        WHERE owner=? AND id=? AND updated>=? AND (pending IS NULL OR sent<?)
          AND (command_id IS NULL OR command_id<>?)`,
      JSON.stringify(next),now,b.requestId,owner,b.id,since,now-pendingMs,b.requestId).run()
    if(!r.meta.changes){
      const row=await query(db,'SELECT command_id FROM player_devices WHERE owner=? AND id=? AND updated>=?',owner,b.id,since).first()
      if(!row)return gone()
      if(row.command_id!==b.requestId)return problem(409,'El dispositivo todavía está procesando otra orden.')
    }
    return json({id:b.requestId})
  }
  if(b.action!=='pulse'||!validId(b.secret))return invalid()
  const details=state(b.state)
  if(!details)return invalid()
  const hasAck=validId(b.ack)
  const result=['ok','blocked','missing','volume'].includes(b.result)?b.result:'blocked'
  const row=await query(db,`UPDATE player_devices SET updated=?,state=CASE
      WHEN ?=0 AND json_extract(state,'$.startingUntil')>? THEN json_set(?,'$.startingUntil',json_extract(state,'$.startingUntil'))
      ELSE ? END,
    ack=CASE WHEN command_id=? THEN command_id ELSE ack END,
    result=CASE WHEN command_id=? THEN ? ELSE result END,
    pending=CASE WHEN command_id=? OR sent<? THEN NULL ELSE pending END
    WHERE owner=? AND id=? AND secret=? AND updated>=?
    RETURNING command_id,pending,sent,watched`,now,b.state.playing===true?1:0,now,details,details,hasAck?b.ack:null,hasAck?b.ack:null,
    result,hasAck?b.ack:null,now-pendingMs,owner,b.id,b.secret,since).first()
  if(!row)return gone()
  return json({command:row.pending?{...JSON.parse(row.pending),id:row.command_id}:null,
    active:row.watched>now-28000||row.sent>now-24000})
}
