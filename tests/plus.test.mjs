import {test} from 'node:test'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFile} from 'node:fs/promises'
import sharp from 'sharp'
import {openPack} from '../public/archive.js'
import {arrangement,barLength,analyse,demo,synth,schedule} from '../public/mix-engine.js'
import {catalog,suggest,classify} from '../public/discover.js'
import {executeCommand} from '../public/devices.js'
import {musicLink,readRoute} from '../public/links.js'
import {filterSongs} from '../public/search.js'
test('Enlaces de canciones, aportes, listas, selecciones y YouTube son estables y estrictos',()=>{
  const base='https://music.test'
  for(const [page,key] of Object.entries({track:'m384-abc357',shared:crypto.randomUUID(),playlist:'p1717171765432',suggestion:'genre-Urbano latino',yt:'v:0123456789A'})){
    const url=musicLink(base+'/otra?xyz=123',page,key)
    assert.equal(new URL(url).origin,base)
    assert.deepEqual(readRoute(url),{page,key})
    assert.ok(!url.includes('xyz'))
  }
  for(const params of ['?cancion=o2&cancion=o3','?aporte=../../api','?playlist=//abc','?youtube=https://example.com','?cancion=m40-b&playlist=night'])assert.equal(readRoute(base+params).page,'invalid')
  assert.equal(readRoute(base+'?playlist=youtube'),null)
})
test('Género explícito, deduplicación, títulos sin identificar y búsqueda',()=>{
  const tracks=catalog([
    {id:'a',title:'Una canción (Afrohouse)',artist:'Ejemplo'},
    {id:'b',title:'Otro (Afro House)',artist:'Dos'},
    {id:'c',title:'otro (AFRO HOUSE)',artist:'Dos'},
    {id:'d',title:'Pista 012',artist:'Artista desconocido'},
    {id:'e',title:'Sin título'},
    {id:'f',title:'La mía',genre:'Jazz'},
    {id:'g',title:'Tema de muestra',demo:true},
    ...Array.from({length:6},(_,i)=>({id:'x'+i,title:'Nombre genérico',artist:'Publicidad'}))
  ])
  const picks=suggest(tracks)
  assert.deepEqual(picks[0].ids,['a','b'])
  assert.equal(tracks.filter(t=>t.category==='Por identificar').length,8)
  assert.equal(classify({...tracks[0],genre:'Rock'}),'Rock')
  assert.equal(classify({genre:'(13)'}),'Pop')
  assert.deepEqual(filterSongs(['a','b','f'],'jazz',id=>tracks.find(t=>t.id===id)),['f'])
  assert.deepEqual(suggest(tracks.filter(t=>t.demo)),[])
})
test('ZIP por lotes extrae MP3 exactos y rechaza rutas no seguras y otros tipos de archivos',async()=>{
  const bytes=execFileSync('python3',['-c',`import io,zipfile,sys
b=io.BytesIO()
with zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED) as z:
 for name in ['álbum/Canción.mp3','cover.png','disco/Covers/omit.mp3','__MACOSX/a.mp3','notas.txt']:
  z.writestr(name,bytes(range(256))*4 if name.startswith('álbum') else b'a'*400)
sys.stdout.buffer.write(b.getvalue())`],{maxBuffer:4e6})
  const pack=await openPack(new Blob([bytes]))
  assert.equal(pack.files.length,1)
  const file=await pack.files[0].extract()
  assert.equal(file.name,'Canción.mp3')
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),Buffer.from(Array.from({length:1024},(_,i)=>i%256)))
  await pack.close()
  const unsafe=execFileSync('python3',['-c',`import io,zipfile,sys
b=io.BytesIO()
with zipfile.ZipFile(b,'w') as z:z.writestr('../test.mp3',b'a'*300)
sys.stdout.buffer.write(b.getvalue())`])
  await assert.rejects(openPack(new Blob([unsafe])),/insegura/)
  await assert.rejects(openPack(new Blob(['invalid'])))
  await assert.rejects(openPack({size:513*1024*1024}))
})
test('GIFs originales de 32 cuadros con fondo transparente y bucle',async()=>{
  for(const i of [0,1,2]){
    const meta=await sharp('public/img/perrito-'+i+'.gif',{animated:true}).metadata()
    assert.equal(meta.pages,32)
    assert.equal(meta.pageHeight,160)
    assert.equal(meta.loop,0)
    assert.equal(meta.hasAlpha,true)
  }
})
const parts=demo.map(t=>({...t,cue:0,seconds:60}))
test('La demo dura 32 compases y bloquea la fase 3/4 a 96 BPM con 4/4 a 128',()=>{
  assert.equal(barLength(96,3),1.875)
  assert.equal(barLength(128,4),1.875)
  const plan=arrangement(parts,'together')
  assert.equal(plan.duration,60)
  assert.deepEqual(plan.items.map(t=>[t.rate,t.start,t.bars]),[[1,0,32],[1,0,32],[1,0,32]])
  const layers=arrangement(parts,'layers',4)
  assert.deepEqual(layers.items.map(t=>t.start),[0,4,8])
  const chain=arrangement(parts,'chain',4)
  assert.deepEqual(chain.items.map(t=>t.start),[0,28,56])
  assert.equal(chain.duration,165)
  assert.throws(()=>arrangement([{...parts[0],cue:75},parts[1]],'layers'))
  assert.throws(()=>barLength(0,3))
  assert.equal(arrangement([parts[0],{...parts[1],bpm:120}],'chain').items[1].rate,128/120)
})
test('El audio de la demo es finito, sin silencios completos, y el detector reconoce dos pulsos',()=>{
  for(const {id} of demo){
    const pcm=synth(id)
    assert.equal(pcm.length,60*24000)
    assert.ok(pcm.every(v=>Number.isFinite(v)&&Math.abs(v)<1.5))
    assert.ok(pcm.some(v=>Math.abs(v)>.1))
  }
  for(const bpm of [96,128]){
    const pcm=new Float32Array(24000*25)
    for(let beat=.25;beat<24;beat+=60/bpm)pcm.fill(.9,Math.round(beat*24000),Math.round(beat*24000)+240)
    const result=analyse(pcm,24000)
    assert.ok(Math.abs(result.bpm-bpm)<=1,JSON.stringify(result))
    assert.ok(Math.abs(result.cue-.25)<.025)
  }
  assert.equal(analyse(new Float32Array(24000*8),24000),null)
})
test('Los tres canales usan el mismo reloj, fundidos y puntos de inicio',()=>{
  const starts=[],stops=[],fades=[]
  const node={connect(){},disconnect(){}}
  const fake={
    createDynamicsCompressor:()=>({...node,threshold:{},ratio:{},attack:{}}),
    createGain:()=>({...node,gain:{setValueAtTime(){},linearRampToValueAtTime(...args){fades.push(args)}}}),
    createBufferSource:()=>({...node,playbackRate:{},start(...args){starts.push(args)},stop(t){stops.push(t)}})
  }
  const plan=arrangement(parts,'layers',4)
  const job=schedule(fake,[1,2,3],plan,[.3,.6,.3],1)
  assert.deepEqual(starts,[[1,0],[8.5,0],[16,0]])
  assert.deepEqual(stops,[61,68.5,76])
  assert.equal(fades.length,6)
  job.stop()
})
test('El receptor respeta la posición del tema transferido y el bloqueo de audio',async()=>{
  const p={track:{id:'a'},playing:false,volumeTo(v){this.volume=v},jump(i){this.pos=i},seek(t){this.elapsed=t},play(){this.playing=true},pause(){this.playing=false}}
  const run=c=>executeCommand(c,p,async()=>['a','b'])
  assert.equal(await run({op:'start',track:'x'}),'missing')
  assert.equal(await run({op:'start',track:'b',value:37}),'ok')
  assert.equal(p.pos,1)
  assert.equal(p.elapsed,37)
  await run({op:'pause'})
  assert.equal(p.playing,false)
  await run({op:'volume',value:.25})
  assert.equal(p.volume,.25)
  p.play=()=>{}
  assert.equal(await run({op:'play'}),'blocked')
})
test('El análisis de las nueve grabaciones MP3 coincide con su tempo de composición',
  {skip:!existsSync('public/audio/8.mp3')||spawnSync('ffmpeg',['-version']).status!==0},()=>{
    for(const [i,original] of [106,92,82,121,78,112,76,118,86].entries()){
      const file=execFileSync('ffmpeg',['-loglevel','error','-i','public/audio/'+i+'.mp3','-t','45','-ar','24000','-ac','1','-f','f32le','pipe:1'],{maxBuffer:5e6})
      const samples=new Float32Array(file.buffer,file.byteOffset,file.byteLength/4)
      assert.equal(analyse(samples,24000).bpm,original,'pista '+i)
    }
  })

