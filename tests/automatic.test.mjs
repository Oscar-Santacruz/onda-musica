import {test} from 'node:test'
import assert from 'node:assert/strict'
import {automaticGroups,creditedArtists,autoStyle,mixCache} from '../public/automatic.js'
import {readRoute,musicLink} from '../public/links.js'
import {playlistFilter} from '../public/list-search.js'
const song=(id,artist='Norte',genre='Rock',extra={})=>({id,artist,genre,title:'Día '+id,duration:100,...extra})
test('Créditos, estilo explícito, umbral y enlaces',()=>{
  assert.deepEqual(creditedArtists(song(1,'AC/DC; Luz (feat. MAR)', '',{title:'Día (ft. Mar)'})),['AC/DC','Luz','MAR'])
  assert.equal(autoStyle(song(1,'Eminem','(8)',{category:'Rock'})),'Jazz')
  assert.equal(autoStyle(song(1,'Eminem','')),'Hip hop')
  const data=[song(1,'Norte / Sur'),song(2,'Nórte'),song(3,'Mar','Rock',{title:'Sol (ft. Sur)'})]
  const gs=automaticGroups(data)
  assert.deepEqual(gs.find(g=>g.id==='artista.sur').ids,[1,3])
  assert.deepEqual(gs.find(g=>g.id==='artista.norte').ids,[1,2])
  assert.equal(gs.length,3)
  for(const g of gs)assert.deepEqual(readRoute(musicLink('https://test.local','automatic',g.id)),{page:'automatic',key:g.id})
  assert.equal(readRoute('https://test.local/?automatica=artista.a/b').page,'invalid')
})
test('Evita pistas ocultas, artificiales, duplicadas y sin nombre. Actualiza caché',()=>{
  const t=song(1)
  assert.equal(automaticGroups([t,{...t,id:9},song(1),song(2),{...song(3),title:'Sin título'},{...song(4),demo:true},{...song(5),community:true}],[2]).length,0)
  const a=[1,2,3,4,5,6].flatMap(n=>[song(n,'Banda '+n),song(n+10,'Banda '+n)])
  const cache=mixCache(),first=cache(a)
  assert.equal(first.length,7)
  assert.equal(first[0].seconds,1200)
  assert.deepEqual(first[0].ids.slice(0,6),[1,2,3,4,5,6])
  assert.equal(cache(a),first)
  assert.equal(cache(a,[2]).length,6)
  assert.equal(cache([...a,song(23,'Banda 2')],[2]).length,7)
})
test('Selección de playlist automática en una lista compartida. Limpiar conserva el orden original y no inicia audio',()=>{
 const f=playlistFilter(),tracks=[song(1,'Luz','Jazz'),song(2),song(3)]
 f.open('v',tracks,{automatic:true})
 assert.match(f.markup(),/data-am-play="estilo.rock"/)
 const calls=[],control={},host={contains:()=>true,querySelector:()=>({focus(){}})}
 const box={querySelector:k=>k==='.am-inline'?host:null}
 const root={querySelector:k=>k==='.lf-mixes'?box:control[k]??={value:'',focus(){}}}
 f.bind(root,(visible,launch)=>calls.push([visible.map(t=>t.id),launch]))
 host.onclick({target:{closest:()=>({dataset:{amPlay:'estilo.rock'},hasAttribute:()=>false})}})
 control['#lf-clear'].onclick()
 assert.deepEqual(calls,[[[2,3],true],[[1,2,3],false]])
})
