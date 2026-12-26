import test from 'node:test'
import assert from 'node:assert/strict'
import {playbackFocus,followAudio,followYouTube} from '../public/playback-focus.js'
import {danceClip,danceStyle,dancePreview} from '../public/puppies.js'
import sharp from 'sharp'

// Deliberately queue messages to test delayed delivery, reordering and ties.
function device({channels=true,storage=true}={}){
  const tabs=[],ports=[],queue=[],stored=new Map(),writes=[]
  function tab(id){
    const win=new EventTarget()
    tabs.push(win)
    win.document=new EventTarget()
    win.crypto={randomUUID:()=>id}
    win.clearTimeout=win.setTimeout=()=>{}
    if(storage)win.localStorage={
      getItem:k=>stored.get(k)||null,
      setItem(k,v){
        stored.set(k,v);writes.push(JSON.parse(v))
        for(const peer of tabs)if(peer!==win)queue.push(()=>peer.dispatchEvent(Object.assign(new Event('storage'),{key:k,newValue:v})))
      }
    }
    if(channels)win.BroadcastChannel=class{
      constructor(name){this.name=name;ports.push(this)}
      postMessage(data){for(const peer of ports)if(peer!==this&&peer.name===this.name)queue.push(()=>peer.onmessage?.({data}))}
      close(){this.onmessage=null}
    }
    const lost=[]
    const audio=new EventTarget()
    Object.assign(audio,{paused:true,ended:false,currentTime:0,pause(){this.paused=true;this.dispatchEvent(new Event('pause'))}})
    const focus=playbackFocus(kind=>{lost.push(kind);if(kind==='audio')audio.pause()},win)
    followAudio(audio,focus)
    const play=()=>{
      focus.arm('audio')
      audio.paused=false
      audio.dispatchEvent(new Event('playing'))
    }
    return {win,audio,focus,lost,play}
  }
  return {tab,writes,skip(){queue.length=0},drain(reverse=false){if(reverse)queue.reverse();while(queue.length)queue.shift()()}}
}
for(const options of [{},{channels:false},{storage:false}]){
  test('Play toma el control, abrir otra pestaña o pausar no roba el audio · '+JSON.stringify(options),()=>{
    const d=device(options),a=d.tab('uno')
    a.play();a.audio.currentTime=29.2
    const b=d.tab('dos'),c=d.tab('tres')
    d.drain()
    assert.equal(a.audio.paused,false)
    b.focus.arm('audio');b.audio.dispatchEvent(new Event('play'));b.audio.dispatchEvent(new Event('error'))
    d.drain()
    assert.equal(a.audio.paused,false)
    b.play();d.drain(true)
    assert.equal(a.audio.paused,true);assert.equal(a.audio.currentTime,29.2)
    assert.equal(b.audio.paused,false)
    assert.deepEqual(a.lost,['audio'])
    assert.equal(a.focus.superseded,true)
    assert.deepEqual(c.lost,[])
    b.audio.pause();d.drain()
    assert.equal(a.audio.paused,true)
    a.play();d.drain()
    assert.equal(a.focus.superseded,false)
    assert.equal(a.audio.currentTime,29.2)
    assert.equal(a.focus.owns('audio'),true)
    assert.equal(b.focus.owns('audio'),false)
    for(const m of d.writes)assert.deepEqual(Object.keys(m).sort(),['at','tab'])
  })
}
test('Arranques simultáneos y mensajes tardíos convergen aunque la hora sea idéntica',t=>{
  t.mock.method(Date,'now',()=>1797660000000)
  for(const storage of [false,true]){
    const d=device({storage}),a=d.tab('a'),b=d.tab('b'),c=d.tab('c')
    a.play();b.play();c.play();d.drain(true)
    assert.deepEqual([a,b,c].map(tab=>tab.audio.paused),[true,true,false])
    a.play();d.drain()
    assert.deepEqual([a,b,c].map(tab=>tab.audio.paused),[false,true,true])
    c.audio.dispatchEvent(new Event('playing'));d.drain()
    assert.equal(a.audio.paused,false)
  }
})
test('La pestaña suspendida cede al volver y la otra computadora sigue sonando',()=>{
  const phone=device(),pc=device(),a=phone.tab('a'),b=phone.tab('b'),c=pc.tab('a')
  a.play();c.play();phone.drain()
  b.play();phone.skip()
  a.win.dispatchEvent(new Event('pageshow'))
  assert.equal(a.audio.paused,true)
  assert.equal(a.focus.owns('audio'),false)
  assert.equal(c.audio.paused,false)
  assert.equal(b.audio.paused,false)
})
test('Preparar la mesa no interrumpe, el arranque sí, y un nuevo play detiene la mezcla o la carga',()=>{
  const d=device(),a=d.tab('a'),b=d.tab('b')
  a.play();d.drain();b.focus.arm('mix');d.drain()
  assert.equal(a.audio.paused,false)
  b.focus.claim('mix');d.drain()
  assert.equal(a.audio.paused,true)
  a.play();d.drain()
  assert.deepEqual(b.lost,['mix'])
  b.focus.arm('audio');a.play();d.drain()
  assert.deepEqual(b.lost,['mix','audio'])
})
test('El marco de YouTube debe coincidir en ventana y origen para reclamar el audio',()=>{
  const d=device(),a=d.tab('a'),b=d.tab('b'),messages=[]
  const frame=new EventTarget()
  Object.assign(frame,{id:'yt',isConnected:true,contentWindow:{postMessage:(data,target)=>messages.push([JSON.parse(data).func,target])}})
  const origin='https://www.youtube.com',api=followYouTube(frame,b.focus,b.win)
  const emit=(source,from,info)=>b.win.dispatchEvent(Object.assign(new Event('message'),{origin:from,source,data:JSON.stringify({event:'onStateChange',info})}))
  a.play();d.drain()
  emit({},origin,1);emit(frame.contentWindow,'https://otro.test',1);d.drain()
  assert.equal(a.audio.paused,false)
  emit(frame.contentWindow,origin,1);d.drain()
  assert.equal(a.audio.paused,true)
  a.play();d.drain()
  assert.deepEqual(b.lost,['youtube'])
  api.pause();assert.deepEqual(messages.at(-1),['pauseVideo',origin])
  api.close()
  emit(frame.contentWindow,origin,1);d.drain()
  assert.equal(a.audio.paused,false)
})
test('Los tres bailes alternan por aparición, conservan duración y se pueden fijar u ocultar',async()=>{
  const names=dancePreview('rotate')
  assert.equal(danceStyle('puppy'),'rotate')
  assert.equal(danceStyle('constructor'),'rotate')
  assert.deepEqual([0,1,2,3].map(i=>danceClip(i)),[...names,names[0]])
  assert.deepEqual([0,1,2,3,6].map(i=>danceClip(i,'rotate','sometimes')),[names[0],'','',names[1],names[2]])
  assert.equal(danceClip(3,'rotate','off'),'')
  assert.equal(danceClip(-1),'')
  assert.equal(danceClip(10,'brazil'),names[2])
  assert.notEqual(danceClip(0,'cartoon'),danceClip(1,'cartoon'))
  for(const [i,src] of names.entries()){
    const path='public'+src
    const m=await sharp(path,{animated:true}).metadata()
    assert.deepEqual([m.pages,m.loop],[[206,11,48][i],0])
    assert.equal(m.delay.reduce((s,n)=>s+n,0),[10300,1100,2400][i])
    const frame=page=>sharp(path,{page}).raw().toBuffer()
    assert.notDeepEqual(await frame(0),await frame(5))
  }
})
