import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {acousticSamples} from '../public/acoustic-samples.js'
import {extractSound,passages} from '../public/acoustic-engine.js'
import {alignFrames,excerpts,scan,readTrack} from '../public/acoustic-scan.js'
import {measured,neighbors,genreHint,similarity,tempo,keyName} from '../public/acoustic.js'
import {tasteProfile} from '../public/taste.js'
import {curate} from '../public/curator.js'
import {fingerprint} from '../public/library.js'
const hz=16000
function synthesized(bpm,note=90){
 const x=new Float32Array(hz*9)
 for(let i=0;i<x.length;i++){
   const t=i/hz,u=t%(60/bpm)
   x[i]=.6*Math.sin(2*Math.PI*t*note)*Math.exp(-u*15)+.15*Math.sin(2*Math.PI*t*note*2.5)*Math.exp(-u*4)
 }
 return x
}
test('Acústica · nueve referencias de tempo medido y silencio sin señal',()=>{
 assert.deepEqual(Object.values(acousticSamples).map(s=>s[1]/4),[106,92,82,121,78,112,76,118,86])
 assert.throws(()=>extractSound([new Float32Array(90000)]),/Sin señal/)
 for(const bpm of [90,120,135]){
   const a=extractSound([synthesized(bpm)])
   assert.equal(a.length,16)
   assert.ok(a.every(Number.isInteger))
   assert.ok(Math.abs(a[1]/4-bpm)<1.1,JSON.stringify(a))
   assert.ok(a[3]>65)
 }
 const bright=extractSound([synthesized(120,1700)])
 assert.ok(bright[3]<5&&bright[4]>48)
 assert.equal(passages(new Float32Array(hz*180),hz).length,3)
 assert.equal(keyName(0),'')
 assert.equal(keyName(22),'La menor')
 assert.equal(tempo({bpm:83,acoustic:bright}),83)
})
const mold=(id,a,extra={})=>({id,title:'Tema '+id,artist:'Artista '+id,category:'Sin clasificar',acoustic:a,duration:220,...extra})
const a=acousticSamples.o0
const far=[1,720,90,8,78,83,0,99,5,8,10,15,29,38,50,55]
test('Acústica · un perfil cercano cambia radio, gustos y género sugerido sin alterar los tags',()=>{
 const seed=mold('s',a),near=mold('n',a),other=mold('d',far),blocked=mold('b',a)
 const tracks=[seed,near,other,blocked,mold('na',null)]
 const prefs={favs:['s'],dislikes:['b'],recents:[],lists:[]}
 assert.equal(similarity(a,a),1)
 assert.ok(similarity(a,far)<.37)
 assert.deepEqual(neighbors(seed,tracks,prefs.dislikes).map(v=>v.track.id),['n','d'])
 assert.equal(curate(tracks,{seed,prefs,random:()=>0}).tracks[0].id,'n')
 const taste=tasteProfile(tracks,prefs)
 assert.equal(taste.picks[0].id,'n')
 assert.match(taste.picks[0].why,/Suena parecido/)
 const known=[1,2,3].map(i=>mold('g'+i,a,{category:'Rock'}))
 assert.equal(genreHint(seed,known),'Rock')
 assert.equal(genreHint(seed,known.slice(0,2)),'')
 assert.equal(seed.category,'Sin clasificar')
})
test('Acústica · ventana parcial MP3 alineada, muestra corta y dos tramos válidos',async()=>{
 const raw=await readFile('public/audio/0.mp3')
 const frames=alignFrames(raw.subarray(25000).buffer.slice(raw.byteOffset+25000,raw.byteOffset+raw.length))
 assert.equal(new Uint8Array(frames)[0],255)
 assert.throws(()=>alignFrames(new ArrayBuffer(128)))
 let calls=0
 const ctx={decodeAudioData:async()=>{calls++;return {duration:19,sampleRate:hz,getChannelData:()=>synthesized(120)}}}
 const file=new Blob([raw,raw])
 assert.equal((await excerpts(file,ctx,240)).length,3)
 assert.equal(calls,3)
 assert.equal((await excerpts(new Blob([raw]),ctx,9)).length,1)
})
test('Acústica · carpeta renombrada, no sube audio, omite ya medidos y continúa tras un archivo malo',async()=>{
 const file=new Blob([await readFile('public/audio/0.mp3')])
 const id=await fingerprint(file)
 const sources=[file,file,new Blob(['no']),{size:file.size}]
 const lib=new Map([[id,{id,size:file.size}]])
 let calls=0,writes=0
 const cfg={sources,library:lib,folder:true,control:{},localRead:()=>{throw Error('No debe leer de la nube')},measure:async()=>{calls++;return a},
   commit:async batch=>{writes++;assert.deepEqual(batch,[{id,sound:a}]);return [id]},onProgress:()=>{}}
 const first=await scan(cfg)
 assert.deepEqual([first.saved,first.skipped,first.unmatched,first.failed],[1,1,1,1])
 assert.equal(calls,1)
 lib.get(id).acoustic=a
 assert.ok(measured(lib.get(id)))
 assert.equal((await scan(cfg)).saved,0)
 assert.equal(writes,1)
})
test('Acústica · al pausar se confirma el lote, detener no inicia otro, errores no simulan éxito',async()=>{
 const sources=Array.from({length:46},(_,i)=>({id:'m'+i,title:'prueba',size:10}))
 const sizes=[]
 const cfg={sources,library:new Map(sources.map(t=>[t.id,t])),control:{},localRead:t=>t,measure:async()=>a,
   commit:async items=>{sizes.push(items.length);return items.map(i=>i.id)},onProgress:()=>{}}
 const all=await scan(cfg)
 assert.deepEqual(sizes,[20,20,6])
 assert.equal(all.saved,46)
 const control={wait:async()=>{control.cancelled=true}}
 const stopped=await scan({...cfg,control,onProgress:s=>{if(s.done===3)control.paused=true}})
 assert.deepEqual([stopped.saved,stopped.cancelled],[3,true])
 await assert.rejects(scan({...cfg,sources:sources.slice(0,1),commit:async()=>{throw Error('sin red')}}),/sin red/)
})


