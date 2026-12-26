import {test} from 'node:test'
import assert from 'node:assert/strict'
import {playlistID,accountList,validListID,urlsFor,LinkedLists} from '../public/youtube.js'
import {Cloud} from '../public/cloud.js'
import {changeYouTube,applyChanges} from '../worker/music.mjs'

const id='PLC77007E23FF423C6'
const link='https://music.youtube.com/playlist?list='+id
test('Enlaces móviles de playlists, álbumes, mixes y videos que incluyen la lista',()=>{
  for(const href of [link,link+'&si=tracking',link+'#share',link.trim().slice(8),
    'https://m.youtube.com/watch?list='+id+'&v=abcdefghijk',
    'https://www.youtube.com/playlist/?feature=share&list='+id,
    'https://youtu.be/abcdefghijk?si=abc&list='+id,
    'https://youtube.com/watch?v=abcdefghijk&list='+id+'&index=1']){
    assert.equal(playlistID('  '+href+'\n'),id,href)
  }
  for(const key of ['OLAK5uy_klnQ-J3XTVbq_i2yWTrZ','RDAMVM12345678901','PL1234_x-912345','LM','WL','LL']){
    assert.equal(playlistID('https://music.youtube.com/playlist?list='+key),key)
    assert.ok(changeYouTube([],{type:'add',id:key,name:'Canciones'}))
  }
  assert.ok(accountList('LM'))
  assert.ok(!accountList(id))
})
test('El enlace compartido no puede introducir otro origen, scripts ni claves adicionales',()=>{
  for(const bad of ['','https://music.youtube.com/watch?v=b6a8ca4k6dD','playlist?list='+id,
    'https://music.youtube.com.ejemplo.com/playlist?list='+id,
    'https://evil.example@music.youtube.com/playlist?list='+id,'https://youtube.com:999/playlist?list='+id,
    'https://www.youtube.com/shorts/123','https://music.youtube.com/playlist?list=%%',
    'https://music.youtube.com/playlist?list='+id+'%26auto=1',link+'&list='+id,link+'%22',link+' more','javascript:alert(1)','https://music.youtube.com/channel?list='+id]){
    assert.equal(playlistID(bad),'',bad)
  }
  assert.throws(()=>urlsFor('evil&autoplay=1','https://onda.test'))
  assert.equal(validListID({id}),false)
  const urls=urlsFor(playlistID(link+'&si=private&v=song&index=3'),'https://onda.test')
  assert.equal(urls.canonical,link)
  const target=new URL(urls.embed)
  assert.equal(target.origin,'https://www.youtube.com')
  assert.equal(target.pathname,'/embed')
  assert.deepEqual(Object.fromEntries(target.searchParams),{listType:'playlist',list:id,playsinline:'1',hl:'es',origin:'https://onda.test'})
})
test('Guardar, duplicar, cambiar el nombre y quitar solo la referencia',()=>{
  const action={type:'add',id,name:'  Gym '}
  const {youtube}=changeYouTube([],action)
  assert.deepEqual(youtube,[{id,name:'Gym'}])
  assert.deepEqual(changeYouTube(youtube,{...action,name:'Otra'}),{youtube,duplicate:true})
  for(const a of [{type:'rename',id,name:' '},{...action,name:'x'.repeat(81)},{...action,id:'ab&iframe=1234'},null,{...action,type:'not-a-verb'}])assert.equal(changeYouTube(youtube,a),null)
  assert.deepEqual(changeYouTube(youtube,{type:'rename',id,name:'Auto'}).youtube,[{id,name:'Auto'}])
  assert.deepEqual(changeYouTube(youtube,{type:'remove',id}).youtube,[])
  const next=applyChanges({youtube,favs:[],lists:[]},[{type:'favorite',on:true,id:'m123'}],new Set(['m123']))
  assert.deepEqual(next.youtube,youtube)
  assert.deepEqual(next.favs,['m123'])
})
test('Copia en el dispositivo y recuperación al reabrir, sin duplicados en la misma cuenta',async()=>{
  const store={getItem(k){return this[k]},setItem(k,v){this[k]=v}}
  const offline={youtube:[],linkPlaylist(){throw Error('sin conexión')}}
  const a=new LinkedLists(offline,store)
  await assert.rejects(a.change('add',id,'Nombre'))
  assert.equal(a.items.length,0)
  await a.change('add',id,'Nombre',true)
  await a.change('add',id,'Nuevo',true)
  assert.equal(a.items[0].name,'Nombre')
  await a.change('rename',id,'Bici',true)
  const b=new LinkedLists(offline,store)
  assert.deepEqual(b.items,[{id,name:'Bici',local:true}])
  offline.linkPlaylist=async function(type,id,name){this.youtube=[{id,name}];return {youtube:this.youtube}}
  await b.change('add',id,'Bici')
  assert.deepEqual(b.items,[{id,name:'Bici'}])
  assert.equal(new LinkedLists({youtube:[]},store).items.length,0)
})
test('Una lectura anterior a la escritura no pisa la playlist nueva',async()=>{
  const original=globalThis.fetch
  try{
    let finish
    globalThis.fetch=async path=>path==='/api/library'?new Promise(r=>finish=r):Response.json({youtube:[{id,name:'Ruta'}]})
    const cloud=new Cloud({favs:[],lists:[]},()=>{})
    const loading=cloud.pull()
    await new Promise(r=>setImmediate(r))
    await cloud.linkPlaylist('add',id,'Ruta')
    finish(Response.json({revision:'anterior',tracks:[],favs:[],lists:[],youtube:[]}))
    assert.equal(await loading,false)
    assert.deepEqual(cloud.youtube,[{id,name:'Ruta'}])
  }finally{globalThis.fetch=original}
})
