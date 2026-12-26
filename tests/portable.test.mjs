import {test} from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync,existsSync} from 'node:fs'
import {bindTimeline,listenKeys,requestPlayback,pickOutput,canRoute} from '../public/audio-system.js'
import {downloadPlan,safeFilename} from '../public/saved.js'

test('Controles físicos y posición en la pantalla bloqueada, también con soporte parcial',async()=>{
  const log=[],actions={}
  const host={audioSession:{type:'auto'},mediaSession:{setPositionState:p=>log.push(p),setActionHandler:(name,f)=>{
    if(name==='seekto')throw Error('unsupported')
    actions[name]=f
  }}}
  requestPlayback(host);assert.equal(host.audioSession.type,'playback')
  const audio=Object.assign(new EventTarget(),{duration:NaN,currentTime:0,playbackRate:1})
  bindTimeline(audio,host)
  audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(log.length,0)
  audio.duration=200;audio.currentTime=8
  audio.dispatchEvent(new Event('playing'));assert.equal(log[0].position,8)
  audio.currentTime=9;audio.dispatchEvent(new Event('timeupdate'));assert.equal(log.length,1)
  audio.currentTime=225;audio.dispatchEvent(new Event('seeked'));assert.equal(log.at(-1).position,200)
  audio.dispatchEvent(new Event('emptied'));assert.equal(log.at(-1),undefined)
  listenKeys({play:()=>1,seekto:()=>2,nexttrack:()=>3},host)
  assert.equal(actions.play(),1);assert.equal(actions.nexttrack(),3)
  assert.equal(canRoute(audio),false)
  audio.remote={prompt:async()=>1};assert.equal(await pickOutput(audio),1)
  audio.webkitShowPlaybackTargetPicker=()=>2;assert.equal(await pickOutput(audio),2)
  assert.doesNotThrow(()=>bindTimeline(audio,{}))
})
test('Descargas solo de la cuenta, sin duplicar las copias ni importar archivos de otros',()=>{
  const tracks=[{cloud:true,size:250},{cloud:true,local:true,id:1},{demo:true},{publicCopy:true},{community:true}]
  const plan=downloadPlan([0,0,1,2,3,4,5],i=>tracks[i])
  assert.deepEqual(plan,{files:[tracks[0]],saved:[1],bytes:250,skipped:4})
  assert.equal(safeFilename({artist:'A/B',title:'¿Qué? <tal>'}),'A B - ¿Qué tal.mp3')
})
test('La caché offline se limita a la interfaz, sin MP3, acceso público, datos privados, enlaces ni respuestas de sesión',async()=>{
  const listeners={},paths=[]
  const scope='https://musica.test'
  class StoreRequest{constructor(path){this.path=path}}
  let offline=false
  const cache={addAll:async all=>paths.push(...all.map(r=>r.path)),match:async path=>'cached '+path}
  const self={location:{origin:scope},skipWaiting(){},clients:{claim(){}},addEventListener:(e,handler)=>listeners[e]=handler}
  vm.runInNewContext(readFileSync('public/sw.js','utf8'),{self,URL,Set,Request:StoreRequest,caches:{open:async()=>cache},fetch:async()=>{
    if(offline)throw Error('network')
    return new Response('iniciar sesión',{status:401})
  }})
  let ready;listeners.install({waitUntil:p=>ready=p});await ready
  assert.ok(paths.length>=10)
  for(const path of paths){
    assert.ok(existsSync('public'+path.split('?')[0]),path)
    assert.doesNotMatch(path,/^\/api|\.mp3|\/index\.html|listen|guest|signin/)
    if(!path.includes('.js')&&!path.endsWith('.html'))continue
    const src=readFileSync('public'+path.split('?')[0],'utf8')
    for(const m of src.matchAll(/(?:from |import\()['"]\.\/([^'"]+)['"]/g))assert.ok(paths.includes('/'+m[1]),m[1])
  }
  function serve(path,mode='navigate'){
    let out
    listeners.fetch({request:{url:scope+path,mode,headers:new Headers(),method:'GET'},respondWith:p=>out=p})
    return out
  }
  assert.equal((await serve('/')).status,401)
  offline=true
  assert.equal(await serve('/?auto=1'),'cached /offline.html')
  assert.equal(await serve('/?reloj=1'),'cached /offline.html')
  for(const path of ['/api/library','/api/catalog','/api/radio/ai','/signin-with-chatgpt','/?lista=x','/?escuchar=x','/audio/1.mp3','/?catalogo=1'])assert.equal(serve(path),undefined)
  assert.equal(serve('/','cors'),undefined)
})