test('Acústica · el panel distingue cuenta, copias locales, catálogo ajeno y muestras',async()=>{
 const {acousticPanel}=await import('../public/acoustic-panel.js')
 const mine=Array.from({length:28},(_,i)=>mold('own'+i,null,{cloud:true}))
 const device=mold('device',null,{local:true})
 const demo=mold('o0',a,{demo:true,suggest:false})
 const publicSong=mold('public',a,{publicCopy:true})
 const own=mold('saved',a,{cloud:true})
 const lib=new Map([...mine,device,demo,publicSong,own].map(t=>[t.id,t]))
 const panel=guest=>acousticPanel({guest,loaded:()=>true,library:()=>lib,current:()=>({dislikes:[]}),icon:()=>'',btn:(id,label)=>' '+label+' ',esc:String,
    signInLink:()=>'<login>',art:()=>'',meta:t=>t.title,cmd:()=>'',rows:ids=>ids.join(',')})
 const personal=panel(false),scopes={}
 const html=personal.view(scopes)
 assert.match(html,/1 de 30 MP3 analizados/)
 assert.match(html,/Analizar todo/)
 assert.match(html,/Quedan 29 MP3 pendientes/)
 assert.doesNotMatch(html,/Analizar 25 de mi cuenta/)
 assert.match(html,/Analizar guardados aquí \(1\)/)
 assert.match(html,/Elegir carpeta/)
 assert.match(html,/Probar con una muestra/)
 assert.deepEqual(scopes.sonic,['public'])
 const guest=panel(true)
 guest.select(device.id)
 assert.doesNotMatch(guest.view({}),/Elegir carpeta|Analizar este tema|Analizar todo/)
 personal.select(device.id)
 assert.match(personal.view({}),/Analizar este tema/)
})


