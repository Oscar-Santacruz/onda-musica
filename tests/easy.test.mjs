import {test} from 'node:test'
import assert from 'node:assert/strict'
import {simpleStart,isSimple,initialHome,matchesList,resolvePublicLists} from '../public/easy.js'
import {personalMusic} from '../public/personal.js'

const code=crypto.randomUUID(),first=crypto.randomUUID(),second=crypto.randomUUID()
const songs=[
  {id:'m11-ab',cloud:true,catalogCode:first,artist:'Uno',title:'Tema uno'},
  {id:'a-'+second,publicCopy:true,catalogCode:second,artist:'Dos',title:'Tema dos'}
]
const example={name:'Éxitos de diciembre',code,count:2,ids:[second,first]}
const data={state:{pages:[example],loaded:true,next:null},tracks:songs,samples:[],ready:true,page:'home'}
function mount(options={}){
  return simpleStart({esc:s=>String(s).replaceAll('<','&lt;').replaceAll('"','&quot;'),art:()=>'<span></span>',
    guest:true,login:'/login',version:'29',cmd:(a,id='')=>'data-action="'+a+'" data-id="'+id+'"',
    output:()=>({playing:false}),context:()=>false,rerender:()=>{},...options})
}

test('El inicio sencillo respeta los enlaces a las demás herramientas y busca sin tildes',()=>{
  assert.ok(!isSimple({page:'home'}))
  assert.ok(!isSimple(initialHome('')))
  assert.ok(!isSimple(initialHome('?completa=1')))
  assert.ok(isSimple(initialHome('?simple=1')))
  assert.ok(!isSimple(initialHome('?simple=0')))
  assert.ok(isSimple({page:'easy-list'}))
  for(const page of ['radio','djia','lists','motor','directory','playlist','stats'])assert.ok(!isSimple({page}))
  assert.ok(!isSimple({page:'home',tab:'full'}))
  assert.ok(matchesList(example.name,'  eXitos '))
  assert.ok(matchesList('Paraguayita Radio','ráDIO'))
  assert.ok(!matchesList(example.name,'Rock'))
})
test('Resuelve canciones por clave pública en orden y descarta archivos locales, no listados y enlaces inválidos',()=>{
  const pages=[example,{...example,code:'privado'},{...example,count:0}]
  const [resolved,...other]=resolvePublicLists(pages,songs,[])
  assert.equal(other.length,0)
  assert.ok(resolved.ready)
  assert.deepEqual(resolved.songs,[songs[1],songs[0]])
  const [partial]=resolvePublicLists(pages,[songs[1],{...songs[0],cloud:false},{...songs[0],community:true}],[])
  assert.ok(!partial.ready)
  assert.deepEqual(partial.songs,[songs[1]])
  const [demo]=resolvePublicLists([{...example,ids:['o2',first]}],songs,[{id:'o2'}])
  assert.ok(demo.ready)
  assert.deepEqual(demo.songs.map(s=>s.id),['o2',songs[0].id])
})
test('Escuchar usa toda la lista y Ver canciones permite comenzar en una pista sin reproducción automática',()=>{
  const calls=[],scopes={}
  const start=mount({play:(...args)=>calls.push(args)})
  const html=start.view({...data,scopes})
  assert.match(html,/Listas públicas/)
  assert.match(html,/Escuchar Éxitos de diciembre/)
  assert.match(html,/Ver canciones de Éxitos de diciembre/)
  assert.match(html,/Iniciar sesión/)
  assert.match(html,/Vista completa/)
  const scope='public-'+code
  assert.deepEqual(scopes[scope],[songs[1].id,songs[0].id])
  const detail=start.view({...data,scopes,page:'easy-list',key:code})
  assert.match(detail,/Volver a las listas/)
  assert.ok(detail.indexOf('Tema dos')<detail.indexOf('Tema uno'))
  assert.deepEqual(calls,[])
  start.action('easy-play',scope)
  start.action('easy-song',songs[0].id,{dataset:{easySlot:scope}})
  assert.deepEqual(calls,[[scope,null],[scope,songs[0].id]])
})
test('Si faltan canciones espera la carga o abre el enlace vigente, sin ofrecer una cola incompleta',()=>{
  const start=mount({guest:false})
  const partial={...data,tracks:songs.slice(1),scopes:{}}
  const loading=start.view({...partial,loading:true})
  assert.match(loading,/Cargando…/)
  assert.doesNotMatch(loading,/data-action="easy-play"|Iniciar sesión/)
  assert.ok(start.view(partial).includes('/?lista='+code))
  assert.match(start.view({...data,scopes:{},state:{...data.state,pages:[],problem:true}}),/Volver a intentar/)
  assert.match(start.view({...data,scopes:{},state:{...data.state,pages:[]}}),/Todavía no hay listas/)
})
test('Letra grande persiste, se puede revertir y funciona aunque no haya almacenamiento',()=>{
  const map=new Map(),storage={setItem:map.set.bind(map),getItem:map.get.bind(map)}
  const firstView=mount({storage})
  firstView.action('easy-size')
  const secondView=mount({storage})
  assert.match(secondView.view({...data,scopes:{}}),/Letra normal/)
  secondView.action('easy-size')
  assert.match(mount({storage}).view({...data,scopes:{}}),/Letra grande/)
  const disabled=()=>{throw Error('sin almacenamiento')}
  const noStorage=mount({storage:{getItem:disabled,setItem:disabled}})
  noStorage.action('easy-size')
  assert.match(noStorage.view({...data,scopes:{}}),/Letra normal/)
})
test('Los nombres se muestran como texto y la vista completa sigue accesible',()=>{
  const calls=[]
  const start=mount({open:(...args)=>calls.push(args)})
  const html=start.view({...data,scopes:{},state:{...data.state,pages:[{...example,name:'"><script>alert(1)</script>'}]}})
  assert.ok(!html.includes('<script>'))
  start.action('easy-full')
  assert.deepEqual(calls,[['home','','full']])
})
test('Invitados y cuentas reciben páginas completas, sin repetir listas, con recuperación de errores',async()=>{
  for(const guest of [true,false]){
    const calls=[],secondList={...example,code:crypto.randomUUID(),name:'Otra lista'}
    let fail=true
    const model=personalMusic({guest,redraw:()=>{},flushed:async()=>{},request:async path=>{
      calls.push(path)
      if(fail)throw Error('sin conexión')
      return path.endsWith('=0')?{items:[example],next:24}:{items:[example,secondList],next:null}
    }})
    await model.browse()
    assert.ok(model.publicLists().problem)
    fail=false
    await model.browse(false,true)
    assert.ok(model.publicLists().loaded&&!model.publicLists().problem)
    await model.browse(true)
    await model.browse(true)
    assert.deepEqual(model.publicLists().pages,[example,secondList])
    assert.deepEqual(calls,[0,0,24].map(offset=>'/api/public-playlists?complete=1&offset='+offset))
  }
})

