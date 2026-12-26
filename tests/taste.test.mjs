import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tasteProfile} from '../public/taste.js'
import {parseTag} from '../public/library.js'
import {audioTags} from '../worker/import.mjs'
import {curate} from '../public/curator.js'
import {diffGroups,mergeGroups} from '../public/cloud.js'
const songs=['Uno','Dos','Tres','Cuatro','Cinco','Seis','Siete'].map((title,i)=>({title,id:'m'+i,catalogCode:'k'+i,
  artist:['Ana','Ana','Ana','Sol','Luz','Mar','Lila'][i],album:'Sin álbum',category:i<4?'Rock':'Pop',year:i<2?2002:null,bpm:i<2?96:null,duration:180,suggest:true}))
const history=[{code:'k0',plays:4,complete:3,brief:0,days:3,total:12,recent:6,chosen:3,last:Date.now()}]
test('El perfil funciona con un solo oyente y distingue regresos, estilos y salidas',()=>{
  const m=tasteProfile(songs,{}, {history})
  assert.equal(m.picks[0].id,'m1')
  assert.equal(m.picks[0].why,'Por Ana')
  assert.equal(m.artists[0],'Ana')
  assert.equal(m.genres[0],'Rock')
  assert.equal(m.chosen,3)
  assert.equal(m.complete,3)
  assert.equal(m.plays,4)
  assert.ok(m.affinity.get('m1')>m.affinity.get('m5'))
  assert.equal(tasteProfile(songs,{}, {learning:false,history}).known,false)
  const cold=tasteProfile(songs,{}, {genres:['Pop']})
  assert.ok(['m4','m5','m6'].includes(cold.picks[0].id))
  assert.match(cold.picks[0].why,/Elegiste Pop/)
  const brief=brief=>tasteProfile(songs,{}, {history:[...history,{...history[0],code:'k1',brief,plays:0,days:0,total:0,recent:0,last:null}]}).affinity.get('m1')
  assert.equal(brief(1),brief(0))
  assert.ok(brief(2)<brief(1))
})
test('Las coincidencias en listas aportan afinidad sin revelar etiquetas privadas ni saltar los rechazos',()=>{
  const prefs={favs:['m0'],dislikes:['m2']},list={name:'No revelar',ids:['k0','k4','k2']}
  const m=tasteProfile([...songs,{...songs[2],id:'otra'}],prefs,{},[list])
  assert.ok(!m.picks.some(p=>['m0','m2','otra'].includes(p.id)))
  assert.ok(m.affinity.get('m4')>m.affinity.get('m6'))
  assert.ok(!JSON.stringify(m).includes(list.name))
  assert.equal(new Set(m.picks.map(p=>p.id)).size,m.picks.length)
  assert.equal(tasteProfile(songs,{}, {},[list]).known,false)
  const radio=curate(songs,{prefs,affinity:m.affinity,random:()=>0})
  assert.ok(!radio.tracks.some(t=>t.id==='m2'))
})
test('Año y tempo son metadatos opcionales con validación antes de persistir',()=>{
  const frame=(id,s)=>{const b=Buffer.alloc(11+s.length);b.write(id);b.writeUInt32BE(s.length+1,4);b.write(s,11);return b}
  const tag=(year,bpm)=>{
    const frames=Buffer.concat([frame('TDRC',year),frame('TBPM',bpm)])
    const h=Buffer.from([73,68,51,4,0,0,0,0,0,frames.length])
    return parseTag(new Uint8Array(Buffer.concat([h,frames])))
  }
  assert.deepEqual(tag('2003-12-10','98.6'),{year:2003,bpm:99})
  assert.deepEqual(tag('sin datos','1800'),{})
  assert.deepEqual(audioTags({year:2000,bpm:128}),[2000,128])
  assert.deepEqual(audioTags({year:5000,bpm:-1}),[null,null])
})
test('Una lista nueva sincroniza temas públicos. Una eliminación remota no los reincorpora',()=>{
  const id='a-'+crypto.randomUUID(),list={id:'p17239451234',name:'Café',publish:true,ids:[id]}
  const old={lists:[],favs:[],dislikes:[]},p={...old,lists:[list]}
  assert.equal(diffGroups(old,p)[0].publish,true)
  mergeGroups(p,old,new Set(),new Set([list.id]))
  assert.deepEqual(p.lists,[])
})

test('Una playlist guardada no tapa los estilos elegidos al empezar a usar Música',()=>{
  const mixed=songs.map((t,i)=>({...t,artist:'Banda '+i,album:'Álbum',category:i===0?'Salsa':'Rock'}))
  for(const n of [1,20]){
    const lists=Array.from({length:n},()=>({ids:['m3','m4']}))
    const result=tasteProfile(mixed,{lists},{genres:['Salsa']})
    assert.equal(result.picks[0].id,'m0')
    assert.equal(result.picks[0].why,'Elegiste Salsa')
  }
})
