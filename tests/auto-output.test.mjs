import test from 'node:test'
import assert from 'node:assert/strict'
import {deviceControls,browserName} from '../public/devices.js'

const peer=label=>({id:crypto.randomUUID(),label,updated:Date.now(),state:{
  track:'o1',title:'Canción 1',position:7,duration:173,playing:true,volume:.9,next:['o2']
}})

// Real routing and acknowledgement code. Keep the media session, network and
// browser lifecycle local to this fixture so this test never plays a file.
function session(t,peer){
  const events={},requests=[],started=[],messages=[]
  const element=()=>({classList:{toggle(){}},setAttribute(){}})
  const button=element(),bar=element(),register=(name,fn)=>events[name]=fn
  const server={devices:peer?[peer]:[],scan:null,offline:false}
  const props=['document','addEventListener','fetch','localStorage','sessionStorage']
  const original=props.map(k=>Object.getOwnPropertyDescriptor(globalThis,k))
  Object.assign(globalThis,{
    document:{body:element(),hidden:false,querySelector:k=>k==='#devices'?button:bar,addEventListener:register},
    addEventListener:register,localStorage:{getItem:()=>null},sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    fetch:async(path,init)=>{
      assert.equal(path,'/api/devices')
      if(server.offline)throw new TypeError('sin datos')
      const b=init.body?JSON.parse(init.body):{action:'list'}
      requests.push(b)
      if(b.action==='list')return server.scan||Response.json({devices:server.devices})
      if(b.action==='route')return Response.json(peer?{target:peer}:{receiver:{id:'first',secret:'test',label:b.label}})
      if(b.action==='join')return Response.json({id:'here',secret:'test',label:b.label})
      if(b.action==='send'){
        assert.equal(b.id,peer.id)
        if(b.op==='start')peer.state.track=b.track
        peer.state.playing=b.op!=='pause'
        peer.ack=b.requestId;peer.result='ok'
      }
      return Response.json({ok:true})
    }
  })
  t.after(()=>{
    events.pagehide()
    props.forEach((k,i)=>original[i]?Object.defineProperty(globalThis,k,original[i]):delete globalThis[k])
  })
  const local={playing:false,queue:['o1','o2'],pos:0,start:(ids,id)=>started.push(id),play:()=>started.push('play')}
  const controls=deviceControls({player:local,canSend:()=>true,get:id=>({id,title:id}),esc:String,
    icon:()=>'',toast:m=>messages.push(m),change(){},notify(){},dialog:{open:false}})
  return {controls,requests,started,bar,server,messages}
}
for(const name of ['iPhone','PC Windows']){
  test('Control automático, pausa y reanudación en '+name+' sin encender el equipo de control',async t=>{
    const {controls,started,bar,requests,server}=session(t,peer(name))
    await controls.restore()
    assert.equal(controls.active,true)
    assert.ok(bar.innerHTML.includes('Sonando en '+name))
    const p=controls.player
    assert.equal(await p.start(['o1','o2'],'o2'),true)
    assert.equal(p.id,'o2')
    assert.equal(await p.toggle(),true)
    assert.ok(bar.innerHTML.includes('En pausa en '+name))
    assert.equal(await p.play(),true)
    assert.deepEqual(requests.filter(b=>b.action==='send').map(b=>b.op),['start','pause','play'])
    server.devices=[]
    await controls.restore()
    assert.ok(bar.innerHTML.includes('Sin conexión'))
    assert.equal(await p.start(['o1'],'o1'),false)
    assert.deepEqual(started,[])
  })
}
test('Un clic antes de terminar la búsqueda respeta la salida activa aunque la lista vieja llegue tarde',async t=>{
  const {controls,started,server,requests}=session(t,peer('iPhone'))
  let release
  server.scan=new Promise(r=>{release=r})
  const scan=controls.restore()
  const action=controls.player.start(['o2'],'o2')
  await new Promise(resolve=>setImmediate(resolve))
  server.scan=null
  release(Response.json({devices:[]}))
  await scan
  assert.ok(requests.some(b=>b.action==='route'))
  assert.equal(await action,true)
  assert.equal(controls.player.name,'iPhone')
  assert.deepEqual(started,[])
})
test('Si la red falla antes de elegir salida, el controlador queda en silencio',async t=>{
  const {controls,started,server,messages}=session(t)
  server.offline=true
  await controls.restore()
  assert.equal(await controls.player.start(['o1'],'o1'),false)
  assert.deepEqual(started,[])
  assert.ok(messages.at(-1).includes('confirmar'))
})
test('Un segundo toque durante la reserva permite reintentar play de forma síncrona',async t=>{
  const {controls,started,requests}=session(t)
  await controls.restore()
  await controls.player.start(['o1'],'o1')
  controls.player.play()
  assert.deepEqual(started,['o1','play'])
  assert.equal(requests.filter(b=>b.action==='route').length,1)
})

test('Conectar usa nombres cortos del navegador sin publicar el identificador de usuario',()=>{
  for(const [agent,name] of [['Chrome/100.1 Safari/1 Edg/99','Edge'],['Safari/17','Safari'],
    ['Chrome/106.2','Chrome'],['FxiOS/10','Firefox'],['Unidentified 701','']]){
    assert.equal(browserName(agent),name)
  }
})
test('Un navegador inactivo queda disponible sin iniciar, reservar ni transferir audio',async t=>{
  const {controls,requests,started}=session(t)
  await controls.restore()
  await new Promise(resolve=>setTimeout(resolve,510))
  assert.equal(requests.filter(b=>b.action==='join').length,1)
  assert.ok(requests.some(b=>b.action==='pulse'&&b.state.playing===false))
  assert.equal(requests.some(b=>['route','send'].includes(b.action)),false)
  assert.equal(controls.active,false)
  assert.deepEqual(started,[])
})
test('El minirreproductor continúa buscando la salida aunque se oculte la pestaña principal',async t=>{
  const {controls,started,server,requests}=session(t)
  document.hidden=true
  await controls.restore()
  assert.equal(requests.length,0)
  server.devices=[peer('iPhone')]
  controls.setMini(true)
  await new Promise(r=>setImmediate(r))
  assert.equal(controls.player.name,'iPhone')
  controls.setMini(false)
  assert.deepEqual(started,[])
})
