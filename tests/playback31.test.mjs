import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Player} from '../public/player.js'
import {streamWatch} from '../public/stream-watch.js'

globalThis.document=new EventTarget()
globalThis.addEventListener=()=>{}
globalThis.localStorage={setItem(){},getItem(){return null}}

class AudioStub extends EventTarget{
  paused=true
  duration=120
  currentTime=0
  readyState=0
  requests=[]
  fire(type){this.dispatchEvent(new Event(type))}
  play(){
    this.requests.push(this.src)
    this.paused=false
    return new Promise(()=>{})
  }
  pause(){this.paused=true;this.fire('pause')}
  removeAttribute(){this.src=''}
  load(){this.currentTime=0;this.readyState=0;this.error=null}
  running(time=0){
    this.readyState=4
    this.currentTime=time
    this.fire('playing')
    this.fire('timeupdate')
  }
}
function setup(t){
  t.mock.timers.enable({apis:['setTimeout']})
  const a=new AudioStub(),messages=[]
  const p=new Player(a,id=>id&&({id,title:id,url:'/test/'+id,duration:120}),(...args)=>messages.push(args))
  return {a,p,messages,tick:(ms=9001)=>t.mock.timers.tick(ms)}
}
test('El primer toque solicita audio sin esperar. Una carga colgada tiene un único reintento y permite volver a tocar',t=>{
  const {a,p,tick,messages}=setup(t)
  p.start(['uno','dos'],'uno',false)
  assert.deepEqual(a.requests,['/test/uno'])
  assert.equal(p.status,'loading')
  tick()
  assert.deepEqual(a.requests,['/test/uno','/test/uno'])
  assert.equal(p.status,'retrying')
  tick()
  assert.equal(p.status,'error')
  assert.ok(!p.playing)
  tick(90000)
  assert.equal(a.requests.length,2)
  assert.equal(messages.filter(([type])=>type==='error').length,1)
  p.toggle()
  a.running()
  tick()
  assert.equal(p.status,'')
  assert.equal(a.requests.length,3)
  assert.equal(p.id,'uno')
})
test('Un corte recupera el segundo 43, la cola y los controles. Un stall con audio en búfer no recarga',t=>{
  const {a,p,tick}=setup(t)
  p.start(['uno','dos'])
  a.running(43)
  a.fire('stalled')
  tick()
  assert.equal(a.requests.length,1)
  a.readyState=2
  a.fire('waiting')
  tick()
  assert.equal(p.status,'retrying')
  assert.equal(p.elapsed,43)
  a.currentTime=0
  a.readyState=1
  a.fire('loadedmetadata')
  assert.equal(a.currentTime,43)
  a.running(44)
  assert.equal(p.status,'')
  assert.deepEqual(p.queue,['uno','dos'])
  a.currentTime=51
  a.fire('timeupdate')
  a.error={code:2}
  a.fire('error')
  assert.equal(a.requests.length,3)
  p.pause()
  tick()
  assert.equal(a.requests.length,3)
})
test('Una pausa o un cambio de tema cancela el reintento anterior, incluso si play() resuelve tarde',async t=>{
  const {a,p,tick}=setup(t)
  let reject
  const play=a.play.bind(a)
  a.play=()=>{play();return new Promise((_,r)=>{reject=r})}
  const old=p.start(['uno','dos'])
  a.play=play
  tick(7000)
  p.next()
  a.running(1)
  reject(new DOMException('late','NetworkError'))
  await old
  tick()
  assert.equal(p.id,'dos')
  assert.deepEqual(a.requests,['/test/uno','/test/dos'])
  a.fire('waiting')
  p.pause()
  tick()
  assert.equal(a.requests.length,2)
  assert.equal(p.playing,false)
})
test('Si el navegador pide otro gesto, el botón queda habilitado sin reintentos automáticos',async t=>{
  const {a,p,tick}=setup(t)
  const play=a.play.bind(a)
  a.play=()=>Promise.reject(new DOMException('gesture','NotAllowedError'))
  await p.start(['uno'])
  tick(60000)
  assert.equal(p.playing,false)
  assert.equal(p.status,'blocked')
  a.play=play
  p.toggle()
  assert.equal(a.requests.length,1)
  a.running()
  assert.ok(p.playing)
  assert.equal(p.status,'')
})
test('Una copia local ausente puede usar la ruta autenticada solo si la pista ya existe en la nube',async t=>{
  const {a,p}=setup(t)
  p.lookup=id=>({id,cloud:id==='m123-abc'})
  a.play=async()=>a.requests.push(a.src)
  await p.start(['m123-abc'])
  await p.start(['m124-abc'])
  assert.deepEqual(a.requests,['/api/tracks/m123-abc/audio'])
  assert.equal(p.status,'error')
})
test('Al transferir a otra pestaña el temporizador no puede recuperar el foco. Una búsqueda sin datos tampoco cuenta como audio',t=>{
  const {a,tick}=setup(t)
  let restarted=0,failed=0,owns=true
  const watch=streamWatch(a,{canRetry:()=>owns,retry:()=>restarted++,failed:()=>failed++,state:()=>{}})
  a.paused=false
  watch.begin()
  a.currentTime=24
  a.readyState=1
  a.seeking=true
  owns=false
  tick()
  assert.equal(restarted,0)
  assert.equal(failed,1)
  watch.begin()
  watch.stop()
  owns=true
  tick()
  assert.equal(restarted,0)
  assert.equal(failed,1)
})

test('Un búfer agotado sin eventos se detecta sin recargar una pista que avanza ni una pausada',t=>{
  const {a,p,tick}=setup(t)
  p.start(['uno'])
  a.running(15)
  a.readyState=2
  a.currentTime=23
  tick()
  assert.equal(a.requests.length,1)
  tick()
  assert.equal(a.requests.length,2)
  assert.equal(p.elapsed,23)
  a.running(25)
  a.readyState=1
  p.pause()
  tick(60000)
  assert.equal(a.requests.length,2)
})