test('Inicio rápido. Usa la ruta pública o privada correspondiente y entrega solo las pistas de la respuesta',async()=>{
  for(const guest of [true,false]){
    const calls=[],tracks=[{code:first,title:'Música',artist:'Grupo',art:true}]
    let received
    const model=personalMusic({guest,compact:()=>true,receiveHome:rows=>{received=rows},redraw:()=>{},
      request:async path=>{calls.push(path);return {items:[example],tracks,next:null}}})
    await model.browse()
    await model.browse()
    assert.equal(received,tracks)
    assert.deepEqual(calls,['/api/'+(guest?'public-playlists':'library')+'?complete=1&home=1&offset=0'])
  }
})
test('Una respuesta tardía del inicio no puede reemplazar el catálogo completo',async()=>{
  let finish,compact=true
  const model=personalMusic({guest:true,compact:()=>compact,receiveHome:()=>assert.fail(),redraw:()=>{},
    request:()=>new Promise(r=>{finish=r})})
  const pending=model.browse()
  compact=false
  finish({items:[example],tracks:[],next:null})
  await pending
  assert.ok(!model.publicLists().problem)
})
test('Conserva la cola pública en curso y los identificadores propios al llegar el resto de la biblioteca',async()=>{
  const {readPublicTracks,needsCatalog}=await import('../public/directory.js')
  const rows=[{code:first,libraryId:'m22-aaa',title:'A',artist:'B',duration:100,art:true},{code:'invalido'},{code:second}]
  const guests=[...readPublicTracks(rows).values()]
  assert.equal(guests.length,2)
  assert.equal(guests[0].url,'/api/listen/'+first+'/audio')
  assert.equal(guests[0].cover,'/api/listen/'+first+'/cover')
  const members=[...readPublicTracks(rows,new Map(),true).values()]
  assert.equal(members[0].url,'/api/tracks/m22-aaa/audio')
  assert.equal(members[0].id,'m22-aaa')
  assert.equal(members[1].id,guests[1].id)
  assert.ok(members[0].cloud&&members[1].publicCopy)
  assert.ok(resolvePublicLists([example],members,[])[0].ready)
  assert.equal(needsCatalog({queue:['a-'+first],elapsed:42},guests),false)
  assert.equal(needsCatalog({queue:['a-'+first],elapsed:42},[]),true)
  assert.equal(needsCatalog({queue:['a-'+first],elapsed:0},[]),false)
})

