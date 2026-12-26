import {searchWords,matchesPlaylist} from './search.js?v=32'
import {playlistFilter} from './list-search.js?v=33'
import {nearbyCovers} from './nearby-covers.js?v=30'
import {scoped} from './account.js?v=11'
import {icon} from './icons.js?v=24'

// The directory contains public catalogue keys. Resolve them against both
// owner IDs and guest copies, in list order, without exposing private lists.
const publicCode=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const isSample=id=>/^o[0-8]$/.test(id)
export function resolvePublicLists(pages,tracks,samples){
  const index=new Map(samples.map(t=>[t.id,t]))
  for(const t of tracks){
    if(!t.community&&t.catalogCode&&(t.publicCopy||t.cloud))index.set(t.catalogCode,t)
  }
  return pages.filter(l=>publicCode.test(l.code)&&l.count>0&&Array.isArray(l.ids)).map(l=>{
    const songs=l.ids.map(id=>index.get(id)).filter(Boolean)
    return {...l,songs,ready:songs.length===l.count,scope:'public-'+l.code}
  }).sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base',numeric:true}))
}
export const matchesList=(name,q)=>matchesPlaylist({name},searchWords(q))
export const initialHome=search=>({page:'home',tab:new URLSearchParams(search).get('simple')==='1'?'simple':'full'})
export const isSimple=view=>view.page==='easy-list'||view.page==='home'&&view.tab==='simple'
const count=n=>n.toLocaleString('es-PY')+(n===1?' canción':' canciones')
const sizeKey=scoped('musica-letra-grande')
const menuIcon='<svg viewBox="0 0 24 24" width="21" height="21" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18"/></svg>'
const playLabel=(playing,own)=>playing&&own?'Pausar':own?'Continuar':'Escuchar'

