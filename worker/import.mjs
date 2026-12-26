import {contributeBatch} from './community.mjs'

// Wire format: big endian uint32 JSON byte length, UTF-8 manifest, then
// the exact bytes of each MP3 in order. Only the manifest is buffered.
const MiB=1024*1024, MAX=80*MiB, GROUP=48*MiB, MAX_HEADER=2*MiB
const ID=/^m[1-9]\d{2,8}-[0-9a-f]{64}$/
const HEX=/^[a-f0-9]{64}$/
const query=(db,s,...a)=>db.prepare(s).bind(...a)
const expiresIn=4*60*60*1000
const waitReply=()=>Response.json({error:'Ya hay un lote en curso. Esperá y reintentá.'},{status:429,
  headers:{'Cache-Control':'no-store','Retry-After':'4'}})
const bad=()=>Response.json({error:'El lote de MP3 no es válido.'},{status:400,headers:{'Cache-Control':'no-store'}})

export async function grantFromRequest(req,db){
  const key=req.headers.get('X-Music-Upload')
  if(!HEX.test(key))return null
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))
  const digest=Array.from(new Uint8Array(buf),v=>v.toString(16).padStart(2,'0')).join('')
  return query(db,'SELECT owner,digest,expires FROM music_import WHERE digest=? AND expires>?',digest,Date.now()).first()
}

export async function manageImport(req,db,owner,grant,path,helpers){
  const {readBody,json,invalid,problem}=helpers
  if(path==='/api/import/authorize'&&!grant){
    if(req.method==='DELETE'){
      await query(db,'UPDATE music_import SET digest=NULL,expires=0,community_digest=NULL,community_expires=NULL WHERE owner=?',owner).run()
      return json({revoked:true})
    }
    if(req.method!=='POST')return invalid()
    const data=await readBody(req)
    if(!HEX.test(data?.digest)||data?.allowPublicUpload!==true||typeof data.digest!=='string')return invalid()
    const expires=Date.now()+expiresIn
    const r=await query(db,`INSERT INTO music_import(owner,digest,expires) VALUES(?,?,?)
      ON CONFLICT(owner) DO UPDATE SET digest=excluded.digest,expires=excluded.expires,
        community_digest=NULL,community_expires=NULL
      WHERE music_import.lease IS NULL OR music_import.lease_until<=?`,owner,data.digest,expires,Date.now()).run()
    if(!r.meta.changes)return waitReply()
    return json({expires})
  }
  if(path==='/api/import/finish'&&grant&&req.method==='POST'){
    await query(db,'UPDATE music_import SET digest=NULL,expires=0,community_digest=NULL,community_expires=NULL WHERE owner=? AND digest=? AND expires=?',owner,grant.digest,grant.expires).run()
    return json({revoked:true})
  }
  if(path==='/api/import/check'&&req.method==='POST'){
    const data=await readBody(req)
    if(!Array.isArray(data?.ids)||data.ids.length>80||!data.ids.every(id=>typeof id==='string'&&ID.test(id)))return invalid()
    return json({existing:await present(db,owner,data.ids)})
  }
  return problem(405,'Método no admitido.')
}

async function present(db,owner,ids){
  if(!ids.length)return []
  const r=await query(db,'SELECT id FROM music WHERE owner=? AND id IN ('+ids.map(()=>'?').join(',')+')',owner,...ids).all()
  return r.results.map(row=>row.id)
}

class Invalid extends Error{}
function requireThat(b){if(!b)throw new Invalid()}
function readerOf(body){
  const reader=body.getReader()
  let pending=null
  async function take(n,consumer){
    while(n){
      if(!pending?.length){
        const {value,done}=await reader.read()
        requireThat(!done)
        pending=value
      }
      const k=Math.min(n,pending.length)
      if(consumer)await consumer(pending.subarray(0,k))
      pending=pending.subarray(k)
      n-=k
    }
  }
  async function bytes(n){
    const out=new Uint8Array(n)
    let cursor=0
    await take(n,chunk=>{out.set(chunk,cursor);cursor+=chunk.length})
    return out
  }
  return {take,bytes,async end(){requireThat(!pending?.length&&(await reader.read()).done)}}
}
async function readHeader(input,headers){
  const n=new DataView((await input.bytes(4)).buffer).getUint32(0)
  requireThat(n>0&&n<=MAX_HEADER)
  let items
  try{items=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await input.bytes(n))).tracks}catch{throw new Invalid()}
  requireThat(Array.isArray(items)&&items.length>=1&&items.length<=12)
  let size=0
  const ids=new Set()
  for(const t of items){
    requireThat(typeof t?.id==='string'&&ID.test(t.id)&&!ids.has(t.id))
    ids.add(t.id)
    requireThat(Number.isInteger(t.size)&&t.size>=128&&t.size<=MAX&&t.id.startsWith('m'+t.size+'-'))
    requireThat(Number.isFinite(t.duration)&&t.duration>0&&t.duration<=86400)
    requireThat([t.title,t.album,t.artist].every(s=>typeof s==='string'&&s.trim()&&s.length<=240&&!s.includes('\x00')))
    if(t.cover){
      requireThat(typeof t.cover==='string'&&t.cover.length<=160000&&/^\/9j\/[a-zA-Z0-9+/]*={0,2}$/.test(t.cover))
      try{atob(t.cover)}catch{throw new Invalid()}
    }
    size+=t.size
  }
  requireThat(size<=(items.length===1?MAX:GROUP))
  const len=headers.get('Content-Length')
  requireThat(!len||Number(len)===4+n+size)
  return items
}

