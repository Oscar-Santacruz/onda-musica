import qrcode from './vendor/qr.js?v=11'
import {request} from './cloud.js?v=11'
import {scoped} from './account.js?v=11'
import {clean} from './search.js?v=9'

export function playerQR(url){
  const {protocol,origin,hostname}=new URL(url)
  if(protocol!=='https:'||['localhost','127.0.0.1','[::1]'].includes(hostname))return ''
  return inviteQR(origin+'/',true)
}
export function inviteQR(url,player=false){
  const qr=qrcode(0,'M')
  qr.addData(url);qr.make()
  const n=qr.getModuleCount(),size=n+8
  let path=''
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))path+=`M${x+4} ${y+4}h1v1h-1z`
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${player?'Código QR para abrir Música en el celular':'Escaneá para unirte a la Jam'}" viewBox="0 0 ${size} ${size}" width="${size*8}" height="${size*8}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path fill="#111" d="${path}"/></svg>`
}
const post=data=>request('/api/jam',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)},14000)
const unique=()=>crypto.randomUUID()
export const safeTracks=tracks=>tracks.filter(t=>t&&(t.suggest!==false||t.demo)&&t.title&&!/(?:\d[\s()+.-]*){8,}|@|https?:|www\.|whats(app)?\b/i.test(t.title+' '+t.artist+' '+t.category))
const share=t=>({id:t.id,title:t.title,artist:t.artist,category:t.category})
export function partyStudio({guest,library,signInLink,output,get,prefs,lists,esc,icon,art,meta,toast,ask,saveList,fillSongs,beforeStart,canSend}){
  let root,room,code='',token='',timer,generation=0,count=14,filter='',checked=false,syncing=false,working=false
  let armed=false,waiting=false,current='',duck=null,screen=false,lock=null,cacheQR='',lastURL='',transition=0
  const here=()=>root?.isConnected
  const $=s=>root?.querySelector(s)
  const link=()=>location.origin+'/?jam='+room.code
  const qr=()=>{if(lastURL!==link()){lastURL=link();cacheQR=inviteQR(lastURL)}return cacheQR}
  const action=(k,text,symbol='',style='',id='')=>`<button class="btn ${style}" type="button" data-j="${k}" data-num="${esc(id)}">${symbol?icon(symbol,17):''}${esc(text)}</button>`
  const quick=(name,k,symbol,n)=>`<button type="button" class="ico" data-j="${k}" data-num="${esc(n)}" aria-label="${esc(name)}" title="${esc(name)}">${icon(symbol,19)}</button>`
  function disarm(){
    armed=false;waiting=false;current='';transition++
    if(duck)talk()
    update()
  }
  function identity(){
    if(!code)return {}
    return {guest:true,token}
  }
  function nextPoll(ms){
    clearTimeout(timer)
    if(room&&(here()||armed))timer=setTimeout(poll,ms??(document.hidden&&!armed?14000:armed?2300:3500))
  }
  async function poll(){
    if(syncing||!room||(!here()&&!armed))return
    syncing=true
    try{
      await send('sync',{version:room.version})
      if($('[data-net]'))$('[data-net]').textContent='En vivo'
    }catch(e){
      if([403,404].includes(e.status))closed(e.message)
      else if($('[data-net]'))$('[data-net]').textContent='Reconectando…'
    }finally{syncing=false;nextPoll()}
  }
  function closed(message){
    room=null;generation++;clearTimeout(timer);disarm();exitScreen()
    if(here())root.innerHTML=`<section class="studio-box"><h2>Jam terminada</h2><p>${esc(message)}</p>
      <button class="btn" data-action="home">Inicio</button>${code?'':action('new','Crear otra Jam','plus','primary')}</section>`
    else toast(message)
  }
  async function send(action,fields={}){
    const gen=generation,session=room?.code||code
    const data=await post({action,code:session,...identity(),...fields})
    if(generation!==gen||session!==(room?.code||code))return
    if(data.closed){closed('La invitación dejó de funcionar.');return}
    if(data.empty){setup();return}
    if(data.same||room&&data.version<room.version)return
    const reset=!room||room.code!==data.code
    room={...room,...data}
    if(here()){
      if(reset||!$('[data-queue]'))live()
      else patch()
    }
    if(waiting&&armed&&!working&&room.host&&room.queue.some(t=>t.approved))advance()
    nextPoll()
  }
  const notice=message=>{
    const tip=$('[data-error]')
    if(tip)tip.textContent=message
    else toast(message)
  }
  function run(task){
    return task().catch(e=>{
      if(e.status===404&&room)closed(e.message)
      else{notice(e.message);if(room)nextPoll(300)}
    })
  }
  function mount(el,key){
    root=el
    if(key!==code){
      disarm();room=null;generation++;clearTimeout(timer);exitScreen();checked=false;filter='';count=14
    }
    code=key
    root.onclick=e=>{
      const button=e.target.closest('[data-j]')
      if(button&&!button.disabled)run(()=>act(button.dataset.j,button.dataset.num,button))
    }
    root.onsubmit=e=>{e.preventDefault();e.stopPropagation();run(()=>submit(e.target))}
    root.oninput=e=>{
      if(e.target.name==='filter'){filter=e.target.value;count=14;results()}
      if(e.target.name==='scope')preview()
    }
    root.onchange=e=>{
      if(e.target.closest('[data-settings]'))run(async()=>{
        const s=room.settings,k=e.target.name
        const value=e.target.type==='checkbox'?e.target.checked:k==='limit'?+e.target.value:e.target.value
        try{await send('settings',{...s,[k]:value})}catch(err){patch();throw err}
      })
    }
    if(room){live();poll();return}
    if(code){
      if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(code))return closed('La invitación no es válida.')
      const key=scoped('music-jam-'+code)
      let prior
      try{prior=JSON.parse(sessionStorage.getItem(key))}catch{}
      token=prior?.token||unique()
      root.innerHTML=`<div class="studio-hero sound-party"><div class="eyebrow">${icon('jam',20)} INVITACIÓN</div><h1>Sumate a la Jam</h1>
        <p>Elegí canciones y votá por la próxima. La música suena en el equipo del anfitrión.</p></div>
        <form class="studio-box" data-join><label for="nickname">Tu nombre en la fiesta</label>
        <input id="nickname" name="alias" maxlength="26" required class="field" placeholder="Apodo visible para el grupo" value="${esc(prior?.alias||(!guest&&prefs.profile!=='Mi perfil'?prefs.profile:''))}">
        <button type="submit" class="btn primary">${guest?'Entrar como invitado':'Entrar con mi perfil'}</button>
        ${guest?signInLink(false,'/?jam='+code):'<p>Conectado con ChatGPT. Solo se muestra tu apodo.</p>'}
        <span data-error role="alert"></span></form>`
      if(prior?.alias)run(()=>send('join',{alias:prior.alias}))
    }else if(guest||checked)setup()
    else{
      root.innerHTML='<p role="status">Buscando tu Jam…</p><p data-error></p>'+action('new','Reintentar')
      run(()=>send('mine'))
    }
  }
  function choices(){
    const all=safeTracks(library())
    const own=all.filter(t=>!t.demo),base=own.length?own:all
    const map=new Map(all.map(t=>[t.id,t]))
    const list=ids=>[...new Set(ids)].map(id=>map.get(id)).filter(Boolean)
    return [{name:own.length?'Mi biblioteca':'Música de muestra',tracks:base},
      {name:'Favoritos',tracks:list(prefs.favs)},...lists().map(l=>({name:l.name,tracks:list(l.ids)}))
    ].filter(l=>l.tracks.length).map(l=>({...l,tracks:l.tracks.slice(0,500)}))
  }
  function setup(){
    checked=true
    if(!here())return
    const scopes=choices()
    root.innerHTML=`<div class="studio-hero sound-party"><div class="eyebrow">${icon('jam',21)} MODO FIESTA</div>
      <h1>Jam con QR</h1><p>Vos elegís dónde suena la música. Tus invitados escanean el QR, piden temas y votan desde el celular.</p></div>
      <div class="jam-setup"><div class="studio-box">
      ${guest?'<h2>Organizá tu fiesta</h2><p>Iniciá sesión para elegir las canciones de tu biblioteca y administrar la cola de invitados.</p>'+signInLink(false,'/?fiesta=1'):
      !scopes.length?'<p>Necesitás canciones identificadas para abrir la sala.</p><button class="btn primary" data-action="import">Importar música</button>':
      `<form data-create><label>Nombre de la fiesta<input class="field" name="title" required value="Mi fiesta" maxlength="50"></label>
        <label>Repertorio<select name="scope" class="field">${scopes.map((s,i)=>`<option value="${i}">${esc(s.name)} · ${s.tracks.length}</option>`).join('')}</select></label>
        <details><summary>Ver qué se compartirá</summary><div class="preview-songs" data-preview></div></details>
        <label class="studio-check"><input type="checkbox" name="moderate">Aprobar los pedidos antes de que suenen</label>
        <label class="studio-check"><input type="checkbox" name="consent" required>Compartir títulos, artistas y géneros con quienes tengan el enlace. El audio queda en mi cuenta.</label>
        <button class="btn primary" type="submit">${icon('jam',17)}Crear Jam</button><span data-error role="alert"></span></form>`}
      </div><div class="studio-box"><h2>En la fiesta</h2><p>Hasta 80 invitados. La invitación vence a las 8 horas o cuando cerrás la sala.</p>
        <p>Mantené abierta la pestaña del anfitrión. Para usar parlantes conectados a otra PC, elegí esa salida en Dispositivos.</p>
        <button class="btn" data-action="devices">${icon('connect',19)}Elegir salida</button>
        <button class="btn" data-action="mixer">${icon('wave',19)}Mesa DJ de tres pistas</button></div></div>`
    if($('[data-create]')){
      $('[data-create]').scopes=scopes
      preview()
    }
  }
  function preview(){
    const form=$('[data-create]')
    if(!form)return
    $('[data-preview]').innerHTML=form.scopes[+form.elements.scope.value].tracks.map(t=>`<div>${esc(t.title)} · ${esc(t.artist)}</div>`).join('')
  }
  async function submit(form){
    const data=new FormData(form),button=form.querySelector('[type=submit]')
    if(!button||button.disabled)return
    button.disabled=true
    try{
      if(form.hasAttribute('data-join')){
        const alias=String(data.get('alias')).trim()
        if(!alias)return notice('Escribí un apodo.')
        await send('join',{alias})
        if(room)try{sessionStorage.setItem(scoped('music-jam-'+code),JSON.stringify({alias,token}))}catch{}
      }else if(form.hasAttribute('data-create')&&data.has('consent')){
        const tracks=form.scopes[+data.get('scope')].tracks.map(share)
        await send('create',{tracks,name:data.get('title'),moderate:data.has('moderate'),consent:'titles-only-v1'})
      }
    }finally{button.disabled=false}
  }
  function live(){
    const {name,host,alias,expires}=room
    root.innerHTML=`<div class="jam-title"><div><div class="eyebrow">${icon('jam',17)} JAM · <span data-net>En vivo</span></div>
      <h1>${esc(name)}</h1><p><span data-people></span> · ${host?'Anfitrión':esc(alias)} · Hasta las ${new Date(expires).toLocaleTimeString('es-PY',{hour:'2-digit',minute:'2-digit'})}</p></div>
      ${host?action('screen','Pantalla de fiesta','expand'):''}</div>
      <div class="jam-top">
      ${host?`<div class="jam-invite">${qr()}<div><h3>Escaneá para entrar</h3>
        ${action('link','Copiar enlace','link')}${navigator.share?action('share','Compartir','community'):''}
        <input hidden class="field" readonly aria-label="Enlace de invitación" value="${esc(link())}" data-url></div></div>`:''}
      <div class="studio-box jam-play"><div data-playing></div>
      ${host?`<div class="studio-actions"><span data-main></span>${action('next','Siguiente','next')}
        ${action('talk','Hablar','mic')}<button class="btn" type="button" data-action="devices">${icon('connect',17)}<span data-output></span></button></div>
        <p data-hint class="minor"></p>`:'<p>Los votos cambian la cola del anfitrión. El audio se escucha en la fiesta.</p>'}</div></div>
      <div data-error role="status"></div>
      ${host?`<details class="studio-notes" data-settings><summary>Controles de la fiesta</summary>
        <div class="jam-options">
          <label>Orden de la cola<select class="field" name="order"><option value="votes">Más votadas primero</option><option value="fifo">Orden de llegada</option></select></label>
          <label>Pedidos activos por persona<select class="field" name="limit">${[1,2,3,5,10].map(n=>`<option>${n}</option>`).join('')}</select></label>
          ${[['moderate','Aprobar cada pedido'],['accept','Aceptar pedidos y votos'],['locked','Cerrar la entrada a invitados nuevos']].map(([k,label])=>`<label class="studio-check"><input name="${k}" type="checkbox">${label}</label>`).join('')}
        </div><div data-guests></div>
        <div class="studio-actions">${action('history','Guardar lo que sonó','list')}${action('rotate','Renovar QR','refresh')}${action('close','Cerrar Jam','close','danger')}</div></details>`:''}
      <div class="jam-grid">
      <section><div class="head-row"><h2>Cola <span data-size></span></h2>${host?action('fill','Completar con DJ','wave'):''}</div><p data-rule></p><div data-queue></div></section>
      <section><div class="head-row"><h2>${host?'Sumar canciones':'Pedir una canción'}</h2></div>
      <input class="field" aria-label="Buscar en la fiesta" name="filter" autocomplete="off" type="search" value="${esc(filter)}" placeholder="Título, artista o género"><div data-results></div></section>
      </div>
      <div class="dance-screen" hidden data-screen></div>`
    patch()
  }
  function patch(){
    if(!here()||!room||!$('[data-queue]'))return
    const {queue,guests,host,settings:s,people,tracks}=room
    $('[data-people]').textContent=guests+' '+(guests===1?'invitado':'invitados')
    $('[data-size]').textContent=queue.length||''
    $('[data-rule]').textContent=(s.accept?'':'Pedidos en pausa · ')+(s.order==='votes'?'Por votos':'Por llegada')+' · Máximo '+s.limit+' por invitado'+(s.moderate?' · Con aprobación':'')
    if(host){
      for(const [name,v] of Object.entries(s)){
        const node=$('[name="'+name+'"]')
        if(typeof v==='boolean')node.checked=v
        else node.value=String(v)
      }
      $('[data-guests]').innerHTML=people.length?`<details><summary>Invitados (${guests})</summary>${people.map(m=>`<div class="guest-line">${esc(m.alias)} ${action('block','Quitar','','',m.key)}</div>`).join('')}</details>`:''
    }
    $('[data-queue]').innerHTML=queue.map(({song:n,votes,voted,by,approved,first})=>`<div class="jam-row">
      <button type="button" data-j="vote" data-num="${n}" class="vote ${voted?'voted':''}" aria-label="Votar por ${esc(tracks[n].title)}" aria-pressed="${voted}" ${!host&&!s.accept?'disabled':''}>${icon('up',16)}${votes}</button>
      <span class="meta"><b>${esc(tracks[n].title)}</b><span>${esc(tracks[n].artist)}</span>
        <small>${first?'Fijada · ':!approved?'Pendiente · ':''}${esc(by)}</small></span>
      ${host?`<div class="jam-actions">${approved?quick('Reproducir ahora','take','play',n)+quick('Fijar como siguiente','first','next',n):quick('Aprobar','approve','check',n)}
        ${quick('Quitar','drop','close',n)}</div>`:''}
      </div>`).join('')||'<div class="studio-notes"><b>La cola está vacía</b><p>Elegí un tema del repertorio para empezar.</p></div>'
    results();update()
  }
  function results(){
    if(!room||!$('[data-results]'))return
    const q=clean(filter).split(/\s+/).filter(Boolean),pending=new Set(room.queue.map(r=>r.song))
    const matches=room.tracks.map((t,n)=>({t,n})).filter(({t})=>q.every(w=>clean(t.title+' '+t.artist+' '+t.category).includes(w)))
    $('[data-results]').innerHTML=matches.slice(0,count).map(({t,n})=>`<div class="jam-row">${meta(t)}
      ${room.now===n?'<small>Ahora</small>':pending.has(n)?'<small>En cola</small>':room.host||room.settings.accept?quick('Agregar '+t.title,'add','plus',n):'<small>En pausa</small>'}</div>`).join('')+
      (matches.length>count?action('more','Ver más'):!matches.length?'<p>Sin coincidencias en el repertorio.</p>':'')
  }
  function update(type,id){
    if(armed&&type==='playing'&&current&&id!==current&&!working)disarm()
    if(!room||!here()||!$('[data-playing]'))return
    const p=output(),t=room.tracks[room.now]
    const active=armed&&t?.id===p.id&&!waiting
    $('[data-playing]').innerHTML=`<div class="seed-card">${t&&room.host?art(get(t.id)||t):icon('wave',36)}<span class="meta"><small>${t?'En la fiesta':'Jam'}</small>
      <b>${esc(t?.title||'Esperando el primer tema')}</b><span>${esc(t?.artist||'Agregá canciones a la cola')}</span></span></div>`
    if(room.host){
      $('[data-main]').innerHTML=action('play',working?'Cargando…':active&&p.playing?'Pausar':active?'Continuar':'Reproducir',active&&p.playing?'pause':'play','primary')
      $('[data-output]').textContent=p.name||'Este equipo'
      $('[data-j="talk"]').classList.toggle('chosen',!!duck)
      $('[data-j="talk"]').lastChild.textContent=duck?'Restaurar volumen':'Hablar'
      $('[data-hint]').textContent=duck?'Música atenuada para hacer un anuncio.':waiting?'Reproducción automática en espera de pedidos.':armed?'Avance automático activo. Mantené esta pestaña abierta.':'Usá Reproducir para activar el avance automático.'
    }
    if(screen)drawScreen()
  }
  function talk(){
    if(duck){
      const {player,volume,muted}=duck
      duck=null
      if(player===output())player.volumeTo(volume,muted)
    }else{
      const player=output()
      if(player.muted||!player.volume)return toast('El equipo está silenciado.')
      duck={player,volume:player.volume,muted:false}
      player.volumeTo(Math.min(.16,player.volume*.22))
    }
    update()
  }
  async function advance(n=null,resume=false){
    if(working||!room?.host)return
    const choose=room.queue.find(r=>r.approved&&(n===null||r.song===n))
    const next=resume?room.now:choose?.song
    if(next==null){
      if(!armed||output().playing)return toast('Agregá o aprobá una canción para continuar.')
      waiting=true;current=''
      if(room.now!=null)await run(()=>send('idle',{song:room.now}))
      update();return
    }
    const t=room.tracks[next],p=output()
    if(!get(t.id)||p.remote&&!canSend(t.id)){
      disarm();notice('Esta canción no está disponible en la salida elegida. Sincronizala o elegí otra.');return
    }
    beforeStart();armed=true;working=true;waiting=false;current=t.id
    const serial=++transition
    update()
    try{
      if(!p.remote)p.repeat=0
      const ok=await p.start([t.id],t.id,false,0,true)
      if(serial!==transition||p!==output())return
      if(ok===false||!p.playing){disarm();notice('Revisá el audio del equipo elegido. El pedido sigue en la cola.');return}
      if(!resume)await send('take',{song:next})
      nextPoll()
    }catch(e){disarm();notice(e.message)}
    finally{working=false;update()}
  }
  function ended(){
    if(!armed||!room?.host)return false
    advance();return true
  }
  function skip(){
    if(!armed||!room?.host||current!==output().id)return false
    advance();return true
  }
  function drawScreen(){
    const node=$('[data-screen]')
    if(!node||!room?.host)return
    const t=room.tracks[room.now]
    node.hidden=false
    node.innerHTML=`<div class="screen-main"><div class="eyebrow">${icon('wave',24)} ${esc(room.name)} · ${room.guests} invitados</div>
      <h1>${esc(t?.title||'Sumate a la fiesta')}</h1><h2>${esc(t?.artist)}</h2>
      <div class="eyebrow">Próximas canciones</div>
      ${room.queue.filter(r=>r.approved).slice(0,4).map(r=>`<p>${r.votes} · ${esc(room.tracks[r.song].title)}</p>`).join('')}
      </div><div class="screen-code">${qr()}<h2>Escaneá y pedí un tema</h2></div>${action('exit','Salir','close')}`
  }
  async function wake(){
    if(screen&&!document.hidden&&!lock&&navigator.wakeLock){
      try{
        const active=await navigator.wakeLock.request('screen')
        if(!screen){active.release();return}
        lock=active
        lock.addEventListener('release',()=>{if(lock===active)lock=null})
      }catch{}
    }
  }
  function exitScreen(){
    screen=false
    if($('[data-screen]'))$('[data-screen]').hidden=true
    if(lock){lock.release().catch(()=>{});lock=null}
    document.body.classList.remove('jam-screen')
  }
  async function act(k,v,button){
    const song=+v
    if($('[data-error]'))$('[data-error]').textContent=''
    if(k==='new'){checked=false;mount(root,'');return}
    if(!room)return
    if(k==='more'){count+=28;results();return}
    if(k==='talk'){talk();return}
    if(k==='screen'){screen=true;document.body.classList.add('jam-screen');drawScreen();wake();return}
    if(k==='exit'){exitScreen();return}
    if(k==='history'){
      saveList(room.name+' · En vivo',room.played.map(n=>room.tracks[n].id));return
    }
    if(k==='link'||k==='share'){
      if(k==='share'&&navigator.share){
        try{await navigator.share({title:room.name,url:link()});return}catch(e){if(e.name==='AbortError')return}
      }
      try{await navigator.clipboard.writeText(link());toast('Enlace de Jam copiado.')}
      catch{const field=$('[data-url]');field.hidden=false;field.select()}
      return
    }
    if(k==='close'||k==='block'||k==='rotate'){
      const [title,info,label]={
        close:['Cerrar Jam','La sala y la cola dejarán de estar disponibles. Podés guardar lo que sonó antes de cerrar.','Cerrar Jam'],
        block:['Quitar invitado','Se quitarán sus pedidos y votos.','Quitar'],
        rotate:['Renovar QR','El enlace anterior vencerá y todos tendrán que volver a entrar. Se conservan los pedidos aprobados.','Renovar QR']
      }[k]
      ask(title,info,label,()=>run(async()=>{
        if(k==='close'&&armed&&current===output().id)output().pause()
        await send(k,k==='block'?{member:v}:{})
      }))
      return
    }
    if(k==='play'){
      if(working)return
      if(armed&&current===output().id&&!waiting){output().toggle();return}
      if(room.now!=null&&!waiting)return advance(room.now,true)
      return advance()
    }
    if(k==='take'||k==='next')return advance(k==='next'?null:song)
    button.disabled=true
    try{
      if(k==='fill'){
        const used=new Set([...room.queue.map(r=>r.song),room.now,...room.played.slice(-10)])
        const indices=new Map(room.tracks.map((t,i)=>[t.id,i]))
        const tracks=room.tracks.filter((t,i)=>!used.has(i)).map(t=>get(t.id)).filter(t=>t&&(!output().remote||canSend(t.id)))
        const songs=fillSongs(tracks).map(t=>indices.get(t.id))
        if(songs.length)await send('fill',{songs})
        else toast('No hay más canciones nuevas disponibles.')
      }else if(k==='vote')await send('vote',{song,on:!room.queue.find(q=>q.song===song)?.voted})
      else if(['first','approve','drop','add'].includes(k))await send(k,{song})
    }finally{button.disabled=false}
  }
  document.addEventListener('keydown',e=>{if(screen&&e.key==='Escape'){e.stopImmediatePropagation();exitScreen()}},true)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(screen)wake();if(room)poll()}})
  return {mount,update,ended,skip,disarm,get active(){return armed&&room?.host},get name(){return room?.name},unmount:()=>{if(screen)exitScreen()}}
}
