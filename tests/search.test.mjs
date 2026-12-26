import {test} from 'node:test'
import assert from 'node:assert/strict'
import {searchMusic,filterSongs} from '../public/search.js'
import {combineTracks} from '../public/cloud.js'

const tracks=combineTracks(
  [{id:'a',title:'Luz de neón',artist:'Norte Sur',album:'Kilómetros',added:2}],
  new Map([['b',{id:'b',title:'Vía Láctea',artist:'Zoé',album:'Memo Rex',added:1}]])
)
const map=new Map(tracks.map(track=>[track.id,track]))
const ids=[...map.keys()],get=id=>map.get(id)
const search=(term,options)=>searchMusic(ids,term,get,options)

test('Una coincidencia local o de la cuenta evita la búsqueda externa',()=>{
  assert.deepEqual(search('Neon  Norte'),{matches:['a']})
  assert.deepEqual(search('kilometros'),{matches:['a']})
  assert.deepEqual(search('ZOÉ - vía láctea'),{matches:['b']})
  assert.deepEqual(search('rex zoe'),{matches:['b']})
  assert.deepEqual(search('via lactea',{offline:true}),{matches:['b']})
  assert.deepEqual(filterSongs(ids,'',get),ids)
})
test('Una canción ausente tiene un único destino con el texto original codificado',()=>{
  const title='¿Qué más? A+B / R&B #1 "en vivo" &list=xyz'
  const result=search('  '+title+'  ')
  assert.deepEqual(result.matches,[])
  assert.equal(result.automatic,true)
  const url=new URL(result.url)
  assert.equal(url.origin+url.pathname,'https://music.youtube.com/search')
  assert.equal(url.hash,'')
  assert.deepEqual([...url.searchParams],[['q',title]])
  assert.equal(searchMusic([],title,get).url,result.url)
})
test('No se envían campos vacíos, enlaces pegados ni búsquedas incompletas',()=>{
  for(const term of ['','   ','---','https://music.youtube.com/playlist?list=Abcdefghi123&si=private','youtu.be/AAAAA?si=private','https://ejemplo.test/?q=private']){
    assert.equal(search(term).url,undefined)
  }
  for(const mode of [{offline:true},{pending:true}]){
    const result=search('Let it be',mode)
    assert.equal(result.url,undefined)
    assert.ok(result.message)
  }
})
test('Si la cuenta no responde, solo se ofrece la búsqueda manual',()=>{
  const fallback=search('Soda Stereo',{unavailable:true})
  assert.equal(fallback.automatic,false)
  assert.ok(fallback.url)
  assert.match(fallback.message,/cuenta/)
  assert.deepEqual(search('Norte Sur',{unavailable:true}),{matches:['a']})
})
