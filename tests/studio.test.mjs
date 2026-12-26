import {test} from 'node:test'
import assert from 'node:assert/strict'
import {intent,interpret,curate,preference,train,pool} from '../public/curator.js'
import {safeTracks,inviteQR,playerQR} from '../public/party.js'
import {catalog} from '../public/discover.js'

const songs=catalog([
  ['Fiesta Funk','DJ Guuga'],['Funk Mix','Otro'],['Salsa','El grupo'],['A la playa','Bad Bunny'],['Jazz acústico','Estudio'],['Track 82','X'],['Psytrance','Dance'],['Afro House','Ritmo']
].map(([title,artist],i)=>({id:'o'+i,title,artist,duration:180})))
const library=pool(songs)
test('El DJ interpreta el ambiente, las exclusiones y la duración en castellano',()=>{
  for(const [s,label] of [['para estudiar y trabajar','Enfoque'],['quiero correr','Entrenar'],['para bailar en una fiesta','Fiesta'],['para manejar por la ruta','Ruta'],['relajarme','Relax'],['cena romántica','Romántico']])assert.equal(intent(s).label,label)
  assert.equal(interpret('1,5 horas de funk').minutes,90)
  assert.equal(interpret('media hora de cumbia').minutes,30)
  const {tracks,seconds}=curate(library,{prompt:'6 minutos de funk para bailar sin Bad Bunny',random:()=>0})
  assert.equal(seconds,360)
  assert.deepEqual(tracks.map(t=>t.id).sort(),['o0','o1'])
  assert.ok(!curate(library,{prompt:'1 hora de fiesta sin Bad Bunny'}).tracks.find(t=>t.artist==='Bad Bunny'))
  assert.equal(curate(library,{prompt:'3 minutos de música para programar'}).tracks[0].id,'o4')
})
test('Aprendizaje por evaluación individual y emisora por canción sin repetición',()=>{
  const model={},seed=songs[0],like=songs[1]
  const start=preference(like,model)
  train(seed,true,model)
  assert.ok(preference(like,model)>start)
  train(seed,false,model);train(seed,false,model)
  assert.ok(preference(seed,model)<start)
  const result=curate(library,{seed,omit:['o7'],random:()=>0})
  assert.equal(result.tracks[0].id,like.id)
  assert.equal(result.tracks.length,library.length-2)
  assert.ok(!result.tracks.some(t=>t.id==='o7'||t.id===seed.id))
  assert.equal(new Set(result.tracks.map(t=>t.id)).size,result.tracks.length)
})
test('El QR del reproductor respeta la instancia, omite parámetros y no anuncia localhost',()=>{
  const qr=playerQR('https://musica.example/')
  assert.match(qr,/Código QR para abrir Música/)
  assert.equal(qr,playerQR('https://musica.example/?lista=abc#sesion'))
  assert.notEqual(qr,playerQR('https://otra.example/'))
  assert.equal(playerQR('http://localhost:5173/'),'')
  assert.equal(playerQR('https://127.0.0.1:5173/'),'')
})
test('La Jam excluye nombres sin identificar y datos de contacto. El QR se genera en local',()=>{
  assert.equal(safeTracks([...songs,{title:'Pedidos 0981 555 444'},{title:'Sitio',artist:'www.abc.site'}]).length,7)
  const svg=inviteQR('https://musica.example/?jam='+crypto.randomUUID())
  assert.match(svg,/shape-rendering="crispEdges"/)
  assert.ok(!svg.includes('<script')&&!svg.includes('href='))
})
test('Las colas, bibliotecas y modelos de dos cuentas se guardan en espacios distintos',async()=>{
  const account=async profile=>{
    globalThis.document={body:{dataset:{profile}}}
    return import('../public/account.js?session='+profile)
  }
  const a=await account('one'),b=await account('two'),guest=await account('guest')
  for(const key of ['onda-local','onda-library','onda-youtube-local','onda-changes','onda-player','music-taste-1','music-receiver']){
    assert.equal(new Set([a.scoped(key),b.scoped(key),guest.scoped(key)]).size,3)
  }
  delete globalThis.document
})
