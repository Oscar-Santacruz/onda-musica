import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tags,insertTrack,fingerprint} from '../public/library.js?v=25'
import {importFolder} from '../public/batch.js'

function mp3(name,title='',artist='',album=''){
  const data=Buffer.alloc(128,32)
  data.write('TAG'+title,0,'latin1')
  data.write(artist,33,'latin1')
  data.write(album,63,'latin1')
  return new File([data],name,{type:'audio/mpeg'})
}

test('Se recuperan los nombres de un MP3 con publicidad, sin modificar los bytes',async()=>{
  const ad='Publicidad musical Vol 1'
  const file=mp3('001 - Grupo - El viaje.mp3',ad,ad,ad)
  const id=await fingerprint(file)
  assert.deepEqual(await tags(file),{title:'El viaje',artist:'Grupo',album:'Sin álbum'})
  assert.equal(await fingerprint(file),id)
})
test('Un título claro alcanza aunque falte el artista; se conserva el álbum útil',async()=>{
  assert.deepEqual(await tags(mp3('02. El viaje.mp3','Track 02','ID - ID','El sur')),
    {title:'El viaje',artist:'Artista desconocido',album:'El sur'})
})
test('Se descarta un marcador repetido sin perder el nombre real del archivo',async()=>{
  assert.deepEqual(await tags(mp3('Dúo – El viaje.mp3','Track 01 - Track 01','Track 01','Track 01')),
    {title:'El viaje',artist:'Dúo',album:'Sin álbum'})
})
test('No se confunden artistas o títulos con números con un índice de pista',async()=>{
  assert.deepEqual(await tags(mp3('24 Horas - 505.mp3','505','24 Horas','1984')),
    {title:'505',artist:'24 Horas',album:'1984'})
  assert.equal((await tags(mp3('24 Horas - Luna.mp3'))).artist,'24 Horas')
})
test('Un marcador de idioma inglés no prevalece sobre un título claro',async()=>{
  assert.equal((await tags(mp3('Lo que soy.mp3','Unknown title'))).title,'Lo que soy')
})
test('Las etiquetas válidas tienen prioridad ante un nombre informal, acentos, DJ y feat.',async()=>{
  for(const name of ['temp.mp3','DJ Sol - El viaje (Remix).mp3','DJ_Sol - EL VIAJE.mp3','DJ Sol - El viaje (DJ Río Remix).mp3']){
    assert.deepEqual(await tags(mp3(name,'El viaje feat. Alba','DJ Sól','El sur')),
      {title:'El viaje feat. Alba',artist:'DJ Sól',album:'El sur'})
  }
})
test('No se inventa el artista a partir de un archivo que nombra otra canción',async()=>{
  assert.equal((await tags(mp3('Grupo - Otra canción.mp3','El viaje'))).artist,'Artista desconocido')
})
test('Dos títulos distintos del mismo artista se mandan a revisión',async()=>{
  await assert.rejects(tags(mp3('Grupo - El viaje.mp3','La luna','Grupo')),/no coincide/i)
})
test('No se toma el título de un archivo que nombra otro artista cuando falta la etiqueta de título',async()=>{
  await assert.rejects(tags(mp3('Grupo - El viaje.mp3','Track 01','Otro artista')),/artista.*no coincide/i)
})
test('Los nombres genéricos sin resolver indican cómo corregir el archivo',async()=>{
  for(const name of ['Track 01.mp3','ID - ID.mp3','01 - Pista 2.mp3','001.mp3']){
    await assert.rejects(tags(mp3(name,'Track 01')),/Artista - Título\.mp3/)
  }
})
test('Un compilado numerado sin título ni artista confiable se manda a revisión',async()=>{
  const ad='Publicidad musical'
  await assert.rejects(tags(mp3('Selección Top (10).mp3',ad,ad,ad)),/Artista - Título\.mp3/)
  await assert.rejects(tags(mp3('Otra lista (2).mp3')),/Artista - Título\.mp3/)
  assert.equal((await tags(mp3('Selección Top (10).mp3','Luna'))).title,'Luna')
  assert.equal((await tags(mp3('Grupo - Tema (2).mp3'))).artist,'Grupo')
  assert.equal((await tags(mp3('Tema (2).mp3','','Grupo'))).artist,'Grupo')
})

test('Sincronizar una copia local ambigua no llama a la API y sugiere editarla',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('No debe llamar a la API')})
  const file=mp3('Pista 01.mp3')
  const localTrack={id:'ambigua',title:'Pista 01',artist:'ID',duration:40,size:file.size}
  await insertTrack(localTrack,file)
  const result=await importFolder([{localTrack,title:localTrack.title,size:file.size}],[],()=>{},()=>false)
  assert.match(result.errors[0],/Editar información/)
  assert.equal(fetch.mock.callCount(),0)
})

test('Un lote filtra lo ambiguo y conserva los MP3 aptos, su ID, los bytes y la portada válida',async t=>{
  const file=mp3('001 - Grupo - El viaje.mp3','Track 01','ID')
  const id=await fingerprint(file)
  const localTrack={id:'local',title:'Luna',artist:'Publicidad musical',album:'Luz',duration:50,
    size:file.size,cover:'data:image/jpeg;base64,QUJD'}
  const valid={...localTrack,id:'valida',artist:'El Dúo',genre:'Jazz'}
  for(const track of [localTrack,valid])await insertTrack(track,file)
  const stored=[localTrack,valid].map(localTrack=>({localTrack,size:file.size,title:localTrack.title}))
  const prev=globalThis.Audio
  globalThis.Audio=class{
    duration=50
    set src(value){queueMicrotask(()=>this.onloadedmetadata())}
    removeAttribute(){}
    load(){}
  }
  t.after(()=>{globalThis.Audio=prev})
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({inserted:[id,'local','valida'],duplicates:[],rejected:[]}))
  const zip={size:file.size,name:file.name,extract:async()=>file}
  const result=await importFolder([zip,mp3('ID - ID.mp3'),file,...stored],[],()=>{},()=>false)
  assert.deepEqual([result.inserted,result.invalid,result.duplicates,result.unprocessed],[3,1,1,0])
  assert.match(result.errors[0],/Artista - Título\.mp3/)
  const data=Buffer.from(await fetch.mock.calls[0].arguments[1].body.arrayBuffer())
  const end=4+data.readUInt32BE()
  const {tracks}=JSON.parse(data.subarray(4,end))
  assert.equal(tracks[2].genre,'Jazz')
  assert.deepEqual(tracks.map(x=>[x.id,x.artist,x.title,x.cover]),[
    [id,'Grupo','El viaje',null],['local','Artista desconocido','Luna',null],['valida','El Dúo','Luna','QUJD']])
  const bytes=Buffer.from(await file.arrayBuffer())
  assert.deepEqual(data.subarray(end),Buffer.concat([bytes,bytes,bytes]))
})
