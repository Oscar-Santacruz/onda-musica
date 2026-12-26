import {test} from 'node:test'
import assert from 'node:assert/strict'
import {searchWords,filterSongs,searchLists,searchMusic,matchesPlaylist} from '../public/search.js'
import {playlistFilter,artistNames,filterTracks} from '../public/list-search.js'
import {initialHome,isSimple} from '../public/easy.js'

const tracks=[
  {id:0,title:'Bahía',artist:'Luz',album:'Aire',genre:'House',year:2003},
  {id:1,title:'Sábado',artist:'Raúl feat. Luz',album:'Noches',category:'Pop',year:2005},
  {id:2,title:'Sábado',artist:'Norte',album:'Dos',genre:'Rock',year:2002},
  {id:3,title:'Aire',artist:'Raul',album:'Tarde',genre:'Pop',year:2005},
  {id:4,title:'Dos',artist:'AC/DC',album:'Uno',year:2005}
]
const ids=tracks.map(t=>t.id),get=i=>tracks[i]

test('Inicio normal, enlace antiguo y retorno de la vista simple',()=>{
  for(const url of ['','?completa=1','?simple=0','?listas=1'])assert.equal(isSimple(initialHome(url)),false)
  assert.equal(isSimple(initialHome('?simple=1')),true)
  assert.equal(isSimple({page:'easy-list'}),true)
})
test('Búsqueda general por palabras en cualquier orden, sin tildes, con género y año',()=>{
  assert.deepEqual(filterSongs(ids,'2005_sabado - POP, Raúl',get),[1])
  assert.deepEqual(filterSongs(ids,'2005',get),[1,3,4])
  assert.deepEqual(filterSongs(ids,'aire',get),[0,3])
  assert.deepEqual(filterSongs(ids,'aire',get,'album'),[0])
  assert.deepEqual(filterSongs(ids,'norte',get,'artist'),[2])
  assert.deepEqual(filterSongs(ids,'pop',get,'category'),[1,3])
  assert.deepEqual(filterSongs(ids,'rock',get,'artist'),[])
})
test('Playlists privadas y públicas, nombres o canciones en la vista simple y fallback sin salida externa',()=>{
  const hits=searchLists([{name:'Más éxitos',id:'private',ids:[0,1]}],[{code:'public',name:'Éxitos para la ruta',count:5}],'exitos')
  assert.deepEqual(hits.map(h=>h.name),['Más éxitos','Éxitos para la ruta'])
  assert.deepEqual(searchMusic(ids,'exitos',get,{savedList:!!hits.length}),{matches:[]})
  assert.ok(matchesPlaylist({name:'Fiesta',songs:tracks},searchWords('fiesta luz 2003')))
  assert.equal(matchesPlaylist({name:'Fiesta',songs:tracks},searchWords('bahia norte')),false)
})
test('Artistas en colaboraciones, duplicados por tildes y nombres que incluyen una barra',()=>{
  assert.deepEqual(artistNames(tracks),['AC/DC','Luz','Norte','Raúl'])
  assert.deepEqual(filterTracks(tracks,'','luz').map(t=>t.id),[0,1])
  assert.deepEqual(filterTracks(tracks,'','raul').map(t=>t.id),[1,3])
  assert.deepEqual(filterTracks(tracks,'sábado','Luz').map(t=>t.id),[1])
  assert.deepEqual(filterTracks(tracks,'sábado','Norte').map(t=>t.id),[2])
  assert.deepEqual(filterTracks(tracks,'','AC/DC').map(t=>t.id),[4])
})
test('Combinar artista y texto no modifica la cola. Limpiar y cambiar de lista eliminan los filtros',()=>{
  const f=playlistFilter(),calls=[]
  const input={value:'',focus(){}},artist={value:''},clear={},count={}
  const root={querySelector:q=>({'#lf-query':input,'#lf-artist':artist,'#lf-clear':clear,'.lf-count':count})[q]}
  const original=tracks.slice()
  assert.deepEqual(f.open('a',tracks),original)
  f.bind(root,shown=>calls.push(shown.map(t=>t.id)))
  artist.value='Luz';artist.onchange()
  input.value='sabado';input.oninput()
  assert.equal(count.textContent,'1 de 5')
  assert.deepEqual(f.open('a',tracks),[tracks[1]])
  input.value='cero';input.oninput()
  assert.equal(count.textContent,'Sin coincidencias')
  clear.onclick()
  assert.deepEqual(calls,[[0,1],[1],[],ids])
  assert.ok(clear.hidden)
  input.value='noches';input.oninput()
  assert.equal(f.open('b',tracks).length,5)
  assert.deepEqual(tracks,original)
})
test('Las etiquetas de artista y el texto escrito se escapan al construir los controles',()=>{
  const f=playlistFilter()
  f.open('unsafe',[{artist:'"><img src=x onerror=x>',title:'a'}])
  assert.doesNotMatch(f.markup(),/<img/)
  assert.match(f.markup(),/Todos los artistas/)
})
test('Un cambio de metadatos actualiza el índice y se conserva el orden de los temas repetidos',()=>{
  const copy={...tracks[0]}
  assert.equal(filterTracks([copy,copy],'bahia').length,2)
  copy.title='Cielo'
  assert.equal(filterTracks([copy],'bahia').length,0)
  assert.equal(filterTracks([copy],'cielo').length,1)
})