test('La lista carga solo las portadas próximas, libera el observador y admite navegadores anteriores',async()=>{
  const {nearbyCovers}=await import('../public/nearby-covers.js')
  const rows=[{dataset:{cover:'primera.jpg'}},{dataset:{cover:'ultima.jpg'}}]
  const root={querySelectorAll:()=>rows}
  const before=globalThis.IntersectionObserver
  let notify,closed=false
  const visible=new Set()
  try{
    globalThis.IntersectionObserver=class{
      constructor(fn){notify=fn}
      observe(img){visible.add(img)}
      unobserve(img){visible.delete(img)}
      disconnect(){closed=true}
    }
    const stop=nearbyCovers(root)
    assert.equal(visible.size,2)
    notify(rows.map((target,i)=>({target,isIntersecting:!i})))
    assert.equal(rows[0].src,'primera.jpg')
    assert.equal(rows[1].src,undefined)
    assert.equal(visible.size,1)
    stop()
    assert.ok(closed)
    delete globalThis.IntersectionObserver
    nearbyCovers({querySelectorAll:()=>rows.slice(1)})
    assert.equal(rows[1].src,'ultima.jpg')
  }finally{
    if(before===undefined)delete globalThis.IntersectionObserver
    else globalThis.IntersectionObserver=before
  }
})

function screen(t,root=null){
  const win=globalThis.window,doc=globalThis.document
  globalThis.window={scrollY:4}
  globalThis.document={getElementById:id=>id==='easy-start'?root:null}
  t.after(()=>{
    if(win===undefined)delete globalThis.window
    else globalThis.window=win
    if(doc===undefined)delete globalThis.document
    else globalThis.document=doc
  })
}
test('Tocar la portada pide audio antes de navegar. Entrar de nuevo no pausa y Ver canciones solo navega',t=>{
  screen(t)
  const calls=[]
  let on=false
  const start=mount({open:(...args)=>calls.push(['open',...args]),play:(...args)=>calls.push(['play',...args]),
    output:()=>({playing:on}),context:()=>on})
  const html=start.view({...data,scopes:{}})
  assert.ok(html.includes('data-action="easy-enter"'))
  start.action('easy-enter',code)
  on=true
  start.action('easy-enter',code)
  on=false
  start.action('easy-list',code)
  assert.deepEqual(calls,[['play','public-'+code,null],...Array(3).fill(['open','easy-list',code])])
})
test('El reproductor central de Ver canciones elige la lista en pantalla, respeta No me gusta y conserva una salida activa',t=>{
  const calls=[],toggle={dataset:{},setAttribute(k,v){this[k]=v}}
  const time={},now={dataset:{}},route={classList:{toggle(){}},querySelector:()=>({}),setAttribute(){}}
  const dock={hidden:true,querySelectorAll:()=>[],querySelector:s=>({'.eh-current':now,'#eh-time':time,'.eh-output':route})[s]}
  screen(t,{querySelectorAll:()=>[],querySelector:s=>s==='#eh-dock'?dock:toggle})
  const p={playing:false,track:{id:'anterior',title:'Otro tema'},elapsed:27}
  const start=mount({play:(...args)=>calls.push(args),output:()=>p,allowed:id=>id!==songs[1].id})
  const html=start.view({...data,scopes:{},page:'easy-list',key:code})
  assert.match(html,/id="eh-toggle"/)
  start.sync()
  assert.equal(dock.hidden,false)
  assert.equal(time.hidden,true)
  assert.equal(toggle['aria-label'],'Reproducir Tema uno')
  start.action(toggle.dataset.action,toggle.dataset.id,toggle)
  assert.deepEqual(calls,[['public-'+code,null]])
  p.playing=true;p.remote=true;p.name='Teléfono'
  start.sync()
  assert.equal(toggle.dataset.action,'toggle')
  assert.equal(toggle['aria-label'],'Pausar Otro tema')
  assert.equal(time.hidden,false)
  assert.equal(calls.length,1)
})
test('La galería completa entra en la misma sesión y arranca con los IDs recién resueltos',t=>{
  screen(t)
  const calls=[]
  const start=mount({open:(page,key)=>start.view({...data,scopes:{},page,key}),play:(...args)=>calls.push(args)})
  start.action('easy-enter',code,{dataset:{publicList:code}})
  assert.deepEqual(calls,[['public-'+code,null]])
})
test('Una lista de 2800 temas crea 60 filas al entrar y permite reproducir la cola completa',t=>{
  screen(t)
  const scopes={},start=mount()
  const ids=Array.from({length:2800},(_,i)=>i%2?first:second)
  const render=()=>start.view({...data,scopes,page:'easy-list',key:code,state:{...data.state,pages:[{...example,count:ids.length,ids}]}})
  const html=render()
  assert.equal(html.match(/data-easy-slot=/g).length,60)
  assert.equal(scopes['public-'+code].length,2800)
  assert.match(html,/Ver más canciones/)
  start.action('easy-more')
  assert.equal(render().match(/data-easy-slot=/g).length,120)
})
