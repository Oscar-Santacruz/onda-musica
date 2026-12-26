import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mediaIDs,mediaKey,isVideo,urlsFor,videoTitle,LinkedLists,validLink} from '../public/youtube.js'
import {searchMusic,matchesLink} from '../public/search.js'
import {changeYouTube} from '../worker/music.mjs'

const v='T_FkEw27XJ0',key='v:'+v,list='PLabcdef1234',origin='https://music.test'
const music='https://music.youtube.com/watch?v='+v
const youtube='https://www.youtube.com/watch?v='+v
test('Reconoce videos compartidos, canciones, Shorts y transmisiones en el celular',()=>{
  for(const url of [music,youtube,'m.youtube.com/watch?v='+v,'https://youtu.be/'+v,'youtube.com/shorts/'+v+'/',
    'www.youtube.com/embed/'+v,'youtube.com/live/'+v,'https://youtu.be/'+v+'?si=private&t=10#fragment']){
    assert.deepEqual(mediaIDs(url),{video:key},url)
    assert.ok(isVideo(mediaKey(url)))
  }
  assert.equal(isVideo(v),false)
  assert.equal(validLink(key),true)
  assert.equal(mediaKey('www.youtube.com/embed/videoseries?list='+list),list)
})
test('Permite elegir entre un video y su playlist sin mezclar los dos',()=>{
  for(const url of [music+'&list='+list,'https://youtu.be/'+v+'?list='+list,'https://youtube.com/watch?list='+list+'&v='+v]){
    assert.deepEqual(mediaIDs(url),{video:key,playlist:list})
    assert.equal(mediaKey(url),key)
    assert.equal(mediaKey(url,'playlist'),list)
  }
  assert.deepEqual(mediaIDs('https://music.youtube.com/playlist?list='+list+'&v='+v),{playlist:list})
  assert.equal(mediaKey('music.youtube.com/playlist?list=LM'),'LM')
})
test('No carga URLs arbitrarias, parámetros del enlace, credenciales ni IDs ambiguos',()=>{
  for(const url of ['https://youtube.com.example/watch?v='+v,'https://x@yOuTube.com/watch?v='+v,
    'https://not.test/?q='+youtube,'file://youtube.com/watch?v='+v, 'javascript:alert(1)',
    'https://music.youtube.com:123/watch?v='+v,'https://youtu.be/a',youtube+'&v='+v,
    youtube+'%26list=LM','https://youtube.com/embed/'+v+'/track','https://youtube.com/channel/'+v,
    'https://youtu.be/'+v+'?v='+v,'https://youtu.be/'+v+'?list='+list+'&list='+list]){
    assert.equal(mediaKey(url),'',url)
  }
  const target=urlsFor(mediaKey(music+'&si=secret&start=1&autoplay=1&origin=evil.example'),origin)
  assert.equal(target.youtube,youtube)
  assert.equal(target.canonical,music)
  const embed=new URL(target.embed)
  assert.equal(embed.origin+embed.pathname,'https://www.youtube.com/embed/'+v)
  assert.deepEqual(Object.fromEntries(embed.searchParams),{playsinline:'1',hl:'es',origin})
  for(const id of ['v:'+v+'/','v:abc','v:'+v+'?a','v:'+v+'123',null]){
    assert.throws(()=>urlsFor(id,origin))
    assert.equal(changeYouTube([],{type:'add',id,name:'Video'}),null)
  }
})
test('El título es opcional, ignora el HTML y solo consulta el ID canónico',async t=>{
  const calls=[]
  const mock=t.mock.method(globalThis,'fetch',async(url,opts)=>{
    calls.push([url,opts.credentials])
    return Response.json({html:'<script>texto</script>',title:'  Mi canción\nversión 2  '})
  })
  assert.equal(await videoTitle(list),'')
  assert.equal(await videoTitle(key),'Mi canción versión 2')
  assert.equal(calls.length,1)
  assert.equal(calls[0][0].origin,'https://www.youtube.com')
  assert.equal(calls[0][0].searchParams.get('url'),youtube)
  assert.equal(calls[0][1],'omit')
  mock.mock.mockImplementation(async()=>{throw Error('Offline')})
  assert.equal(await videoTitle(key),'')
})
test('Los videos se guardan, se renombran y se quitan sin afectar a las playlists existentes',async()=>{
  const legacy={id:v,name:'Mi lista'}
  const store={data:JSON.stringify([legacy]),getItem(){return this.data},setItem(k,val){this.data=val}}
  const cloud={youtube:[],async linkPlaylist(type,id,name){
    const result=changeYouTube(this.youtube,{type,id,name})
    this.youtube=result.youtube
    return result
  }}
  const local=new LinkedLists(cloud,store)
  await local.change('add',key,'Prueba',true)
  const phone=new LinkedLists(cloud,store)
  assert.equal(phone.get(key).local,true)
  assert.equal(phone.items.length,2)
  assert.equal((await phone.change('add',key,'Otro',true)).duplicate,true)
  await phone.change('add',key,'Mi video')
  assert.deepEqual(phone.get(key),{id:key,name:'Mi video'})
  await phone.change('rename',key,'Soda Stereo')
  assert.equal(phone.get(key).name,'Soda Stereo')
  await phone.change('remove',key)
  assert.equal(phone.items.length,1)
  assert.equal(phone.get(v).name,legacy.name)
})
test('Un video guardado evita que Buscar abra una consulta externa',()=>{
  const savedVideo=matchesLink('Soda Stereo — De Música Ligera','ligera soda musica')
  assert.ok(savedVideo)
  assert.ok(!matchesLink('Otro título','Soda Stereo'))
  assert.equal(searchMusic([],'Soda Stereo',()=>{}, {savedVideo}).url,undefined)
  assert.ok(searchMusic([],'Soda Stereo',()=>{}).url)
})
