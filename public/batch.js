import {fingerprint,inspect,getAudio} from './library.js?v=25'
import {preflight,MetadataError} from './metadata.js?v=10'
import {profileHeader} from './account.js?v=11'
const MiB=1024*1024
const sleep=n=>new Promise(r=>setTimeout(r,n))
export function pack(items){
  const tracks=items.map(x=>x.track)
  const header=new TextEncoder().encode(JSON.stringify({tracks}))
  const prefix=new Uint8Array(4)
  new DataView(prefix.buffer).setUint32(0,header.length)
  return new Blob([prefix,header,...items.map(x=>x.file)],{type:'application/vnd.musica.batch'})
}
export function wouldOverflow(count,total,bytes){
  return count>=12||count>0&&total+bytes>48*MiB
}
export async function sendBatch(items,onRetry=()=>{},pause=sleep){
  const body=pack(items)
  for(let attempt=0;attempt<5;attempt++){
    const abort=new AbortController()
    const timer=setTimeout(()=>abort.abort(),480000)
    let wait=0
    try{
      const r=await fetch('/api/import',{method:'POST',body,credentials:'same-origin',signal:abort.signal,
        headers:{'X-Onda':'1',...profileHeader(),'Content-Type':body.type}})
      if(r.redirected||r.status===401)throw Error('Iniciá sesión para continuar.')
      const answer=await r.json().catch(()=>null)
      if(r.ok&&answer?.inserted&&answer.duplicates&&answer.rejected)return answer
      if(![408,429,500,502,503,504].includes(r.status)||attempt===4)
        throw Error(answer?.error||'No se pudo guardar el lote.')
      wait=Math.min(60000,1000*(Number(r.headers.get('Retry-After'))||0))
    }catch(e){
      if(attempt===4||!(e.name==='AbortError'||e instanceof TypeError))throw e
    }finally{clearTimeout(timer)}
    onRetry(attempt+1)
    await pause(Math.max(wait,1600*2**attempt)+Math.random()*500)
  }
}

// Browser imports go straight to the authenticated batch endpoint. Blob
// slices keep large libraries out of IndexedDB and out of JS memory.
export async function importFolder(files,existing,onStatus,stop){
  const seen=new Set(existing)
  const result={inserted:0,duplicates:0,invalid:0,bytes:0,errors:[],unprocessed:files.length}
  let items=[],size=0,done=0,batches=0
  const notify=message=>onStatus({message,done,total:files.length,...result})
  const invalid=(name,why)=>{result.invalid++;result.errors.push(name+' · '+why);result.unprocessed--}
  async function commit(){
    if(!items.length||stop())return
    if(batches)await sleep(850)
    if(stop())return
    batches++
    notify('Subiendo lote '+batches+' · '+items.length+' MP3')
    const reply=await sendBatch(items,n=>notify('Reintentando el lote · intento '+n))
    for(const {track,file} of items){
      if(reply.rejected.includes(track.id)){invalid(file.name||track.title,'MP3 inválido');continue}
      if(reply.inserted.includes(track.id)){result.inserted++;result.bytes+=track.size}
      else if(reply.duplicates.includes(track.id))result.duplicates++
      else throw Error('La respuesta del servidor está incompleta.')
      result.unprocessed--
    }
    items=[];size=0
  }
  try{
    for(const source of files){
      if(stop())break
      if(wouldOverflow(items.length,size,source.size))await commit()
      if(stop())break
      done++
      notify('Revisando '+done+' de '+files.length)
      const name=source.name||source.title
      if(source.size>80*MiB||source.size<128){invalid(name,'Tamaño no admitido');continue}
      try{
        const local=source.localTrack
        const audio=source.extract?await source.extract():source
        const id=local?.id||await fingerprint(audio)
        if(seen.has(id)){result.duplicates++;result.unprocessed--;continue}
        const file=local?await getAudio(id):audio
        if(!file||file.size!==source.size)throw Error()
        const info=local?preflight(local):await inspect(file,id)
        const cover=info.cover?.split(',')[1]
        const track={id,size:file.size,title:info.title.slice(0,240),artist:info.artist.slice(0,240),
          album:info.album.slice(0,240),genre:info.genre?.slice(0,60),year:info.year,bpm:info.bpm,duration:info.duration,cover:cover?.length<=160000?cover:null}
        if(!Number.isFinite(track.duration)||track.duration<=0||track.duration>86400)throw Error()
        seen.add(id);items.push({track,file});size+=file.size
      }catch(e){invalid(name,e instanceof MetadataError?e.message:'No se pudo leer el audio')}
    }
    await commit()
  }catch(e){result.message=e.message||'Se interrumpió la conexión.'}
  return result
}