test('Acústica · un toque completa 2.813 pendientes sin duplicar los 25 medidos',async t=>{
 const {acousticPanel}=await import('../public/acoustic-panel.js')
 const songs=Array.from({length:2838},(_,i)=>mold('m500-'+i,i<25?a:null,{cloud:true,size:500,duration:7}))
 const library=new Map(songs.map(track=>[track.id,track]))
 const lib=new Map([...library,['foreign',mold('foreign',null,{publicCopy:true})],['demo',mold('demo',null,{demo:true})]])
 const reads=[],saves=[],batches=[]
 let active=0,peak=0,asked=0,temporaryFailure=true
 const mock=(k,v)=>{
   const prev=Object.getOwnPropertyDescriptor(globalThis,k)
   Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
   t.after(()=>{if(prev)Object.defineProperty(globalThis,k,prev);else delete globalThis[k]})
 }
 const later=globalThis.setTimeout
 mock('setTimeout',(fn,ms,...args)=>[20,1000].includes(ms)?setImmediate(fn,...args):later(fn,ms,...args))
 mock('document',{querySelector:()=>null})
 mock('OfflineAudioContext',class{
   sampleRate=16000
   async decodeAudioData(){return {sampleRate:16000,getChannelData:()=>new Float32Array(32)}}
 })
 mock('Worker',class{
   postMessage(){queueMicrotask(()=>this.onmessage({data:{sound:a}}))}
   terminate(){}
 })
 mock('fetch',async (url,opts)=>{
   if(url==='/api/acoustic'){
     if(temporaryFailure){temporaryFailure=false;return Response.json({error:'Ocupado'},{status:503})}
     const {items}=JSON.parse(opts.body)
     batches.push(items.length)
     const saved=items.map(row=>row.id)
     saves.push(...saved)
     return Response.json({saved})
   }
   active++;peak=Math.max(peak,active)
   reads.push(url.split('/')[3])
   await Promise.resolve()
   active--
   return new Response(new Uint8Array(500),{headers:{'content-type':'audio/mpeg'}})
 })
 const panel=acousticPanel({guest:false,library:()=>lib,cloud:{tracks:library},loaded:()=>true,local:()=>[],
   refresh:()=>{},redraw:()=>{},toast:()=>{},ask:()=>asked++,btn:(_,label)=>'<button>'+label+'</button>',cmd:()=>'',icon:()=>'',art:()=>'',rows:()=>'',meta:()=>'',current:()=>({dislikes:[]}),esc:String,size:String})
 const initial=panel.view({})
 assert.match(initial,/25 de 2\.838 MP3 analizados/)
 assert.match(initial,/2\.813 MP3 pendientes/)
 assert.match(initial,/<button>Analizar todo<\/button>/)
 const first=panel.actions('ac-account','')
 assert.ok(panel.busy)
 await panel.actions('ac-account','')
 await first
 assert.equal(asked,0)
 assert.equal(temporaryFailure,false)
 assert.equal(peak,1)
 assert.equal(reads.length,2813)
 assert.deepEqual(reads,songs.slice(25).map(t=>t.id))
 assert.deepEqual(saves,reads)
 assert.ok(batches.every(n=>n<=32))
 assert.equal(songs.filter(measured).length,2838)
 const finished=panel.view({})
 assert.match(finished,/Tu biblioteca está al día/)
 assert.doesNotMatch(finished,/<button>Analizar todo<\/button>/)
 await panel.actions('ac-account','')
 assert.equal(reads.length,2813)
})

test('Acústica · lee solo tramos del MP3 remoto y reutiliza una respuesta completa si ignoran Range',async t=>{
 const raw=await readFile('public/audio/0.mp3')
 const track={id:'m1-beef',cloud:true,duration:251,size:raw.length*2}
 const data=Buffer.concat([raw,raw])
 const ctx={async decodeAudioData(){return {duration:19,sampleRate:hz,getChannelData:()=>new Float32Array(hz*19)}}}
 const calls=[]
 const response=(buf,status=200,extra={})=>new Response(buf,{status,headers:{'content-type':'audio/mpeg',...extra}})
 t.mock.method(globalThis,'fetch',async (url,opts)=>{
   assert.equal(url,'/api/tracks/m1-beef/audio')
   const [,x,y]=/^bytes=(\d+)-(\d+)$/.exec(opts.headers.Range)
   const b=data.subarray(+x,+y+1)
   calls.push(b.length)
   return response(b,206,{'content-range':`bytes ${x}-${y}/${data.length}`})
 })
 const clips=await excerpts(await readTrack(track,true),ctx,track.duration)
 assert.equal(clips.length,3)
 assert.equal(calls.length,4)
 assert.ok(calls.reduce((x,y)=>x+y,0)<data.length/2)
 globalThis.fetch.mock.mockImplementation(async()=>{calls.push(data.length);return response(data)})
 assert.equal((await excerpts(await readTrack(track,true),ctx,track.duration)).length,3)
 assert.equal(calls.length,5)
 await assert.rejects(readTrack(track,false),/copia local/)
})

test('Acústica · al vencer la sesión guarda el avance disponible y reanuda desde el tema pendiente',async t=>{
 const tracks=Array.from({length:40},(_,i)=>({id:'m500-'+i,cloud:true,size:500}))
 let read=0,stop=true
 t.mock.method(globalThis,'fetch',async()=>{
   if(++read===16&&stop)return new Response('',{status:401})
   return new Response(new Uint8Array(500),{headers:{'content-type':'audio/mpeg'}})
 })
 const lib=new Map(tracks.map(track=>[track.id,track]))
 const config={online:true,library:lib,sources:tracks,control:{},onProgress:()=>{},
   measure:async f=>{await f.arrayBuffer();return a},commit:async items=>items.map(item=>{lib.get(item.id).acoustic=item.sound;return item.id})}
 await assert.rejects(scan(config),/cuenta/)
 assert.equal(read,16)
 assert.equal(tracks.filter(measured).length,15)
 stop=false
 const res=await scan(config)
 assert.equal(read,41)
 assert.equal(res.skipped,15)
 assert.equal(res.saved,25)
 assert.equal(res.failed,0)
})
