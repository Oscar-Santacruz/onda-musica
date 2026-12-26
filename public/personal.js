import {tasteProfile} from './taste.js?v=26'

export function personalMusic({request,guest,prefs,enabled,tracks,esc,art,cmd,btn,ib,icon,heart,lessButton,signInLink,
  redraw,toast,ask,snapshot,flushed,compact=()=>false,receiveHome}){
  let profile={learning:true,genres:[],history:[],updated:0},loaded=false,saving=false,error=false,readAt=0,reading=null
  let pages=[],next=null,problem=false,browsing=false,listRead=0,cache
  const h=esc
  function build(){
    const source=tracks(),settings=JSON.stringify([prefs.favs,prefs.dislikes,prefs.lists,enabled(),Math.floor(Date.now()/86400000)])
    if(!cache||cache.source!==source||cache.settings!==settings){
      const result=tasteProfile([...source.values()],prefs,enabled()?profile:{...profile,history:[]},pages)
      cache={source,settings,result}
    }
    return cache.result
  }
  const path=()=>'/api/taste'+(enabled()?'':'?history=0')
  function refresh(force=false){
    if(guest||saving||reading||(!force&&Date.now()-readAt<60000))return reading
    reading=(async()=>{
      try{
        if(force)await snapshot()
        profile=await request(path())
        loaded=true;error=false;readAt=Date.now();cache=null
      }catch{error=true}
      finally{reading=null;redraw('taste')}
    })()
    return reading
  }
  async function save(change){
    if(!loaded||saving)return
    saving=true
    try{
      if(reading)await reading
      const {genres,learning,updated}=profile
      const body={genres,learning,updated,reset:false,...change}
      profile=await request(path(),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
      cache=null;error=false;readAt=Date.now()
      toast(body.reset?'Se reinició el aprendizaje de escuchas.':'Preferencias guardadas en tu cuenta.')
    }catch(e){toast(e.message);error=true}
    finally{saving=false;redraw('taste')}
  }
  async function browse(more=false,force=false){
    if(browsing||more&&next===null||!force&&!more&&Date.now()-listRead<45000)return
    browsing=true
    try{
      if(force&&!guest)await flushed().catch(()=>{})
      const quick=compact()
      const base=quick&&!guest?'/api/library':'/api/public-playlists'
      const page=await request(base+'?complete=1'+(quick?'&home=1':'')+'&offset='+(more?next:0))
      const merged=new Map((more?pages:[]).map(l=>[l.code,l]))
      for(const l of page.items)merged.set(l.code,l)
      if(quick&&compact())receiveHome(page.tracks,more)
      pages=[...merged.values()];next=page.next
      cache=null;problem=false;listRead=Date.now()
    }catch{problem=true}
    finally{browsing=false;redraw('lists')}
  }
  function gallery(){
    const byCode=new Map([...tracks().values()].map(t=>[t.catalogCode||t.id,t]))
    return `<section class="home-block public-shelves"><div class="head-row"><h2>Playlists públicas</h2>
      ${ib('public-refresh','Actualizar playlists','refresh','','circle',18)}</div>
      ${problem?'<p role="status">No se pudieron actualizar las listas.</p>':''}
      ${!pages.length&&!problem?'<p class="minor" role="status">'+(browsing?'Cargando playlists…':'Todavía no hay playlists con temas públicos.')+'</p>':''}
      <div class="public-grid">${pages.map(l=>{
        const songs=l.ids.map(id=>byCode.get(id)).filter(Boolean)
        const covers=[...songs.filter(t=>t.cover),...songs.filter(t=>!t.cover)].slice(0,4)
        return `<a href="/?lista=${encodeURIComponent(l.code)}" class="public-item" data-public-list="${h(l.code)}" aria-label="Abrir y escuchar ${h(l.name)}">
          <span class="public-art ${covers.length<4?'single':''}">${(covers.length===4?covers:[covers[0]||l]).map(t=>art(t)).join('')}</span>
          <span class="meta"><b>${h(l.name)}</b><span>${l.count} ${l.count===1?'canción':'canciones'}</span></span>${icon('right',17)}</a>`
      }).join('')}</div>${next!==null?btn('public-more','Ver más playlists','list'):''}</section>`
  }
  function section(scopes,compact=false){
    if(guest)return compact?'':`<section class="page-head"><h1>Mis gustos</h1><p>Iniciá sesión para guardar tus preferencias y recibir recomendaciones en tus equipos.</p>${signInLink(false,'/?gustos=1')}</section>`
    const m=build()
    scopes.taste=m.picks.map(p=>p.id)
    const tags=profile.genres
    const info=compact?'':`<div class="tp-banner">
      <div class="eyebrow">Perfil privado</div><h1>Mis gustos</h1>
      <p>${m.known?'Tus artistas y estilos con más peso ahora.':'Marcá tus favoritos o elegí estilos para empezar.'}</p>
      ${m.artists.length?'<strong>'+m.artists.slice(0,4).map(h).join(' · ')+'</strong>':''}
      ${m.genres.length?'<p>'+m.genres.map(h).join(' · ')+'</p>':''}
      </div>
      <div class="ac-entry">${btn('motor','Motor de sonido','wave','','ac-open')}</div>
      ${!loaded&&!error?'<p role="status">Cargando tus preferencias…</p>':''}
      ${error?'<p role="status">No se pudo actualizar el perfil. '+btn('taste-reload','Actualizar','refresh')+'</p>':''}
      ${loaded?`<section class="tp-options"><div class="head-row"><h2>Estilos que quiero escuchar</h2> <span class="minor">${tags.length} / 12</span></div>
      <p>Se guardan en tu cuenta al tocarlos.</p>
      <div class="tp-chips">${m.options.map(g=>`<button ${cmd('taste-genre',g)} aria-pressed="${tags.includes(g)}">${tags.includes(g)?icon('check',14):''}${h(g)}</button>`).join('')||'<span>Se mostrarán cuando haya géneros en tu biblioteca.</span>'}</div>
      </section>
      <section class="tp-signals"><div class="head-row"><h2>Cómo se forma tu selección</h2>${ib('taste-reload','Actualizar escuchas','refresh','','circle',17)}</div>
      ${profile.learning&&enabled()?`<div class="tp-numbers">${[[m.plays,'Reproducciones'],[m.chosen,'Elegidas por vos'],[m.complete,'Completas'],[m.brief,'Breves sin fallos']].map(([n,label])=>`<span><b>${n}</b>${label}</span>`).join('')}</div>`:''}
      <p>${!enabled()?'La medición está desactivada en este navegador. ':!profile.learning?'El historial no influye en tus recomendaciones. ':'Se consideran hasta 90 días y 1.000 temas recientes. Pesan más los últimos 7 días. Las Jam quedan afuera. '}Tus favoritos, playlists y estilos elegidos también cuentan.</p>
      <a class="tp-stats-link" href="/?estadisticas=1&amp;audiencia=yo">Ver mis estadísticas ${icon('right',16)}</a>
      <details><summary>Aprendizaje y privacidad</summary>
      <p>Una escucha completa cubre el 90 % del tema. «Elegidas por vos» cuenta reproducciones que iniciaste tocando una canción desde la versión 25. Varias escuchas breves de menos de 15 segundos pueden bajar su prioridad. «Menos de esta» la excluye.</p>
      <p>Las cifras corresponden a temas disponibles de tu perfil. Podés pausar el uso del historial o reiniciar desde hoy. La medición de estadísticas se controla en Ajustes.</p>
      <div class="actions">${btn('taste-learning',profile.learning?'Dejar de usar mi historial':'Usar mi historial','history')}
      ${btn('taste-reset','Reiniciar aprendizaje','refresh')}</div></details></section>`:''}`
    return info+`<section class="home-block tp-picks">
      <div class="head-row"><h2>${m.known?'Hecho para vos':'Para explorar'}</h2>
        ${compact?'<button class="text-btn" data-action="taste">Mis gustos</button>':m.picks.length?btn('play-set','Reproducir','play','taste','primary play-set'):''}</div>
      <div class="tp-grid">${m.picks.slice(0,compact?4:24).map(p=>{
        const t=tracks().get(p.id)
        return `<div class="tp-pick" data-track="${h(p.id)}">
          <button ${cmd('song',p.id)} data-scope="taste" aria-label="Reproducir ${h(t.title)} de ${h(t.artist)}">
            ${art(t)}<span class="meta"><b>${h(t.title)}</b><span>${h(t.artist)}</span><small class="clip">${h(p.why)}</small></span>
          </button>${heart(p.id)}${lessButton(p.id)}</div>`
      }).join('')||'<p class="minor">No hay más temas para sugerir. Tu selección se renueva con el catálogo.</p>'}</div></section>`
  }
  function action(a,id){
    if(a==='public-more')return browse(true)
    if(a==='public-refresh')return browse(false,true)
    if(a==='taste-reload')return refresh(true)
    if(a==='taste-genre'){
      const genres=profile.genres.includes(id)?profile.genres.filter(x=>x!==id):[...profile.genres,id]
      if(genres.length>12)return toast('Podés elegir hasta 12 géneros.')
      if(saving)return toast('Guardando el cambio anterior…')
      return save({genres})
    }
    if(a==='taste-learning')return save({learning:!profile.learning})
    if(a==='taste-reset')ask('Reiniciar aprendizaje','Se dejarán de usar las escuchas anteriores. Conservás tus estadísticas, favoritos, estilos elegidos y playlists.','Reiniciar',()=>save({reset:true}))
  }
  return {section,gallery,action,refresh,browse,publicLists:()=>({pages,next,problem,browsing,loaded:!!listRead}),affinity:()=>guest?null:build().affinity}
}
