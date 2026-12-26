import {icon} from './icons.js?v=18'
import {canRoute,pickOutput} from './audio-system.js?v=18'

let install
export function installPrompt(host=window){
  host.addEventListener('beforeinstallprompt',e=>{e.preventDefault();install=e})
  host.addEventListener('appinstalled',()=>{install=null})
}
const safe=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
export function openAccess({dialog,openModal,top,audio,guest,signin}){
  const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone
  const ios=/iP(hone|ad|od)/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1
  const line=(action,glyph,name,help)=>`<button type="button" class="access-line" data-action="${action}">${icon(glyph,23)}<span><b>${name}</b><small>${help}</small></span>${icon('right',16)}</button>`
  openModal('access',top('Música en tus equipos')+`<div class="access-hub">
    <div class="access-phone-card">${icon('phone',26)}<div><b>${installed?'App instalada':'En el celular'}</b>
    <p>${installed?'Abrí Música desde el inicio.':ios?'En Safari, tocá Compartir, Agregar a Inicio y Abrir como app web.':'Desde el menú del navegador, elegí Instalar aplicación o Agregar a Inicio. En el iPhone, usá Compartir en Safari.'}</p>
    ${!installed&&install?'<button class="btn primary" data-install>Instalar Música</button>':''}</div></div>
    ${line('car-mode','car','Modo auto','Controles grandes para el teléfono o la radio con navegador')}
    ${line('watch-mode','watch','Modo reloj','Reproductor compacto y control remoto')}
    ${line('downloads','download','En este dispositivo','MP3 propios guardados para escuchar sin conexión')}
    ${line('devices','connect','Control remoto','Usá la misma cuenta en ambos equipos')}
    ${canRoute(audio)?'<button type="button" class="access-line" data-cast>'+icon('airplay',23)+'<span><b>Salida de audio</b><small>Ver los receptores disponibles en el sistema</small></span>'+icon('right',16)+'</button>':''}
    <p class="minor" role="status"></p>
    <details><summary>Conectar el auto o el reloj</summary>
      <p>Con el auto estacionado, enlazá el celular por Bluetooth, seleccioná la fuente de audio Bluetooth de la radio e iniciá un MP3.</p>
      <p>En el Apple Watch elegí tu iPhone en Ahora Suena. En relojes con navegador, abrí el enlace del modo reloj. Usá el menú de la esfera para elegir música o controlar otro equipo.</p>
      <p>Con la misma cuenta, iniciá una canción en un equipo y abrí Música en el otro. La barra de reproducción controla al que está sonando. Para mover el audio, elegí Dispositivos y Escuchar aquí.</p>
      ${guest?signin(false,'/?equipos=1'):''}
    </details>
    <div class="access-copy"><button data-copy="auto">${icon('link',16)} Enlace del auto</button><button data-copy="reloj">${icon('link',16)} Enlace del reloj</button></div>
    </div>`)
  const hub=dialog.querySelector('.access-hub')
  const note=msg=>hub.querySelector('[role=status]').textContent=msg
  hub.onclick=async e=>{
    const b=e.target.closest('button')
    if(!b)return
    if(b.hasAttribute('data-install')&&install){
      const event=install;install=null;b.hidden=true
      try{await event.prompt();if((await event.userChoice).outcome==='accepted')note('Instalación solicitada.')}catch{note('Usá el menú del navegador para instalar Música.')}
    }
    if(b.hasAttribute('data-cast'))try{await pickOutput(audio)}catch(e){if(e.name!=='AbortError')note('Usá la salida de audio del sistema.')}
    if(b.dataset.copy){
      const url=location.origin+'/?'+b.dataset.copy+'=1'
      try{await navigator.clipboard.writeText(url);note('Enlace copiado.')}catch{note(url)}
    }
  }
}