// Pass bounded chunks to R2. No second read from R2 to check the MP3 header.
async function writeObject(bucket,key,t,first,input){
  const pipe=new FixedLengthStream(t.size)
  const writer=pipe.writable.getWriter()
  const put=bucket.put(key,pipe.readable,{httpMetadata:{contentType:'audio/mpeg'}})
  const pipeBody=(async()=>{
    try{
      await writer.write(first)
      await input.take(t.size-first.length,part=>writer.write(part))
      await writer.close()
    }catch(error){await writer.abort(error).catch(()=>{});throw error}
  })()
  const [r,body]=await Promise.allSettled([put,pipeBody])
  if(body.status==='rejected'&&body.reason instanceof Invalid)throw body.reason
  if(r.status==='rejected'||body.status==='rejected'||r.value?.size!==t.size)throw Error('R2')
}

export function audioTags(t){
  return [Number.isInteger(t.year)&&t.year>=1000&&t.year<=new Date().getFullYear()+1?t.year:null,
    Number.isInteger(t.bpm)&&t.bpm>=20&&t.bpm<=400?t.bpm:null]
}
export async function importBatch(req,env,owner,grant,{json,problem,bump,isAudio}){
  const {DB:db,BUCKET:bucket}=env
  if(!req.body||req.headers.get('Content-Type')!=='application/vnd.musica.batch')return bad()
  if(Number(req.headers.get('Content-Length'))>MAX+MAX_HEADER+4)return problem(413,'El lote supera el máximo permitido.')
  const input=readerOf(req.body)
  let items
  try{items=await readHeader(input,req.headers)}catch(e){if(e instanceof Invalid)return bad();throw e}
  const lease=crypto.randomUUID(), now=Date.now(),until=now+10*60*1000
  const lock=grant
    ?query(db,`UPDATE music_import SET lease=?,lease_until=? WHERE owner=? AND digest=? AND expires=? AND expires>? AND lease_until<=?`,lease,until,owner,grant.digest,grant.expires,now,now)
    :query(db,`INSERT INTO music_import(owner,lease,lease_until) VALUES(?,?,?)
        ON CONFLICT(owner) DO UPDATE SET lease=excluded.lease,lease_until=excluded.lease_until
        WHERE music_import.lease_until<=?`,owner,lease,until,now)
  if(!(await lock.run()).meta.changes){
    // Valid, length-bounded request already in flight. Consume its chunks
    // without persisting them, so the sender gets 429 instead of a reset.
    try{for(const t of items)await input.take(t.size);await input.end()}catch{return bad()}
    return waitReply()
  }
  const pending=new Map(), inserted=[], rejected=[]
  let uncertain=false
  try{
    const duplicates=await present(db,owner,items.map(t=>t.id))
    const statements=[], rows=[]
    for(const t of items){
      if(duplicates.includes(t.id)){await input.take(t.size);continue}
      const first=await input.bytes(Math.min(t.size,2048))
      if(!isAudio(first)){
        rejected.push(t.id)
        await input.take(t.size-first.length)
        continue
      }
      const rev=crypto.randomUUID(),key='audio/'+rev+'.mp3'
      pending.set(key,t.id)
      await writeObject(bucket,key,t,first,input)
      rows.push({id:t.id,key})
      statements.push(query(db,`INSERT INTO music(owner,id,object_key,title,artist,album,genre,duration,size,added,revision,artwork,catalog_code,year,bpm)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner,id) DO NOTHING`,
        owner,t.id,key,t.title.trim(),t.artist.trim(),t.album.trim(),typeof t.genre==='string'?t.genre.trim().replace(/[\x00-\x1f]/g,'').slice(0,60):'',t.duration,t.size,now-rows.length,rev,t.cover||null,crypto.randomUUID(),...audioTags(t)))
    }
    await input.end()
    if(rows.length){
      // The whole index changes atomically. If a response is lost, a retry
      // can distinguish a committed upload from an abandoned one.
      uncertain=true
      if(grant)statements.push(contributeBatch(db,owner,grant,lease,rows))
      const result=await db.batch([...statements,bump(db,owner)])
      rows.forEach(({key,id},i)=>{
        if(result[i].meta.changes){inserted.push(id);pending.delete(key)}
        else duplicates.push(id)
      })
      uncertain=false
    }
    return json({inserted,duplicates,rejected})
  }catch(e){
    if(e instanceof Invalid)return bad()
    throw e
  }finally{
    try{
      if(uncertain&&pending.size){
        const cols=[...pending.keys()].map(()=>'?').join(',')
        const r=await query(db,'SELECT object_key FROM music WHERE owner=? AND id IN ('+cols+')',owner,...pending.values()).all()
        for(const t of r.results)pending.delete(t.object_key)
      }
      if(pending.size)await bucket.delete([...pending.keys()])
    }finally{
      await query(db,'UPDATE music_import SET lease=NULL,lease_until=? WHERE owner=? AND lease=?',Date.now()+500,owner,lease).run()
    }
  }
}
