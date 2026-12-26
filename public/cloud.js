import {scoped,profileHeader} from './account.js?v=11'
export const request=async(path,options={},limit=25000)=>{
  const abort=new AbortController()
  const timer=setTimeout(()=>abort.abort(),limit)
  try{
    const resp=await fetch(path,{...options,signal:abort.signal,credentials:'same-origin',cache:'no-store',
      headers:{'X-Onda':'1',...profileHeader(),...options.headers}})
    if(resp.headers.get('X-Music-Session')==='changed'){location.reload();throw Error('Cambió la sesión.')}
    if(resp.status===204)return null
    if(resp.redirected||resp.status===401||!resp.headers.get('Content-Type')?.includes('application/json')){
      if(resp.status===413)throw Error('El archivo supera el tamaño admitido.')
      throw Object.assign(Error('Volvé a abrir Música con tu cuenta para sincronizar.'),{status:401})
    }
    const data=await resp.json()
    if(!resp.ok)throw Object.assign(Error(data.error||'No se pudo sincronizar.'),{status:resp.status})
    return data
  }catch(e){
    if(e.name==='AbortError'||e instanceof TypeError)throw Error('No se pudo conectar con tu cuenta.')
    throw e
  }finally{clearTimeout(timer)}
}
const post=(path,body)=>request(path,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
const endpoint=id=>'/api/tracks/'+id
export const streamURL=id=>endpoint(id)+'/audio'
const unique=array=>[...new Set(array)]
const noGroups=()=>({favs:[],dislikes:[],lists:[]})
const publicSong=id=>/^a-[a-f0-9-]{36}$/.test(id)
const info=({title,album,artist,genre,year,bpm})=>({title,artist,album,genre,year,bpm})
const encode=o=>btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))))