// Both views reuse the active player. They never open a second audio stream.
export function openPortable(root,{mode,current,exit,next,choices,peers,selectPeer,local,login,offline=false}){
  const wrist=mode==='reloj'
  const button=(action,label,glyph,cls='')=>`<button type="button" data-port="${action}" class="${cls}" aria-label="${label}">${icon(glyph,28)}</button>`
  root.className='portable '+(wrist?'wrist':'drive')
  root.innerHTML=`<section class="port-stage">
    <div class="port-head">${button('exit','Salir del modo','down')}
      <span>${icon(wrist?'watch':'car',19)}<b data-output></b></span>
      ${button('library','Elegir música','list')}
    </div>
    <div class="port-sleeve"><img alt="" draggable="false"></div>
    <div class="port-main">
      <div class="port-title"><h1></h1><p></p></div>
      <div class="port-time"><div><i></i></div><span></span><span></span></div>
      <div class="port-buttons">${button('prev','Anterior','prev')}${button('toggle','Reproducir','play','port-toggle')}${button('next','Siguiente','next')}</div>
    </div>
    <div class="port-foot">
      <button data-port="output">${icon('connect',22)}<span data-target>Salida</span></button>
      ${button('shuffle','Aleatorio','shuffle')}
      ${button('repeat','Repetir','repeat')}
      ${wrist?'':button('library','Elegir playlist','list')}
    </div>
    ${wrist?'<button data-port="library" class="port-menu" aria-label="Música y equipos">'+icon('dots',24)+'</button>':''}
    <div class="port-notice" role="status" hidden></div>
  </section><section class="port-picker" hidden><div class="port-picker-head">${button('back','Volver','down')}<b></b></div><div class="port-options"></div></section>`
  const $=s=>root.querySelector(s),stage=$('.port-stage'),picker=$('.port-picker'),notice=$('[role=status]')
  let lastCover,lastTitle,playing,items=[],version=0,timer
  const art=$('.port-sleeve img'),fallback='/img/onda.png'
  art.onerror=()=>{if(art.getAttribute('src')!==fallback)art.src=fallback}
  function progress(){
    const p=current(),duration=p.duration||0,elapsed=Math.max(0,p.elapsed||0)
    const pct=duration?Math.min(100,100*elapsed/duration):0
    root.style.setProperty('--progress',pct.toFixed(2)+'%')
    $('.port-time span').textContent=clock(elapsed)
    $('.port-time span:last-child').textContent=clock(duration)
  }
  function refresh(light=false){
    if(!root.isConnected)return
    progress()
    if(light)return
    const p=current(),t=p.track,cover=t?.cover||fallback
    const title=t?.title||'Elegí música'
    if(lastCover!==cover){lastCover=cover;art.src=cover}
    if(lastTitle!==title){lastTitle=title;$('h1').textContent=title}
    $('.port-title p').textContent=t?.artist||(wrist?'Tocá el menú':'Elegí una lista para empezar')
    $('[data-output]').textContent=offline?'Sin conexión':p.remote?p.name:wrist?'Música':'Modo auto'
    $('[data-target]').textContent=p.remote?p.name:'Salida'
    const toggle=$('.port-toggle')
    if(playing!==p.playing){
      playing=p.playing
      toggle.innerHTML=icon(playing?'pause':'play',42)
      toggle.setAttribute('aria-label',playing?'Pausar':'Reproducir')
    }
    for(const k of ['prev','next'])$('[data-port='+k+']').disabled=!t
    $('[data-port=shuffle]').setAttribute('aria-pressed',String(!!p.shuffle))
    const repeat=$('[data-port=repeat]')
    repeat.setAttribute('aria-pressed',String(!!p.repeat))
    repeat.innerHTML=icon(p.repeat===2?'one':'repeat',24)
  }
  function back(){
    version++;picker.hidden=true;stage.hidden=false;refresh()
  }
  function message(text){
    clearTimeout(timer)
    notice.textContent=text
    notice.hidden=false
    timer=setTimeout(()=>notice.hidden=true,3800)
  }
  function options(label,rows){
    version++
    items=rows
    $('.port-picker-head b').textContent=label
    $('.port-options').innerHTML=rows.map((r,i)=>r.login?`<a href="${safe(login)}" target="_top">${icon('connect',23)}<span>Iniciar sesión<small>Para controlar otro equipo</small></span></a>`:`<button type="button" data-opt="${i}" ${r.run?'':'disabled'}>${icon(r.glyph||'list',23)}<span>${safe(r.title)}${r.sub?'<small>'+safe(r.sub)+'</small>':''}</span></button>`).join('')
    picker.hidden=false;stage.hidden=true;picker.scrollTop=0
  }
  function library(){
    const rows=choices().filter(r=>r.ids.length).map(r=>({
      title:r.title,glyph:r.glyph,sub:r.ids.length+' '+(r.ids.length===1?'tema':'temas'),run:()=>{
        back()
        const p=current()
        p.start(r.ids,null,p.shuffle)
      }}))
    if(!rows.length)rows.push({title:'Sin canciones disponibles',glyph:'note'})
    if(wrist){
      rows.unshift({title:'Salida de audio',glyph:'connect',run:outputs})
      rows.push({title:'Aleatorio',glyph:'shuffle',run:()=>{current().toggleShuffle();back()}},{title:'Salir',glyph:'down',run:exit})
    }
    options('Tu música',rows)
  }
  async function outputs(){
    const p=current()
    const rows=[]
    if(p.remote)rows.push({title:'Dejar el control remoto',sub:'El otro equipo sigue sonando',glyph:'phone',run:()=>{local();back()}})
    else{
      if(canRoute(p.audio))rows.push({title:'Elegir salida',sub:'AirPlay o receptor compatible',glyph:'airplay',run:async()=>{
        back()
        try{await pickOutput(p.audio)}catch(e){if(e.name!=='AbortError')message('Elegí el receptor desde el sistema.')}
      }})
      rows.push({title:'Bluetooth',glyph:'volume',sub:'Se elige en los ajustes del equipo'})
    }
    if(login)rows.push({login:true})
    options('Salida',rows)
    if(peers){
      const turn=version
      try{
        const devices=await peers()
        if(turn!==version||!root.isConnected)return
        if(!devices.length)rows.push({title:'Sin otros equipos',sub:'Abrí Música con la misma cuenta en el otro equipo',glyph:'connect'})
        for(const d of devices)rows.unshift({title:d.label,sub:d.playing?'Controlar · Suena':'Controlar · En pausa',glyph:'device',run:async()=>{
          back();await selectPeer(d.id);refresh()
        }})
      }catch{if(turn!==version)return;rows.push({title:'Sin conexión remota',glyph:'connect'})}
      options('Salida',rows)
    }
    if(wrist)options('Salida',rows.concat({title:'Tu música',glyph:'list',run:library}))
  }
  root.onclick=e=>{
    const b=e.target.closest('button')
    if(!b||b.disabled)return
    const k=b.dataset.port,p=current()
    if(b.hasAttribute('data-opt')){items[Number(b.dataset.opt)]?.run?.();return}
    if(k==='exit')exit()
    else if(k==='back')back()
    else if(k==='library')library()
    else if(k==='output')outputs()
    else if(k==='toggle')p.track?p.toggle():library()
    else if(k==='prev')p.previous()
    else if(k==='next')next()
    else if(k==='shuffle'){p.toggleShuffle();refresh()}
    else if(k==='repeat'){p.repeat=(p.repeat+1)%3;p.save();refresh()}
  }
  refresh()
  return {refresh,message}
}
