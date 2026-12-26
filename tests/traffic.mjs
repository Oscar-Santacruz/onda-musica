// Optional local workload replay. This never talks to the deployed site.
// node tests/traffic.mjs after building the app. No remote network targets.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {Miniflare} from 'miniflare'
import {setTimeout as wait} from 'node:timers/promises'
const root='dist/server'
const modules=fs.readdirSync(root,{recursive:true}).filter(f=>f.endsWith('.js')&&!f.includes('.vite'))
  .sort((a,b)=>a==='index.js'?-1:b==='index.js'?1:a.localeCompare(b)).map(f=>({type:'ESModule',path:root+'/'+f}))
const worker=new Miniflare({modules,modulesRoot:root,compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],cf:false,
  d1Databases:['DB'],r2Buckets:['BUCKET'],bindings:{MUSIC_GUEST_SECRET:crypto.randomUUID(),MUSIC_PUBLIC_OWNER:'admin'}})
const origin='https://local.test'
const duration=60,period=252
const totalSongs=2660
const tracks=Array.from({length:totalSongs},()=>crypto.randomUUID())
const state={playing:true,position:65,duration:period,volume:.6,track:'a-'+tracks[0],title:'Music',artist:'Artist',next:[]}
const pairs=Array.from({length:100},(_,i)=>({owner:'r'+i,id:crypto.randomUUID(),secret:crypto.randomUUID()}))
const headers=owner=>({Origin:origin,'X-Onda':'1','Content-Type':'application/json','oai-authenticated-user-id':owner})
async function bench(n,remote){
  const schedule=[]
  const job=(time,who,type,path,status,body=undefined,range=false)=>schedule.push({time,who,type,path,status,body,range})
  for(let i=0;i<n;i++){
    const who='u'+i
    // Stagger the position within the current track and library sync cycle.
    for(let s=((i*71)%n)/n*45;s<duration;s+=45)job(s,who,'library','/api/library?since=new',204)
    const offset=((i*137)%n)/n*period
    for(let start=-offset,ix=0;start<duration;start+=period,ix++){
      const code=tracks[(i+ix)%totalSongs],path='/api/listen/'+code
      if(start>=0){
        job(start,who,'audio',path+'/audio',206,undefined,true)
        job(start,who,'cover',path+'/cover',200)
      }
      const event={play:crypto.randomUUID(),path:path+'/audio',seconds:30,device:'phone',context:'catalog',via:'stream',
        delay:80,closed:false,error:false,seeks:0,stalls:0,pauses:0}
      if(start+30>=0&&start+30<duration)job(start+30,who,'checkpoint','/api/plays',204,event)
      if(start+period>=0&&start+period<duration)job(start+period,who,'close','/api/plays',204,{...event,closed:true,seconds:period})
    }
  }
  if(remote){
    const db=await worker.getD1Database('DB')
    const create=db.prepare('INSERT OR REPLACE INTO player_devices(owner,id,secret,label,updated,state) VALUES(?,?,?,?,?,?)')
    await db.batch(pairs.map(p=>create.bind(p.owner,p.id,p.secret,'Output',Date.now(),JSON.stringify(state))))
    for(const [i,p] of pairs.entries())for(const [type,step,body] of [
      ['watch',15,{action:'watch',id:p.id}],['pulse',.85,{action:'pulse',id:p.id,secret:p.secret,state}],['view',1.55,undefined]
    ])for(let t=(i/100)*step;t<duration;t+=step)job(t,p.owner,type,'/api/devices',200,body)
  }
  schedule.sort((a,b)=>a.time-b.time)
  const latency=[],errors={},counts={}
  const start=performance.now()
  const execute=async j=>{
    counts[j.type]=(counts[j.type]||0)+1
    let error
    try{
      const r=await worker.dispatchFetch(origin+j.path,{method:j.body?'POST':'GET',body:j.body?JSON.stringify(j.body):undefined,
        headers:{...headers(j.who),...(j.range?{Range:'bytes=0-1023'}:{})}})
      const data=await r.arrayBuffer()
      if(r.status!==j.status||j.range&&data.byteLength!==1024)error=j.type+' '+r.status
    }catch{error=j.type+' exception'}
    if(error)errors[error]=(errors[error]||0)+1
    latency.push(performance.now()-start-j.time*1000)
  }
  const tasks=[]
  for(const j of schedule){
    const gap=j.time*1000+start-performance.now()
    if(gap>1)await wait(gap)
    tasks.push(execute(j))
  }
  await Promise.all(tasks)
  latency.sort((a,b)=>a-b)
  console.log(JSON.stringify({n,pairs:remote?100:0,duration,actual:(performance.now()-start)/1000,requests:schedule.length,
    rps:schedule.length/duration,errors,counts,p50:latency[Math.floor(.5*latency.length)],p95:latency[Math.floor(.95*latency.length)],p99:latency[Math.floor(.99*latency.length)]}))
}
try{
  const db=await worker.getD1Database('DB'),bucket=await worker.getR2Bucket('BUCKET')
  for(const f of fs.readdirSync('dist/.openai/drizzle').filter(f=>f.endsWith('.sql')).sort())
    for(const stmt of fs.readFileSync('dist/.openai/drizzle/'+f,'utf8').split('--> statement-breakpoint'))await db.prepare(stmt).run()
  const bytes=fs.readFileSync('public/audio/0.mp3')
  await bucket.put('sample',bytes)
  const cover=Buffer.alloc(2048).toString('base64')
  const song=db.prepare(`INSERT INTO music(owner,id,object_key,title,artist,album,duration,size,added,revision,catalog_code,artwork)
     VALUES('admin',?,'sample','Test','Group','Album',?,?,?,?,?,?)`)
  for(let i=0;i<tracks.length;i+=70)await db.batch(tracks.slice(i,i+70).map((c,j)=>song.bind('m8-'+(i+j).toString(16),period,bytes.length,i+j,c,c,cover)))
  const check=await worker.dispatchFetch(origin+'/api/listen/'+tracks[0]+'/audio',{headers:{...headers('test'),Range:'bytes=0-1023'}})
  assert.equal(check.status,206);assert.equal((await check.arrayBuffer()).byteLength,1024)
  console.log('Ready',tracks.length)
  await bench(1000,false)
  await bench(5000,false)
  await bench(1000,true)
}finally{await worker.dispose()}
