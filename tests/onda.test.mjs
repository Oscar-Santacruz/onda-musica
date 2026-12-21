import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { tags, parseTag, fingerprint } from '../public/library.js'
import { samples } from '../public/samples.js'
import { Player } from '../public/player.js'

const chars=str=>[...Buffer.from(str,'ascii')]
const audio=(data,name='archivo.mp3')=>new File([data],name,{type:'audio/mpeg'})
const frame=(id,data,v=3)=>[...chars(id),...(v===2?[0,0,data.length]:[0,0,0,data.length,0,0]),...data]
const tag=(v,data)=>Uint8Array.from([...chars('ID3'),v,0,0,0,0,0,data.length,...data])

test('Las muestras tienen audio, portadas y metadatos que coinciden con el catálogo',{skip:!samples.length},async()=>{
  for(const t of samples){
    const bytes=await readFile(new URL('../public/'+t.url,import.meta.url))
    const pic=await readFile(new URL('../public/'+t.cover,import.meta.url))
    assert.ok(bytes.length>1000000&&pic.length>10000)
    const {title,album,artist}=t
    assert.deepEqual(await tags(audio(bytes)),{title,artist,album})
  }
})
test('Reconoce ID3v1, caracteres latinos y espacios de relleno',async()=>{
  const data=Buffer.alloc(128,32)
  data.write('TAGÉpoca',0,'latin1')
  data.write('Vía',33,'latin1')
  data.write('Año',63,'latin1')
  assert.deepEqual(await tags(audio(data)),{title:'Época',artist:'Vía',album:'Año'})
})
test('Soporta ID3v2.2, ID3v2.3 UTF-16 e ID3v2.4 UTF-8',()=>{
  const text='Canción'
  assert.equal(parseTag(tag(2,frame('TT2',[0,...Buffer.from(text,'latin1')],2))).title,text)
  assert.equal(parseTag(tag(3,frame('TIT2',[1,255,254,...Buffer.from(text,'utf16le')]))).title,text)
  assert.equal(parseTag(tag(4,frame('TPE1',[3,...Buffer.from(text)],4))).artist,text)
})
test('Extrae la portada frontal y tolera etiquetas truncadas',async()=>{
  const jpg=[255,216,255,224,12,14,255,217]
  const raw=tag(3,frame('APIC',[0,...chars('image/jpeg'),0,3,0,...jpg]))
  const {image}=parseTag(raw)
  assert.equal(image.kind,3)
  assert.deepEqual([...new Uint8Array(await image.blob.arrayBuffer())],jpg)
  assert.deepEqual(parseTag(raw.subarray(0,22)),{})
})
test('Usa el nombre del archivo cuando no hay etiquetas y deduplica por contenido',async()=>{
  const one=audio('canción','02. Artista - Título.mp3')
  assert.deepEqual(await tags(one),{artist:'Artista',title:'Título',album:'Sin álbum'})
  assert.equal(await fingerprint(one),await fingerprint(audio('canción','otro.mp3')))
  assert.notEqual(await fingerprint(one),await fingerprint(audio('cantión')))
})

class FakeAudio extends EventTarget{
  paused=true
  ended=false
  readyState=0
  duration=120
  currentTime=0
  load(){this.currentTime=0;this.readyState=0}
  removeAttribute(){this.src=null}
  pause(){this.paused=true;this.dispatchEvent(new Event('pause'))}
  play(){
    this.ended=false;this.paused=false
    if(!this.readyState){this.readyState=1;this.dispatchEvent(new Event('loadedmetadata'))}
    this.dispatchEvent(new Event('playing'))
    return Promise.resolve()
  }
  finish(){this.paused=true;this.ended=true;this.dispatchEvent(new Event('ended'))}
}
const ids=['a','b','c']
function createPlayer(){
  globalThis.addEventListener=()=>{}
  globalThis.document=new EventTarget()
  globalThis.localStorage={setItem(k,v){this[k]=v},getItem(k){return this[k]}}
  const p=new Player(new FakeAudio(),id=>id&&{id,url:id+'.mp3',duration:120},()=>{})
  p.restore(ids)
  return p
}
test('La pista actual se conserva al activar y desactivar el orden aleatorio',()=>{
  const p=createPlayer()
  p.start(ids,'b')
  p.toggleShuffle()
  assert.equal(p.id,'b')
  assert.deepEqual([...p.queue].sort(),ids)
  p.toggleShuffle()
  assert.deepEqual(p.queue,ids)
  assert.equal(p.id,'b')
  p.enqueue('a',true)
  assert.deepEqual(p.queue,['a','b','a','c'])
  p.remove(2)
  assert.deepEqual(p.queue,ids)
  p.clearQueue()
  assert.deepEqual(p.queue,['a','b'])
})
test('Avanza, repite una canción o la cola y se detiene al terminar',()=>{
  const p=createPlayer()
  p.start(ids)
  p.audio.finish()
  assert.equal(p.id,'b')
  p.repeat=2
  p.audio.finish()
  assert.equal(p.id,'b')
  p.repeat=1
  p.next()
  p.audio.finish()
  assert.equal(p.id,'a')
  assert.ok(p.playing)
  p.repeat=0
  p.jump(2)
  p.audio.finish()
  assert.equal(p.playing,false)
  assert.equal(p.id,'a')
})
test('Conserva la posición antes de cargar el audio y quita los temas eliminados',()=>{
  const p=createPlayer()
  p.seek(32);p.play()
  assert.equal(p.audio.currentTime,32)
  p.previous()
  assert.equal(p.audio.currentTime,0)
  p.reconcile(['b','c'])
  assert.equal(p.id,'b')
  assert.deepEqual(p.base,['b','c'])
  p.reconcile([])
  assert.equal(p.playing,false)
})