export function diffGroups(old,next){
  const ops=[]
  for(const [key,type] of [['favs','favorite'],['dislikes','dislike']]){
    const before=new Set(old[key]),after=new Set(next[key])
    for(const id of before)if(!after.has(id))ops.push({type,id,on:false})
    for(const id of [...after].reverse())if(!before.has(id))ops.push({type,id,on:true})
  }
  for(const l of old.lists)if(!next.lists.some(n=>l.id===n.id))ops.push({type:'delete',id:l.id})
  for(const l of next.lists){
    const prev=old.lists.find(n=>n.id===l.id)
    const a=new Set(prev?.ids||[]),b=new Set(l.ids)
    const add=l.ids.filter(id=>!a.has(id)),drop=[...a].filter(id=>!b.has(id))
    const rename=prev?.name!==l.name
    const syncSamples=!!l.syncSamples&&!prev?.syncSamples
    const order=l.syncSamples&&[...(prev?.ids||[]).filter(id=>b.has(id)),...add].some((x,i)=>x!==l.ids[i])
    if(add.length||drop.length||rename||syncSamples||order)ops.push({type:'list',id:l.id,name:l.name,rename,add,drop,...(!prev&&l.publish?{publish:true}:{}),
      ...(l.syncSamples?{syncSamples:true}:{}),...(order?{order:l.ids}:{})})
  }
  return ops
}
export function mergeGroups(prefs,remote,shared,priorLists){
  const localIds=arr=>arr.filter(id=>!shared.has(id))
  for(const key of ['favs','dislikes']){
    prefs[key]=unique([...(remote[key]||[]),...localIds(prefs[key]||[]).filter(id=>!publicSong(id))])
  }
  const local=new Map(prefs.lists.map(l=>[l.id,l]))
  const fromCloud=remote.lists.map(l=>{
    const item=local.get(l.id)
    local.delete(l.id)
    const extra=localIds(item?.ids||[]).filter(id=>!publicSong(id)&&(!l.syncSamples||!/^o[0-8]$/.test(id)))
    return {...l,ids:unique([...l.ids,...extra])}
  })
  const others=[]
  for(const l of local.values()){
    const removed=priorLists.has(l.id)
    const ids=localIds(l.ids).filter(id=>!removed||(!publicSong(id)&&(!l.syncSamples||!/^o[0-8]$/.test(id))))
    if(removed&&!ids.length)continue
    const leftover={...l,ids}
    delete leftover.hasLink
    delete leftover.published
    others.push(leftover)
  }
  prefs.lists=[...others,...fromCloud]
}
export function combineTracks(localTracks,cloudTracks){
  const mixed=new Map(localTracks.map(t=>[t.id,{...t,local:true}]))
  for(const t of cloudTracks.values()){
    const here=mixed.get(t.id)
    const localCover=here?.revision===t.revision&&here?.cover
    mixed.set(t.id,{...t,local:!!here,cloud:true,temporary:here?.temporary,
      cover:t.art?(localCover||endpoint(t.id)+'/cover?v='+t.revision):'',
      url:here?undefined:streamURL(t.id)})
  }
  return [...mixed.values()].sort((a,b)=>b.added-a.added)
}
export class Cloud {
  constructor(prefs,onStatus){
    this.prefs=prefs
    this.onStatus=onStatus
    this.youtube=[]
    this.tracks=new Map()
    this.version=''
    this.active=false
    this.message=''
    this.knownLists=new Set()
    this.pending=[]
    this.previous=noGroups()
    this.write=null
    this.change=0
    try{
      const data=JSON.parse(localStorage.getItem(scoped('onda-changes')))
      if(Array.isArray(data?.pending))this.pending=data.pending
      if(Array.isArray(data?.lists))this.knownLists=new Set(data.lists)
    }catch{}
  }
  cache(){
    try{localStorage.setItem(scoped('onda-changes'),JSON.stringify({pending:this.pending,lists:[...this.knownLists]}))}catch{}
  }
  setStatus(ok,message=''){
    this.active=ok
    this.message=message
    this.onStatus()
  }
  current(){
    const visible=ids=>(ids||[]).filter(id=>this.tracks.has(id)||publicSong(id))
    return {favs:visible(this.prefs.favs),dislikes:visible(this.prefs.dislikes),
      lists:this.prefs.lists.map(l=>({...l,ids:l.ids.filter(id=>this.tracks.has(id)||publicSong(id)||l.syncSamples&&/^o[0-8]$/.test(id))})).filter(l=>l.ids.length||this.knownLists.has(l.id))}
  }
  trackChanges(){
    if(!this.version)return
    const next=this.current()
    const delta=diffGroups(this.previous,next)
    this.previous=next
    if(!delta.length)return
    this.change++
    this.knownLists=new Set(next.lists.map(l=>l.id))
    this.pending.push(...delta)
    this.cache()
    this.flush().catch(e=>this.setStatus(false,e.message))
  }
  async flush(){
    if(this.write)return this.write
    if(!this.pending.length)return
    this.write=(async()=>{
      while(this.pending.length){
        const ops=this.pending.slice(0,500)
        await post('/api/collection',{ops})
        this.pending.splice(0,ops.length)
        this.cache()
      }
      this.setStatus(true)
    })()
    try{await this.write}finally{this.write=null}
  }
  async pull(force=false){
    await this.flush()
    const at=this.change
    const result=await request('/api/library'+(this.version&&!force?'?since='+encodeURIComponent(this.version):''),{},9000)
    if(at!==this.change||!result){this.setStatus(true);return false}
    if(!Array.isArray(result.tracks)||!result.revision)throw Error('No se pudo leer la biblioteca de tu cuenta.')
    this.youtube=result.youtube||[]
    this.version=result.revision
    this.tracks=new Map(result.tracks.map(t=>[t.id,t]))
    mergeGroups(this.prefs,result,this.tracks,this.knownLists)
    this.knownLists=new Set(result.lists.map(l=>l.id))
    this.previous=this.current()
    this.cache()
    this.setStatus(true)
    return true
  }
  async linkPlaylist(type,id,name){
    const result=await post('/api/youtube',{type,id,name})
    this.change++
    this.youtube=result.youtube
    this.setStatus(true)
    return result
  }
  async upload(t,file){
    if(!file)throw Error('No hay una copia de esta canción en el dispositivo.')
    if(file.size>80*1024*1024)throw Error('El límite por canción es de 80 MB.')
    const meta={...info(t),duration:t.duration,added:t.added}
    const reply=await request(endpoint(t.id),{method:'PUT',headers:{'Content-Type':'audio/mpeg','X-Onda-Song':encode(meta)},body:file},240000)
    let record=reply.track
    if(t.cover?.startsWith('data:image/jpeg;')&&!record.art){
      record=(await post(endpoint(t.id),{...info(record),revision:record.revision,cover:t.cover})).track
    }
    this.tracks.set(record.id,record)
    this.setStatus(true)
    this.change++
    return record
  }
  async edit(t,cover){
    const body={...info(t),revision:t.revision}
    if(cover!==undefined)body.cover=cover
    const {track}=await post(endpoint(t.id),body)
    this.tracks.set(track.id,track)
    this.change++
    return track
  }
  async remove(t){
    await this.flush()
    await request(endpoint(t.id),{method:'DELETE',headers:{'X-Onda-Revision':t.revision}})
    this.tracks.delete(t.id)
    this.change++
  }
  async download(t){
    const response=await fetch(streamURL(t.id),{credentials:'same-origin',cache:'no-store',headers:profileHeader()})
    if(!response.ok||!response.headers.get('Content-Type')?.startsWith('audio/mpeg'))throw Error('No se pudo descargar el audio.')
    const blob=await response.blob()
    if(blob.size!==t.size)throw Error('La descarga quedó incompleta.')
    return blob
  }
}