test('El enlace de escucha no admite huellas privadas ni parámetros externos',async()=>{
  const {listeningLink}=await import('../public/sharing.js')
  const origin='https://musica.test',key=crypto.randomUUID()
  assert.equal(listeningLink(origin+'/?jam=abc#hash',key),origin+'/?escuchar='+key)
  assert.equal(listeningLink(origin,'o0'),origin+'/?escuchar=o0')
  for(const code of ['m123-abc','o9',key+'/audio',key+'&x=1',null,{},''])assert.throws(()=>listeningLink(origin,code))
})
test('El cachorro del reproductor tiene un bucle animado de dos segundos',async()=>{
  const image=sharp('public/img/cachorro.gif',{animated:true})
  const m=await image.metadata()
  assert.equal(m.pages,40)
  assert.equal(m.pageHeight,264)
  assert.equal(m.loop,0)
  assert.equal(m.delay.reduce((a,b)=>a+b),2000)
  const frame=n=>sharp('public/img/cachorro.gif',{page:n}).extract({left:66,top:36,width:76,height:124}).raw().toBuffer()
  assert.notDeepEqual(await frame(0),await frame(20))
})

test('Las URLs para escuchar playlists excluyen datos de sesión, rutas privadas y enlaces de canción',async()=>{
  const {listeningLink}=await import('../public/sharing.js')
  const origin='https://musica.test',code=crypto.randomUUID()
  for(const id of [code,'night','focus','sunday']){
    assert.equal(listeningLink(origin+'/?playlist=p1777777777777&otra=abc#privado',id,true),origin+'/?lista='+id)
  }
  for(const id of ['o1','p1777777777777','night/audio',code+'&escuchar=o0',null,''])assert.throws(()=>listeningLink(origin,id,true))
  assert.throws(()=>listeningLink(origin,'night'))
})
