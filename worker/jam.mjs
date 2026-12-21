// The invite is a random, expiring capability, not a user's login.
// No audio URLs, fingerprints, owner IDs or member tokens in the guest view.
const id=()=>crypto.randomUUID()
const valid=x=>typeof x==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x)
const text=(x,n)=>typeof x==='string'?x.replace(/[\x00-\x1f\x7f<>\u202a-\u202e]/g,'').replace(/\s+/g,' ').trim().slice(0,n):''
const q=(db,s,...a)=>db.prepare(s).bind(...a)
const time=8*3600000
const names=x=>text(x,26).replace(/https?:|www\.|@|\d{7,}/gi,'').trim()
function snapshot(row,s,member,host,full){
  const voters=new Map(s.people.map(m=>[m.key,m.alias]))
  const who=host?'host':member.key
  const queue=s.queue.map(item=>({song:item.song,votes:item.votes.length,voted:item.votes.includes(who),
    by:item.by==='host'?'Anfitrión':voters.get(item.by)||'Invitado',approved:item.ok,first:s.first===item.song,
    ...(host?{author:item.by}:{})})).sort((a,b)=>Number(b.approved)-Number(a.approved)||Number(b.first)-Number(a.first)||(s.order==='votes'?b.votes-a.votes:0))
  const body={code:row.code,version:row.version,expires:row.expires,name:s.name,host,queue,
    settings:{order:s.order,moderate:s.moderate,locked:s.locked,accept:s.accept,limit:s.limit},
    guests:s.people.filter(m=>!m.blocked).length,now:s.now,played:s.played.slice(-100)}
  if(full){
    const tracks=JSON.parse(row.catalog)
    body.tracks=host?tracks:tracks.map(({title,artist,category})=>({title,artist,category}))
  }
  if(host)body.people=s.people.filter(m=>!m.blocked).map(({key,alias})=>({key,alias}))
  else body.alias=member.alias
  return body
}
export async function jamAPI(req,db,owner,{json,problem,invalid,readBody,trackRE}){
  if(req.method!=='POST')return problem(405,'Método no admitido.')
  const b=await readBody(req),now=Date.now()
  if(!b||typeof b.action!=='string')return invalid()
  const expired=()=>problem(404,'Esta fiesta finalizó o se renovó la invitación.')
  const denied=()=>problem(403,'Solo el anfitrión puede hacerlo.')
  const conflict=()=>problem(409,'La sala cambió. Actualizá y probá de nuevo.')
  const {action}=b
  if(action==='create'){
    if(!owner)return denied()
    if(b.consent!=='titles-only-v1'||!Array.isArray(b.tracks)||!b.tracks.length||b.tracks.length>500||!text(b.name,50))return invalid()
    const ids=new Set(),tracks=[]
    for(const t of b.tracks){
      if(typeof t?.id!=='string'||!(trackRE.test(t.id)||/^o[0-8]$/.test(t.id))||ids.has(t.id)||!text(t.title,110))return invalid()
      ids.add(t.id)
      tracks.push({id:t.id,title:text(t.title,110),artist:text(t.artist,85),category:text(t.category,44)})
    }
    const state={name:text(b.name,50),order:'votes',moderate:b.moderate===true,locked:false,accept:true,limit:3,
      people:[],queue:[],first:null,now:null,played:[],count:tracks.length}
    const code=id()
    const [,added]=await db.batch([q(db,'DELETE FROM live_jams WHERE expires<=?',now),
      q(db,'INSERT OR IGNORE INTO live_jams(owner,code,expires,version,catalog,session) VALUES(?,?,?,1,?,?)',owner,code,now+time,JSON.stringify(tracks),JSON.stringify(state))])
    if(!added.meta.changes)return problem(409,'Ya tenés una fiesta activa. Abrila antes de crear otra.')
    return json(snapshot({code,expires:now+time,version:1,catalog:JSON.stringify(tracks)},state,null,true,true))
  }
  if(action==='mine'&&!owner)return denied()
  if(action!=='mine'&&!valid(b.code))return invalid()
  if(action==='close'){
    if(!owner)return denied()
    const result=await q(db,'DELETE FROM live_jams WHERE code=? AND owner=?',b.code,owner).run()
    return result.meta.changes?json({closed:true}):denied()
  }
  for(let attempt=0;attempt<7;attempt++){
    const full=['join','mine'].includes(action)||b.full===true
    const row=await q(db,`SELECT owner,code,expires,version,session ${full?',catalog':''} FROM live_jams
      WHERE ${action==='mine'?'owner':'code'}=? AND expires>?`,action==='mine'?owner:b.code,now).first()
    if(!row)return action==='mine'?json({empty:true}):expired()
    const host=!!owner&&owner===row.owner&&b.guest!==true
    const s=JSON.parse(row.session),song=b.song
    let member=owner?s.people.find(m=>m.account===owner):valid(b.token)?s.people.find(m=>!m.account&&m.token===b.token):null
    if(!host&&member?.blocked)return problem(403,'Tu acceso a esta sala terminó.')
    if(!host&&!member&&action!=='join')return denied()
    const view=()=>snapshot(row,s,member,host,full)
    if(action==='mine'||action==='sync')return !full&&b.version===row.version?json({same:true}):json(view())
    const who=host?'host':member?.key
    const item=s.queue.find(r=>r.song===song)
    if(['add','vote','approve','drop','first','take'].includes(action)&&(!Number.isInteger(song)||song<0||song>=s.count))return invalid()
    if(action==='join'){
      if(host||member)return json(view())
      if(s.locked)return problem(403,'La entrada de invitados está cerrada.')
      if(s.people.length>=80)return problem(429,'La sala llegó al límite de participantes.')
      if(!valid(b.token))return invalid()
      const alias=names(b.alias)
      if(!alias)return invalid()
      member={alias,key:id(),...(owner?{account:owner}:{token:b.token}),blocked:false,added:[]}
      s.people.push(member)
    }else if(action==='add'||action==='vote'){
      if(!host&&!s.accept)return problem(409,'Los pedidos y votos están en pausa.')
      if(item){
        if(action==='vote'&&typeof b.on!=='boolean')return invalid()
        const on=action==='add'||b.on
        if(item.votes.includes(who)===on)return json(view())
        item.votes=on?[...item.votes,who]:item.votes.filter(x=>x!==who)
      }else{
        if(action==='vote')return conflict()
        if(s.now===song)return problem(409,'Ese tema ya está sonando.')
        if(s.queue.length>=100)return problem(409,'La cola está completa.')
        if(!host){
          if(s.queue.filter(r=>r.by===who).length>=s.limit)return problem(409,'Alcanzaste el límite de pedidos activos. Podés votar otros temas.')
          member.added=member.added.filter(t=>now-t<60000)
          if(member.added.length>=10)return problem(429,'Esperá un momento para volver a pedir.')
          member.added.push(now)
        }
        s.queue.push({song,by:who,ok:host||!s.moderate,votes:[who]})
      }
    }else if(!host)return denied()
    else if(action==='settings'){
      if(!['votes','fifo'].includes(b.order)||![1,2,3,5,10].includes(b.limit)||[b.moderate,b.accept,b.locked].some(x=>typeof x!=='boolean'))return invalid()
      for(const k of ['order','limit','moderate','accept','locked'])s[k]=b[k]
    }else if(action==='rotate'){
      s.people=[];s.first=null
      s.queue=s.queue.filter(t=>t.ok).map(t=>({...t,by:'host',votes:[]}))
    }else if(action==='block'){
      const m=s.people.find(person=>person.key===b.member)
      if(!m)return invalid()
      m.blocked=true
      s.queue=s.queue.filter(r=>r.by!==m.key)
      for(const r of s.queue)r.votes=r.votes.filter(v=>v!==m.key)
      if(!s.queue.some(r=>r.song===s.first))s.first=null
    }else if(action==='idle'){
      if(s.now!==b.song)return conflict()
      s.now=null
    }else if(action==='fill'){
      if(!Array.isArray(b.songs)||b.songs.length>50||!b.songs.every(k=>Number.isInteger(k)&&k>=0&&k<s.count))return invalid()
      for(const k of b.songs){
        if(s.queue.length>=100)break
        if(s.now!==k&&!s.queue.some(v=>v.song===k))s.queue.push({song:k,by:who,ok:true,votes:[]})
      }
    }else if(!item)return conflict()
    else if(action==='approve')item.ok=true
    else if(action==='first'){item.ok=true;s.first=song}
    else if(action==='drop'||action==='take'){
      if(action==='take'){
        if(!item.ok)return conflict()
        s.now=song;s.played=[...s.played,song].slice(-100)
      }
      s.queue=s.queue.filter(r=>r!==item)
      if(s.first===song)s.first=null
    }else return invalid()
    const nextCode=action==='rotate'?id():row.code
    const r=await q(db,'UPDATE live_jams SET session=?,code=?,version=version+1 WHERE code=? AND version=? AND expires>?',
      JSON.stringify(s),nextCode,row.code,row.version,now).run()
    if(r.meta.changes){row.version++;row.code=nextCode;return json(view())}
  }
  return conflict()
}