export function simpleStart({esc:h,cmd,art,guest,login,version,storage,output,context,open,rerender,play,reveal,refresh,allowed=()=>true,progress=()=>{}}){
  const finder=playlistFilter()
  let stopCovers,detailList,availableLists=[],limit=60,priorList,sourcePage='',pending,actionNumber=0
  let large=false,query='',interacted=false,selected='',slots={},lastScroll=0
  try{large=storage?.getItem(sizeKey)==='1'}catch{}
  const block=()=>document.getElementById('easy-start')
  function bar(){
    return `<div class="eh-bar">
      <button class="eh-brand" ${cmd('easy-home')} aria-label="Música, volver a las listas"><img src="/icon.svg" width="38" height="38" alt="">Música<span>v${h(version)}</span></button>
      <div class="eh-menu">
        ${guest?`<a class="eh-enter" target="_top" href="${h(login)}">Iniciar sesión</a>`:''}
        <button class="eh-light" id="eh-full" ${cmd('easy-full')}>${menuIcon}Vista completa</button>
      </div></div>`
  }
  function sizeButton(){
    return `<button id="eh-size" class="eh-size" ${cmd('easy-size')}><b aria-hidden="true">Aa</b><span>${large?'Letra normal':'Letra grande'}</span></button>`
  }
  function sleeve(l,i){
    const cover=l.songs.find(t=>t.cover)
    return `<span class="eh-art" aria-hidden="true"><span class="eh-record"></span>
      <span class="eh-cover">${cover?art(cover):`<span class="eh-note">${icon(['note','wave','radio','disc'][i%4],46)}</span>`}</span></span>`
  }
  function playButton(l){
    const p=output(),own=context(l.scope)&&(interacted||p.playing||p.elapsed>0)
    const label=playLabel(p.playing,own)
    return `<button class="eh-play" id="eh-play-${l.code}" ${cmd('easy-play',l.scope)} data-easy-name="${h(l.name)}" aria-label="${label} ${h(l.name)}">${icon(label==='Pausar'?'pause':'play',21)}<span>${label}</span></button>`
  }
  function tile(l,i,loading){
    const href='/?lista='+encodeURIComponent(l.code)
    const available=l.ready
    return `<li class="eh-card eh-color-${i%8}" data-easy-filter="${i}" ${matchesPlaylist(l,searchWords(query))?'':'hidden'}>
      ${available?`<button class="eh-face" ${cmd('easy-enter',l.code)} aria-label="Abrir y escuchar ${h(l.name)}">`:'<div class="eh-face">'}
        ${sleeve(l,i)}<span class="eh-copy"><b>${h(l.name)}</b><span>${count(l.count)}</span></span>
      ${available?'</button>':'</div>'}
      ${available?playButton(l):loading?'<span class="eh-wait" role="status">Cargando…</span>':''}
      ${available?`<button id="eh-open-${l.code}" class="eh-open" ${cmd('easy-list',l.code)} aria-label="Ver canciones de ${h(l.name)}">Ver canciones ${icon('right',16)}</button>`:
        `<a href="${href}" class="eh-open" aria-label="Abrir ${h(l.name)}">Abrir lista</a>`}
    </li>`
  }
  const retry=()=>`<button class="eh-light" ${cmd('easy-refresh')}>${icon('refresh',21)}Volver a intentar</button>`
  function gallery(lists,state,loading){
    const filtered=lists.filter(l=>matchesPlaylist(l,searchWords(query))).length
    return `<div class="eh-intro"><div class="eh-title">
      <h1 tabindex="-1" id="eh-heading">Listas públicas</h1>${sizeButton()}
    </div>
    <div class="eh-tools">
      <div class="eh-search" role="search">${icon('search',24)}<input type="search" enterkeyhint="search" id="eh-search" autocomplete="off" aria-label="Buscar listas por nombre, artista o canción" placeholder="Buscar listas, artistas o canciones" value="${h(query)}">
        <button ${cmd('easy-clear')} aria-label="Borrar búsqueda" ${query?'':'hidden'}>${icon('close',24)}</button>
      </div>
      <p class="eh-guide">Tocá una portada para escuchar.</p>
    </div></div>
    ${state.problem?`<div class="eh-message" role="alert">No se pudieron actualizar las listas. ${retry()}</div>`:''}
    ${!lists.length&&!state.problem?(!state.loaded||state.browsing?
      '<p class="eh-message" role="status">Buscando listas públicas…</p>':
      `<div class="eh-message">Todavía no hay listas públicas. <button class="eh-light" ${cmd('directory')}>Ver canciones públicas</button></div>`):''}
    <button class="eh-light am-easy" ${cmd('automaticas')}>${icon('wave',21)}Playlists automáticas ${icon('right',20)}</button>
    <ul class="eh-grid" aria-label="Listas públicas">${lists.map((l,i)=>tile(l,i,loading)).join('')}</ul>
    <div class="eh-message" id="eh-empty" ${filtered||!lists.length?'hidden':''}>No hay listas que coincidan. <button class="eh-light" ${cmd('easy-clear')}>Ver todas</button></div>
    <div class="eh-sr" id="eh-results" role="status"></div>
    ${state.next!==null?`<div class="eh-more"><button class="eh-light" id="eh-more" ${cmd('public-more')}>Mostrar más listas</button></div>`:''}
    <div class="eh-bottom">
      <button class="eh-light" ${cmd('easy-refresh')}>${icon('refresh',20)}Actualizar listas</button>
      ${guest?`<a class="eh-light" target="_top" href="${h(login)}">Iniciar sesión con ChatGPT</a>`:''}
    </div>`
  }
  function detail(l,i,loading){
    const back=`<div class="eh-back"><button class="eh-light" id="eh-back" ${cmd('easy-home')}>${icon('left',22)}Volver a las listas</button>${sizeButton()}</div>`
    if(!l)return back+`<div class="eh-message" role="status">${loading?'Cargando canciones…':'Esta lista ya no está disponible.'}</div>`
    return back+`<section class="eh-detail eh-color-${i%8}">
      <div class="eh-face">${sleeve(l,i)}<div class="eh-copy"><h1 id="eh-heading" tabindex="-1">${h(l.name)}</h1><p>${count(l.count)}</p></div></div>
      ${l.ready?playButton(l):`<a class="eh-light" href="/?lista=${l.code}">Abrir lista</a>`}
    </section>
    ${l.ready?finder.markup():''}<div id="eh-tracks">${songRows(l)}</div>`
  }
  function songRows(l){
    return `<ol class="eh-songs" aria-label="Canciones de ${h(l.name)}">${l.songs.slice(0,limit).map((t,k)=>`<li>
      <button ${cmd('easy-song',t.id)} data-easy-slot="${l.scope}" id="eh-song-${k}" aria-label="Escuchar ${h(t.title)}, ${h(t.artist)}">
      <span class="eh-num">${k+1}</span>${art(t,'',k>=4)}<span class="eh-info"><b>${h(t.title)}</b><span>${h(t.artist)}</span></span>
      <span class="eh-symbol">${icon('play',21)}</span></button></li>`).join('')}</ol>
    ${limit<l.songs.length?`<div class="eh-more"><button class="eh-light" ${cmd('easy-more')}>Ver más canciones</button></div>`:''}`
  }
  function dock(){
    return `<section id="eh-dock" class="eh-dock" aria-label="Reproductor" hidden>
      <div class="eh-dock-inner">
        <div class="eh-current" aria-live="polite" aria-atomic="true"></div>
        <div class="eh-transport">
          <div class="eh-controls">
            <button ${cmd('prev')} id="eh-prev" aria-label="Canción anterior">${icon('prev',24)}<span>Anterior</span></button>
            <button ${cmd('toggle')} id="eh-toggle"></button>
            <button ${cmd('next')} id="eh-next" aria-label="Canción siguiente">${icon('next',24)}<span>Siguiente</span></button>
          </div>
          <div class="seekline" id="eh-time"><span>0:00</span><input class="seek" type="range" min="0" max="1000" value="0" aria-label="Posición de reproducción"><span>0:00</span></div>
        </div>
        <div class="eh-route" ${guest?'hidden':''}><button ${cmd('devices')} class="eh-output" aria-label="Elegir dispositivo">${icon('connect',21)}<span></span></button></div>
      </div></section>`
  }
  function view({page,key,state,tracks,samples,scopes,loading,ready}){
    const lists=resolvePublicLists(state.pages,tracks,samples)
    availableLists=lists
    slots=scopes
    for(const l of lists)slots[l.scope]=l.songs.map(t=>t.id)
    const i=lists.findIndex(l=>l.code===key)
    detailList=page==='easy-list'?lists[i]:null
    if(detailList?.ready){
      const songs=finder.open(detailList.code,detailList.songs,{automatic:true,dislikes:detailList.songs.filter(t=>!allowed(t.id)).map(t=>t.id)})
      detailList={...detailList,songs}
      slots[detailList.scope]=songs.map(t=>t.id)
    }
    if(priorList!==detailList?.code)limit=60
    priorList=detailList?.code
    return `<div id="easy-start" class="eh ${large?'eh-large':''}">${bar()}
      ${!ready?'<p class="eh-message" role="status">Cargando música…</p>':
      page==='easy-list'?detail(detailList,i,loading):gallery(lists,state,loading)}
      ${dock()}</div>`
  }
  function sync(){
    const root=block()
    if(!root)return
    const p=output(),on=p.playing
    const dock=root.querySelector('#eh-dock')
    if(on)interacted=true
    if(on||p.status)pending=null
    const list=detailList?.ready?detailList:null,own=list&&context(list.scope)
    const preview=list&&!p.remote&&!on&&(!own||!(p.elapsed||p.loaded||p.status))?
      (own&&p.track&&allowed(p.id)?p.track:list.songs.find(t=>allowed(t.id))):null
    const connecting=!!pending&&!on&&!p.status
    const t=(connecting&&pending.song)||preview||p.track
    dock.hidden=!t||!(preview||interacted||on||p.elapsed>0||p.remote||p.status)
    if(!dock.hidden){
      const now=dock.querySelector('.eh-current')
      const status=connecting?'Conectando…':p.offline?'Equipo sin conexión':preview?'Primera canción':({
        loading:'Cargando audio…',retrying:'Reconectando…',blocked:'Tocá Reproducir',error:'No se pudo cargar'
      })[p.status]||''
      const token=JSON.stringify([t.id,t.title,t.artist,status,!!preview])
      if(now.dataset.key!==token){
        now.dataset.key=token
        now.innerHTML=`<button ${preview?cmd('easy-play',list.scope):cmd('expand')} aria-label="${preview?'Escuchar':'Ampliar'} ${h(t.title)}">${art(t)}
          <span class="eh-info"><b>${h(t.title)}</b><span class="${status?'eh-status':''}">${h(status||t.artist)}</span></span></button>`
      }
      const toggle=root.querySelector('#eh-toggle')
      const label=connecting?'Conectando…':on?'Pausar':!preview&&p.status==='error'?'Reintentar':preview||p.status==='blocked'||!p.elapsed?'Reproducir':'Continuar'
      toggle.dataset.action=preview?'easy-play':'toggle'
      toggle.dataset.id=preview?list.scope:''
      toggle.disabled=!!connecting
      toggle.setAttribute('aria-label',label+' '+t.title)
      if(toggle.textContent!==label)toggle.innerHTML=icon(on?'pause':'play',23)+'<span>'+label+'</span>'
      for(const el of dock.querySelectorAll('#eh-prev,#eh-next'))el.disabled=!!(preview||connecting)
      dock.querySelector('#eh-time').hidden=!!(preview||connecting)
      const device=dock.querySelector('.eh-output')
      device.classList.toggle('on',!!p.remote)
      const target=p.remote?p.name||'Otro equipo':'Este equipo'
      device.querySelector('span').textContent=target
      device.setAttribute('aria-label','Dispositivo de reproducción, '+target)
      progress()
    }
    for(const el of root.querySelectorAll('[data-easy-name]')){
      const match=context(el.dataset.id)&&(interacted||on||p.elapsed>0),paused=match&&!on
      if(el.closest('.eh-detail')){
        el.hidden=!dock.hidden&&!!(preview||match||connecting)
        el.disabled=!slots[el.dataset.id]?.length
      }
      const label=playLabel(on,match)
      if(el.textContent!==label){
        el.innerHTML=icon(match&&!paused?'pause':'play',21)+'<span>'+label+'</span>'
        el.setAttribute('aria-label',label+' '+el.dataset.easyName)
      }
      el.closest('.eh-card,.eh-detail').classList.toggle('eh-active',match&&on)
    }
    const sameList=detailList&&context(detailList.scope)
    for(const el of root.querySelectorAll('[data-easy-slot]')){
      const active=!!sameList&&el.dataset.id===p.id&&on
      if(el.classList.contains('eh-active')===active)continue
      el.classList.toggle('eh-active',active)
      el.querySelector('.eh-symbol').innerHTML=icon(active?'pause':'play',21)
      el.setAttribute('aria-label',(active?'Pausar ':'Escuchar ')+el.querySelector('b').textContent+', '+el.querySelector('.eh-info>span').textContent)
    }
  }
  function filter(){
    const root=block(),input=root?.querySelector('#eh-search')
    if(!input)return
    query=input.value
    let n=0
    const cards=root.querySelectorAll('[data-easy-filter]'),words=searchWords(query)
    for(const el of cards){
      el.hidden=!matchesPlaylist(availableLists[Number(el.dataset.easyFilter)],words)
      if(!el.hidden)n++
    }
    root.querySelector('#eh-empty').hidden=!!n||!cards.length
    root.querySelector('.eh-search button').hidden=!query
    root.querySelector('#eh-results').textContent=n===1?'1 lista':n+' listas'
  }
  function focusInfo(){
    const el=document.activeElement
    return el?.id&&el.closest('#easy-start')?{id:el.id,pos:el.selectionStart}:null
  }
  function bind(info){
    const root=block()
    stopCovers?.()
    stopCovers=nearbyCovers(root)
    const input=root?.querySelector('#eh-search')
    if(input)input.oninput=filter
    if(detailList?.ready)finder.bind(root,(songs,launch)=>{
      detailList={...detailList,songs}
      slots[detailList.scope]=songs.map(t=>t.id)
      limit=60
      const results=root.querySelector('#eh-tracks')
      results.innerHTML=songRows(detailList)
      stopCovers?.()
      stopCovers=nearbyCovers(results)
      sync()
      if(launch&&songs.length&&!(output().playing&&context(detailList.scope)))action('easy-play',detailList.scope)
    })
    if(info){
      const el=document.getElementById(info.id)
      el?.focus({preventScroll:true})
      if(el&&el===input&&info.pos!=null)el.setSelectionRange(info.pos,info.pos)
    }
  }
  function action(a,id,el){
    if(a==='easy-more'){
      const next=limit
      limit+=60
      rerender()
      document.getElementById('eh-song-'+next)?.focus({preventScroll:true})
      return
    }
    if(a==='easy-size'){
      large=!large
      try{storage?.setItem(sizeKey,large?'1':'0')}catch{}
      rerender()
    }
    if(a==='easy-clear'){
      const input=document.getElementById('eh-search')
      if(input){input.value='';filter();input.focus()}
    }
    if(a==='easy-refresh')refresh()
    if(a==='easy-full')open('home','','full')
    if(a==='easy-home'){
      const returning=!!document.getElementById('eh-back')
      if(!returning)query=''
      if(returning&&sourcePage){sourcePage='';history.back();return}
      open('home','','simple')
      if(returning){
        window.scrollTo(0,lastScroll)
        document.getElementById('eh-open-'+selected)?.focus({preventScroll:true})
      }
    }
    if(a==='easy-enter'||a==='easy-list'){
      selected=id
      sourcePage=el?.dataset.publicList?'lists':''
      lastScroll=window.scrollY
      const scope='public-'+id
      const launch=()=>{
        if(a==='easy-enter'&&slots[scope]?.length&&!(context(scope)&&output().playing))action('easy-play',scope)
      }
      finder.open('',[])
      if(!sourcePage)launch()
      open('easy-list',id)
      if(sourcePage&&detailList?.ready)launch()
      document.getElementById('eh-heading')?.focus({preventScroll:true})
      return
    }
    if(a==='easy-play'||a==='easy-song'){
      const scope=a==='easy-song'?el.dataset.easySlot:id
      if(!slots[scope]?.length)return
      if(slots[scope].some(isSample))reveal()
      interacted=true
      const serial=++actionNumber
      const chosen=a==='easy-song'?id:null
      const result=play(scope,chosen)
      pending=null
      if(typeof result?.then==='function'&&!output().playing){
        pending={song:availableLists.find(l=>l.scope===scope)?.songs.find(t=>chosen?t.id===chosen:allowed(t.id))}
        sync()
        const done=()=>{if(serial===actionNumber){pending=null;sync()}}
        result.then(done,done)
      }
      return result
    }
  }
  return {view,bind,sync,action,focusInfo,unmount:()=>{stopCovers?.();stopCovers=null}}
}
