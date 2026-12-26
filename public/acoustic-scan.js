import {fingerprint,getAudio} from './library.js?v=25'
import {profileHeader} from './account.js?v=11'
import {measured} from './acoustic.js?v=26'
import {passages} from './acoustic-engine.js?v=26'

const MiB=1024**2, hz=16000
// Align an interior slice on three consecutive Layer III frames. Avoid the
// Xing length of the complete recording when decoding an individual passage.
function frameSize(b,i){
  if(b[i]!==255||(b[i+1]&0xe6)!==0xe2)return 0
  const v=(b[i+1]>>3)&3,s=(b[i+2]>>2)&3
  if(v===1||s===3)return 0
  const rate=[44100,48000,32000][s]/(v===3?1:v===2?2:4)
  const kb=(v===3?[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320]:
    [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160])[b[i+2]>>4]
  return kb?Math.floor((v===3?144000:72000)*kb/rate)+((b[i+2]>>1)&1):0
}
export function alignFrames(buffer){
  const b=new Uint8Array(buffer)
  for(let i=0;i<Math.min(b.length-4,65536);i++){
    const n=frameSize(b,i)
    if(!n)continue
    const m=frameSize(b,i+n)
    if(m&&frameSize(b,i+n+m))return buffer.slice(i)
  }
  throw Error('Sin cuadros MP3')
}
export async function excerpts(blob,ctx,duration){
  // The same decode path works for files selected on a PC and cached Blobs.
  if(!blob||blob.size<128||blob.size>80*MiB)throw Error('Tamaño no admitido')
  if(blob.size>1.5*MiB&&duration>51){
    const head=new Uint8Array(await blob.slice(0,10).arrayBuffer())
    const tag=head[0]===73&&head[1]===68&&head[2]===51?10+head.slice(6).reduce((n,v)=>128*n+(v&127),0):0
    const body=blob.size-tag
    const bytes=Math.min(Math.ceil(body*.31),Math.ceil(20*body/duration)+8192,832*1024)
    const output=[]
    for(const ratio of [.12,.5,.88]){
      const start=tag+Math.floor((body-bytes)*ratio)
      try{
        const decoded=await ctx.decodeAudioData(alignFrames(await blob.slice(start,start+bytes).arrayBuffer()))
        if(decoded.duration>5){
          const from=Math.round(decoded.sampleRate*.15)
          output.push(decoded.getChannelData(0).slice(from,from+16*decoded.sampleRate))
        }
      }catch(error){
        // A decoding error can be isolated to one passage. A failed remote
        // read must not turn into a much larger, unsolicited download.
        if(error.audioRead)throw error
      }
    }
    if(output.length>=2)return output
  }
  if(duration>600||blob.size>24*MiB)throw Error('No se pudieron leer los tramos')
  const decoded=await ctx.decodeAudioData(await blob.arrayBuffer())
  return passages(decoded.getChannelData(0),decoded.sampleRate)
}
export function createAnalyzer(){
  const Offline=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext
  if(!Offline||!globalThis.Worker)throw Error('Este navegador no permite analizar audio.')
  const ctx=new Offline(1,1,hz)
  let engine
  const close=()=>{engine?.terminate();engine=null}
  async function measure(blob,track){
    const parts=await excerpts(blob,ctx,track.duration)
    if(!engine)engine=new Worker('/acoustic-worker.js?v=26',{type:'module'})
    return new Promise((resolve,reject)=>{
      const failed=()=>{clearTimeout(timer);close();reject(Object.assign(Error('Falló el análisis de audio.'),{interrupt:true}))}
      const timer=setTimeout(failed,45000)
      engine.onerror=failed
      engine.onmessage=({data})=>{clearTimeout(timer);if(data.sound)resolve(data.sound);else reject(Error('Sin señal suficiente.'))}
      engine.postMessage({parts,hz:ctx.sampleRate},parts.map(x=>x.buffer))
    })
  }
  return {measure,close}
}
// Match the Blob methods used by excerpts without fetching thousands of
// full tracks. Short tracks still need one complete read. A server ignoring
// Range is allowed only if it returned the exact audio file; reuse that copy.
function cloudAudio(t){
  const url='/api/tracks/'+encodeURIComponent(t.id)+'/audio'
  let full=null
  const problem=(text,interrupt=false)=>Object.assign(Error(text),{audioRead:true,interrupt})
  async function read(start=0,end=t.size){
    if(full)return full.slice(start,end).arrayBuffer()
    const partial=start>0||end<t.size
    const headers=profileHeader()
    if(partial)headers.Range=`bytes=${start}-${end-1}`
    for(let attempt=0;attempt<3;attempt++){
      if(attempt)await new Promise(resolve=>setTimeout(resolve,attempt*1000))
      try{
        const res=await fetch(url,{cache:'no-store',credentials:'same-origin',headers,signal:AbortSignal.timeout(60000)})
        if(res.redirected||[401,403,409].includes(res.status))throw problem('Volvé a abrir Música con tu cuenta.',true)
        if(res.status===429||res.status>=500)throw Error('Servidor ocupado')
        if(!res.ok)throw problem('No se pudo leer el MP3.')
        if(!res.headers.get('content-type')?.includes('audio/mpeg'))throw problem('Revisá la conexión y tu sesión.',true)
        if(res.status===206){
          if(res.headers.get('content-range')!==`bytes ${start}-${end-1}/${t.size}`)throw problem('Tramo incorrecto.')
          const data=await res.arrayBuffer()
          if(data.byteLength!==end-start)throw Error('Tramo incompleto')
          return data
        }
        const blob=await res.blob()
        if(blob.size!==t.size)throw problem('MP3 incompleto.')
        full=blob
        return blob.slice(start,end).arrayBuffer()
      }catch(error){
        if(error.audioRead)throw error
        if(attempt===2||globalThis.navigator?.onLine===false)throw problem('No se pudo conectar con tu cuenta.',true)
      }
    }
  }
  return {size:t.size,arrayBuffer:()=>read(),slice:(start,end)=>({arrayBuffer:()=>read(start,end)})}
}
export async function readTrack(t,online){
  const local=t.local&&await getAudio(t.id)
  if(local)return local
  if(!online||!t.cloud)throw Error('Falta la copia local')
  return cloudAudio(t)
}
// One decoder, one worker, one bounded write at a time. Never upload a file.
// The caller controls pausing; after closing the tab, completed batches are
// skipped the next time the directory is chosen.
export async function scan({sources,library,measure,commit,onProgress,control,online=false,folder=false,localRead=readTrack,identify=fingerprint}){
  const seen=new Set(),sizes=new Set(Array.from(library.values(),t=>t.size))
  const state={total:sources.length,done:0,saved:0,skipped:0,unmatched:0,failed:0,failedNames:[],title:'',cancelled:false}
  let batch=[]
  const send=async()=>{
    if(!batch.length)return
    const ok=new Set(await commit(batch))
    state.saved+=ok.size
    state.unmatched+=batch.length-ok.size
    batch=[];onProgress({...state})
  }
  onProgress({...state})
  for(const source of sources){
    if(control.paused){await send();if(control.paused&&!control.cancelled)await control.wait()}
    if(control.cancelled){state.cancelled=true;break}
    state.title=folder?source.name:source.title
    try{
      if(folder&&!sizes.has(source.size)){state.unmatched++;continue}
      const id=folder?await identify(source):source.id
      const track=library.get(id)
      if(!track){state.unmatched++;continue}
      if(seen.has(id)||measured(track)){state.skipped++;continue}
      const file=folder?source:await localRead(track,online)
      const sound=await measure(file,track)
      batch.push({id,sound});seen.add(id)
    }catch(error){
      if(error.interrupt){
        await send()
        throw error
      }
      state.failed++
      if(state.failedNames.length<4)state.failedNames.push(state.title)
    }finally{state.done++;onProgress({...state})}
    if(batch.length>=(online?12:20))await send()
    await new Promise(r=>setTimeout(r,20))
  }
  await send()
  return state
}
