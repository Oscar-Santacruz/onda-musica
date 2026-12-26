import {playlistStat} from './playlist-links.mjs'

const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const json=(body,status=200)=>Response.json(body,{status,headers})
const fail=(status,error)=>json({error},status)
const empty=()=>new Response(null,{status:204,headers})
const sql=(db,s,...args)=>db.prepare(s).bind(...args)
const zone='America/Asuncion'
const iso=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'})
const hr=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',hourCycle:'h23'})
const dayMs=86400000
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const contexts=['library','home','catalog','direct','playlist','shared','radio','dj','jam','search','favorites','community','taste','other']
const devices=['phone','computer','auto','watch','tablet']
const secretKey=new TextEncoder()

async function pseudonym(req,owner,secret){
  // A guest has already passed the signed 24h gate. Only hash that pass, never other cookies.
  const pass=(req.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('__Host-musica_prueba='))
  if(!secret||secret.length<32||(!owner&&!pass))return ''
  const k=await crypto.subtle.importKey('raw',secretKey.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  const digest=await crypto.subtle.sign('HMAC',k,secretKey.encode('stats/v1/'+(owner?'m/'+owner:'g/'+pass)))
  return Array.from(new Uint8Array(digest).slice(0,16),b=>b.toString(16).padStart(2,'0')).join('')
}
async function read(req){
  if(!req.body||Number(req.headers.get('Content-Length'))>1536||!req.headers.get('content-type')?.startsWith('application/json'))return
  const reader=req.body.getReader(),decoder=new TextDecoder()
  let size=0,body=''
  for(;;){
    const {value,done}=await reader.read()
    if(done)return JSON.parse(body+decoder.decode())
    if((size+=value.length)>1536){await reader.cancel();return}
    body+=decoder.decode(value,{stream:true})
  }
}
async function findSong(db,owner,path){
  // These are references, never fetch targets. Only currently published tracks are eligible.
  const cols='SELECT catalog_code AS code,duration FROM music WHERE '
  let m
  if((m=/^\/api\/listen\/([a-f0-9-]{36})\/audio$/.exec(path)))
    return sql(db,cols+"catalog_code<>'' AND (catalog_code=? OR listen_code=?)",m[1],m[1]).first()
  if((m=/^\/api\/listas\/([a-f0-9-]{36})\/(\d{1,6})\/([a-f0-9]{24})\/audio$/.exec(path)))
    return playlistStat(db,m[1],m[2],m[3])
  if(owner&&(m=/^\/api\/tracks\/(m\d{1,10}-[0-9a-f]{1,64})\/audio$/.exec(path)))
    return sql(db,cols+"owner=? AND id=? AND catalog_code<>''",owner,m[1]).first()
  if(owner&&(m=/^\/api\/community\/([a-f0-9-]{36})\/audio$/.exec(path)))
    return sql(db,cols+`share_id=? AND shared_at IS NOT NULL AND catalog_code<>''
      AND NOT EXISTS (SELECT 1 FROM music_reports r WHERE r.share_id=music.share_id AND r.reporter=?)`,m[1],owner).first()
  return null
}

// Account-wide anonymous totals survive the rolling detail window. Atomic D1
// batches select the same ordered slice for rollup and deletion, including retries.
export async function archiveOld(db,now){
  const until=iso.format(now-89*dayMs)
  const chunk='SELECT rowid FROM playback WHERE day<? ORDER BY day,rowid LIMIT 512'
  await db.batch([
    sql(db,`INSERT INTO playback_totals(code,plays,seconds)
      SELECT code,sum(qualified),sum(seconds) FROM playback WHERE rowid IN (${chunk}) GROUP BY code
      ON CONFLICT(code) DO UPDATE SET plays=plays+excluded.plays,seconds=seconds+excluded.seconds`,until),
    sql(db,`DELETE FROM playback WHERE rowid IN (${chunk})`,until)
  ])
}
const uint=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max
async function collect(req,db,owner,who,now){
  const b=await read(req).catch(()=>null)
  if(!b||typeof b.play!=='string'||!uuid.test(b.play)||typeof b.path!=='string'||b.path.length>150||
    !contexts.includes(b.context)||!devices.includes(b.device)||!['stream','local'].includes(b.via)||
    !uint(b.seconds,86400)||!uint(b.delay,60000)||!['pauses','stalls','seeks'].every(k=>uint(b[k],250))||
    !['closed','error'].every(k=>typeof b[k]==='boolean'))return fail(400,'Lectura inválida.')
  if(b.seconds<2&&!b.error)return empty()
  const song=await findSong(db,owner,b.path)
  if(!song?.code||!uuid.test(song.code)||!(song.duration>0))return empty()
  // A late checkpoint cannot re-open a completed play or count it twice.
  const seconds=Math.min(Math.ceil(song.duration),b.seconds)
  const complete=Number(seconds>=song.duration*.9),qualified=Number(seconds>=30||complete)
  const started=now-Math.min(seconds*1000,dayMs)
  const via=b.via==='local'&&b.path.startsWith('/api/tracks/')?'local':'stream'
  const ins=sql(db,`INSERT INTO playback(listener,play,code,started,day,hour,member,context,device,via,seconds,qualified,complete,closed,errors,stalls,seeks,pauses,delay,chosen)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?
    WHERE (SELECT count(*) FROM playback WHERE listener=? AND started>=?)<24
       OR EXISTS(SELECT 1 FROM playback WHERE listener=? AND play=?)
    ON CONFLICT(listener,play) DO UPDATE SET
      seconds=max(seconds,excluded.seconds),qualified=max(qualified,excluded.qualified),
      complete=max(complete,excluded.complete),closed=max(closed,excluded.closed),errors=max(errors,excluded.errors),
      stalls=max(stalls,excluded.stalls),seeks=max(seeks,excluded.seeks),pauses=max(pauses,excluded.pauses)
    WHERE code=excluded.code AND closed=0 AND (excluded.seconds>seconds OR excluded.closed=1 OR excluded.errors=1)`,
    who,b.play,song.code,now,iso.format(started),Number(hr.format(started)),Number(!!owner),b.context,b.device,via,
    seconds,qualified,complete,Number(b.closed),Number(b.error),b.stalls,b.seeks,b.pauses,b.delay,Number(b.chosen===true),who,now-60000,who,b.play)
  await ins.run()
  if(Math.random()<1/128)await archiveOld(db,now)
  return empty()
}

const metrics=`COUNT(*) starts,COALESCE(sum(qualified),0) plays,COALESCE(sum(seconds),0) seconds,
  COALESCE(sum(complete),0) complete,COALESCE(sum(CASE WHEN closed=1 AND qualified=0 AND errors=0 THEN 1 ELSE 0 END),0) short,
  COALESCE(sum(errors),0) errors`
function ranking(items,group){
  const out=new Map()
  for(const t of items){
    if(!t.plays)continue
    const name=t[group]?.trim()||'Sin datos'
    const k=group==='album'?name+' · '+(t.artist||'Sin artista'):name
    let entry=out.get(k)
    if(!entry){entry={label:k,plays:0,seconds:0};out.set(k,entry)}
    entry.plays+=t.plays
    entry.seconds+=t.seconds
  }
  return [...out.values()].sort((a,b)=>b.plays-a.plays||b.seconds-a.seconds).slice(0,12)
}
async function summarize(db,who,owner,admin,q,now){
  const days=Number(q.get('days')||30)
  const scope=q.get('scope')||'me',all=scope==='all',others=scope==='others'
  if(!['me','all','others'].includes(scope))return fail(400,'Vista inválida.')
  if((all||others)&&!admin)return fail(403,'Vista reservada al administrador.')
  if(![1,7,30,90].includes(days))return fail(400,'Período inválido.')
  const since=iso.format(now-(days-1)*dayMs),today=iso.format(now)
  const track=q.get('track')||''
  if(track&&!uuid.test(track))return fail(400,'Tema inválido.')
  const where='day BETWEEN ? AND ?'+(all?'':others?' AND listener<>?':' AND listener=?')+(track?' AND code=?':'')
  const args=[since,today,...(all?[]:[who]),...(track?[track]:[])]
  const read=(s)=>sql(db,s,...args)
  const dims=['day','hour','context','device','via','member']
  const batch=[
    read(`SELECT ${metrics},count(distinct CASE WHEN qualified=1 THEN listener END) listeners,
      count(distinct CASE WHEN qualified=1 THEN code END) songs,
      count(distinct CASE WHEN qualified=1 THEN day END) daysActive,
      coalesce(sum(chosen*qualified),0) choices,
      coalesce(sum(CASE WHEN context='taste' THEN chosen*qualified ELSE 0 END),0) picked,
      coalesce(sum(CASE WHEN context='taste' THEN chosen*complete ELSE 0 END),0) pickedComplete,
      coalesce(sum(stalls),0) stalls,coalesce(sum(seeks),0) seeks,coalesce(sum(pauses),0) pauses,
      coalesce(round(avg(CASE WHEN delay>0 THEN delay END)),0) delay FROM playback WHERE ${where}`),
    ...dims.map(k=>read(`SELECT ${k} label,${metrics}${k==='member'?',count(distinct CASE WHEN qualified=1 THEN listener END) listeners':''} FROM playback WHERE ${where} GROUP BY ${k} ORDER BY ${k}`)),
    read(`WITH p AS (SELECT code,${metrics},count(distinct CASE WHEN qualified=1 THEN listener END) listeners
        FROM playback WHERE ${where} GROUP BY code ORDER BY plays DESC,seconds DESC,code LIMIT 10001)
        SELECT p.starts,p.plays,p.seconds,p.complete,p.short,p.errors,p.listeners,
        m.catalog_code AS code,coalesce(m.title,'Fuera del catálogo') AS title,m.artist,m.genre,m.album,m.duration,m.size
        FROM p LEFT JOIN music m ON m.catalog_code=p.code AND m.catalog_code<>''
        ORDER BY p.plays DESC,p.seconds DESC,p.code`),
    sql(db,`SELECT count(*) songs,count(distinct nullif(artist,'')) artists,count(distinct nullif(genre,'')) genres,
        coalesce(sum(duration),0) seconds,coalesce(sum(size),0) bytes,coalesce(sum(artwork IS NOT NULL),0) covers,
        coalesce(sum(genre=''),0) untagged,count(year) dated,count(bpm) tempo FROM music WHERE catalog_code<>''${scope==='me'?' AND owner=?':''}`,...(scope==='me'?[owner]:[]))
  ]
  if(all)batch.push(sql(db,`SELECT
    (SELECT coalesce(sum(plays),0) FROM playback_totals ${track?'WHERE code=?':''})+
    (SELECT coalesce(sum(qualified),0) FROM playback ${track?'WHERE code=?':''}) AS plays`,...(track?[track,track]:[])))
  const [totals,...rest]=await db.batch(batch)
  const data={days,since,today,scope,admin,summary:totals.results[0]}
  for(const k of dims)data[k]=rest.shift().results
  const tracks=rest.shift().results
  data.catalog=rest.shift().results[0]
  if(all)data.historical=rest.shift().results[0].plays
  data.limited=tracks.length>10000
  if(data.limited)tracks.length=10000
  for(const key of ['artist','genre','album'])data[key]=ranking(tracks,key)
  data.tracks=tracks.slice(0,100)
  data.trackCount=tracks.length
  return json(data)
}
// Only this member can read or change this profile. No listener IDs, search
// terms or audio are returned. Reset advances the training window atomically.
export async function readTaste(db,owner,who,now,allow=true){
  const pref=await sql(db,'SELECT genres,learning,since,updated FROM music_tastes WHERE owner=?',owner).first()
  const genres=JSON.parse(pref?.genres||'[]'),learning=pref?.learning!==0
  const since=Math.max(now-90*dayMs,pref?.since||0)
  const result={genres,learning,updated:pref?.updated||0,history:[],since}
  if(!allow||!learning)return result
  const {results}=await sql(db,`WITH events AS (
      SELECT code,started,day,qualified,complete,seconds,chosen,
        CASE WHEN context IN ('radio','dj','taste') AND chosen=0 THEN .45 ELSE 1 END AS weight,
        CASE WHEN closed=1 AND qualified=0 AND seconds<15 AND errors=0 AND stalls=0
          AND seeks=0 AND pauses=0 THEN 1 ELSE 0 END AS brief
      FROM playback WHERE listener=? AND member=1 AND started>=? AND context<>'jam' AND errors=0)
    SELECT code,SUM(qualified) AS plays,SUM(complete) AS complete,SUM(brief) AS brief,
      SUM(seconds) AS seconds,COUNT(DISTINCT CASE WHEN qualified=1 THEN day END) AS days,
      SUM(chosen*qualified) AS chosen,
      SUM((qualified+complete*1.3+chosen*qualified*.8)*weight) AS total,
      SUM(CASE WHEN started>=? THEN (qualified+complete)*weight ELSE 0 END) AS recent,
      MAX(CASE WHEN qualified=1 THEN started END) AS last
    FROM events GROUP BY code HAVING SUM(qualified)+SUM(brief)>0
    ORDER BY max(started) DESC LIMIT 1000`,who,since,now-7*dayMs).all()
  result.history=results
  return result
}
async function preferences(req,db,owner,who,now,url){
  if(req.method==='POST'){
    const input=await read(req).catch(()=>null)
    if(!Array.isArray(input?.genres)||input.genres.length>12||
      input.genres.some(g=>typeof g!=='string'||!g.trim()||g.length>60||/[\x00-\x1f]/.test(g))||
      typeof input.learning!=='boolean'||typeof input.reset!=='boolean'||!Number.isSafeInteger(input.updated)||input.updated<0||input.updated>now+60000)
      return fail(400,'Preferencias inválidas.')
    const genres=JSON.stringify([...new Set(input.genres.map(s=>s.trim()))])
    const changed=await sql(db,`INSERT INTO music_tastes(owner,genres,learning,since,updated) VALUES (?,?,?,?,?)
      ON CONFLICT(owner) DO UPDATE SET genres=excluded.genres,learning=excluded.learning,
       since=max(music_tastes.since,excluded.since),updated=excluded.updated
       WHERE music_tastes.updated=?`,owner,genres,+input.learning,input.reset?now:0,Math.max(now,input.updated+1),input.updated).run()
    if(!changed.meta.changes)return fail(409,'Tus gustos cambiaron en otro equipo. Actualizá la vista.')
  }
  return json(await readTaste(db,owner,who,now,url.searchParams.get('history')!=='0'))
}
export async function playbackAPI(req,env,now=Date.now()){
  const url=new URL(req.url),owner=req.headers.get('oai-authenticated-user-id')
  const collectMode=url.pathname==='/api/plays',taste=url.pathname==='/api/taste'
  if(req.headers.has('X-Music-Upload')||req.headers.get('X-Onda')!=='1'||req.headers.get('Sec-Fetch-Site')==='cross-site')return fail(403,'Acceso denegado.')
  if(taste?!['GET','POST'].includes(req.method):req.method!==(collectMode?'POST':'GET'))return fail(405,'Método no permitido.')
  if(!owner&&req.headers.get('X-Music-Audience')==='member')return fail(409,'Cambió la sesión.')
  if(!owner&&!collectMode)return fail(401,'Iniciá sesión para ver tus estadísticas.')
  if(req.method==='POST'&&req.headers.get('Origin')!==url.origin)return fail(403,'Origen inválido.')
  try{
    const who=await pseudonym(req,owner,env.MUSIC_GUEST_SECRET)
    if(!who)return fail(403,'Sesión inválida.')
    if(taste)return await preferences(req,env.DB,owner,who,now,url)
    if(collectMode)return await collect(req,env.DB,owner,who,now)
    return await summarize(env.DB,who,owner,owner===env.MUSIC_PUBLIC_OWNER,url.searchParams,now)
  }catch{return fail(503,'Estadísticas temporalmente no disponibles.')}
}
