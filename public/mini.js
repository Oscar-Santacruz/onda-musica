// A view of the current player. The audio, queue, focus and remote session
// always belong to the original tab, even in the fallback popup.
export function miniPlayer({output,icon,clock,coverURL,artHue,isFavorite,action,visibility,artFallback}){
  let box,win,opening=false,resize,kind='',noteTimer,previous='',drag='',volumeDrag=false
  const asset=file=>new URL(file,document.baseURI).href
  const visible=()=>!!box&&(!win||!win.closed)
  const find=k=>box.querySelector('[data-mini="'+k+'"]')
  const control=(name,glyph,title,size=20)=>`<button type="button" data-mini="${name}" aria-label="${title}" title="${title}">${icon(glyph,size)}</button>`
  const template=()=>`<div class="mini-art">
    <img class="mini-halo" alt=""><img class="mini-cover" alt="" draggable="false">
    <div class="mini-shade"></div>
  </div>
  <div class="mini-tools">${control('mode','compact','Modo barra',18)}
    <button type="button" hidden data-mini="fit">${icon('mini',17)}Tamaño mini</button>
    <span></span>${control('float','mini','Abrir ventana flotante',19)}${control('close','close','Cerrar minirreproductor')}</div>
  <div class="mini-info">
    <div class="mini-name" aria-live="polite" aria-atomic="true"><strong></strong><small></small></div>
    ${control('favorite','plus','Agregar a favoritos',18)}
  </div>
  <button type="button" data-mini="devices">${icon('connect',15)}<span></span></button>
  <div class="mini-controls">
    <div class="mini-volume">${control('mute','volume','Silenciar',18)}
      <input aria-label="Volumen" type="range" min="0" max="100" value="76" data-mini="volume"></div>
    <div class="mini-play">
      ${control('prev','prev','Anterior',19)}
      ${control('toggle','play','Reproducir',22)}
      ${control('next','next','Siguiente',19)}
    </div>
    <time></time>
  </div>
  <input aria-label="Posición de reproducción" data-mini="seek" type="range" min="0" max="1000" value="0">
  <span class="mini-note" role="status" hidden></span>`
  function mark(){
    for(const b of document.querySelectorAll('[data-action="mini"]')){
      b.classList.toggle('on',visible())
      b.setAttribute('aria-pressed',String(visible()))
    }
    visibility(visible())
  }
  function clear(){
    clearTimeout(noteTimer)
    if(win&&resize)win.removeEventListener('resize',resize)
    box?.remove()
    box=win=resize=null
    previous=drag=kind=''
    volumeDrag=false
    mark()
  }
  function close(){
    const old=win
    clear()
    if(old&&!old.closed)old.close()
  }
  function message(text){
    if(!visible())return
    const note=box.querySelector('.mini-note')
    note.textContent=text
    note.hidden=false
    clearTimeout(noteTimer)
    noteTimer=setTimeout(()=>note.hidden=true,3600)
  }
  function button(name,title,glyph,size,pressed){
    const el=find(name)
    if(el.title!==title){
      el.innerHTML=icon(glyph,size)
      el.title=title
      el.setAttribute('aria-label',title)
    }
    if(pressed!==undefined)el.setAttribute('aria-pressed',String(pressed))
  }
  function slider(input,value,text){
    input.value=String(value)
    input.style.setProperty('--done',100*input.value/input.max+'%')
    input.setAttribute('aria-valuetext',text)
  }
  function progress(){
    if(!visible()||drag)return
    const p=output(),duration=p.duration||0,elapsed=Math.min(duration,Math.max(0,p.elapsed||0))
    const seek=find('seek')
    seek.disabled=!duration||!!p.offline
    slider(seek,duration?Math.round(1000*elapsed/duration):0,clock(elapsed)+' de '+clock(duration))
    box.querySelector('time').textContent='−'+clock(duration-elapsed)
  }
  function volume(){
    if(!visible()||volumeDrag)return
    const p=output(),value=Math.round((p.muted?0:p.volume??.76)*100)
    slider(find('volume'),value,value+' %')
    button('mute',p.muted?'Activar sonido':'Silenciar',p.muted?'muted':'volume',18)
  }
  function sync(){
    if(!visible())return
    const p=output(),t=p.track
    const song=t?.title||'Elegí una canción',artist=t?.artist||'Música'
    const cover=t?(t.cover&&coverURL(t))||artFallback?.()||'':'img/onda.png'
    const key=[p.id,song,artist,cover].join('|')
    if(previous!==key){
      previous=key;drag=''
      const title=box.querySelector('strong'),by=box.querySelector('small')
      title.textContent=title.title=song
      by.textContent=by.title=artist
      if(win)win.document.title=song+' · '+artist
      const art=box.querySelector('.mini-art')
      art.style.setProperty('--h',artHue(t))
      art.classList.toggle('mini-record',!cover)
      for(const img of art.querySelectorAll('img')){
        img.onerror=()=>{if(previous===key)art.classList.add('mini-record')}
        if(cover)img.src=asset(cover)
        else img.removeAttribute('src')
      }
    }
    box.classList.toggle('is-paused',!p.playing)
    box.classList.toggle('is-remote',!!p.remote)
    box.classList.toggle('is-offline',!!p.offline)
    const where=p.remote?(p.offline?'Sin conexión con ':p.playing?'Sonando en ':'En pausa en ')+p.name:'Dispositivos'
    const devices=find('devices')
    devices.title=where
    devices.setAttribute('aria-label',p.remote?'Dispositivos · '+where:where)
    devices.querySelector('span').textContent=where
    const on=isFavorite(p.id)
    find('favorite').hidden=!t||!!t.community||!!t.remote
    button('favorite',on?'Quitar de favoritos':'Agregar a favoritos',on?'check':'plus',18,on)
    button('toggle',p.playing?'Pausar':'Reproducir',p.playing?'pause':'play',22)
    for(const name of ['toggle','prev','next','mute','volume'])find(name).disabled=!t||!!p.offline
    progress();volume()
  }
  function setBar(value){
    box.classList.toggle('is-bar',value)
    button('mode',value?'Mostrar portada':'Modo barra',value?'expand':'compact',18,value)
  }
  function changeSize(small=!box.classList.contains('is-bar')){
    try{localStorage.setItem('music-mini-size',small?'bar':'cover')}catch{}
    if(!win){setBar(small);return}
    const w=small?424:320,h=small?100:324
    try{
      // Some window managers impose minimum sizes. The resize event decides
      // which layout actually fits, including after a manual drag.
      win.resizeTo(w+Math.max(0,win.outerWidth-win.innerWidth),h+Math.max(0,win.outerHeight-win.innerHeight))
    }catch{message('Reducí la altura de la ventana para usar la barra.')}
  }
  function key(e){
    if(e.altKey||e.ctrlKey||e.metaKey)return
    if(e.key==='Escape'){e.preventDefault();close();return}
    if(e.target.matches('input'))return
    let operation=''
    if(e.key===' '&&!e.repeat&&!e.target.matches('button:focus-visible'))operation='toggle'
    else if(e.key.toLowerCase()==='m'&&!e.repeat)operation='mute'
    else if(e.key.toLowerCase()==='b'&&!e.repeat){e.preventDefault();changeSize();return}
    else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      const back=e.key==='ArrowLeft'
      if(e.shiftKey)operation=back?'prev':'next'
      else{e.preventDefault();const p=output();p.seek(Math.max(0,Math.min(p.duration,p.elapsed+(back?-10:10))));return}
    }
    if(operation&&!find(operation).disabled){e.preventDefault();action(operation)}
  }
  function bind(){
    box.addEventListener('click',e=>{
      const op=e.target.closest('button')?.dataset.mini
      if(!op)return
      if(op==='close')return close()
      if(op==='float')return open()
      if(op==='mode')return changeSize()
      if(op==='fit')return changeSize(false)
      if(op==='devices'){
        if(win)window.focus()
        if(kind==='inline')close()
      }
      action(op)
    })
    const seek=find('seek'),level=find('volume')
    seek.oninput=()=>{
      const p=output(),elapsed=p.duration*seek.value/1000
      drag=p.id
      slider(seek,seek.value,clock(elapsed)+' de '+clock(p.duration))
      box.querySelector('time').textContent=clock(elapsed)
    }
    seek.onchange=()=>{
      const p=output()
      if(drag===p.id)p.seek(p.duration*seek.value/1000)
      drag=''
    }
    seek.onpointercancel=()=>{drag='';progress()}
    level.oninput=()=>{
      volumeDrag=true
      slider(level,level.value,level.value+' %')
      output().volumeTo(level.value/100,false)
    }
    level.onchange=level.onpointercancel=()=>{volumeDrag=false;output().save()}
    if(win){
      win.addEventListener('keydown',key)
      const handle=win
      win.addEventListener('pagehide',()=>{if(win===handle)clear()},{once:true})
      resize=()=>{
        setBar(win.innerHeight<174)
        find('fit').hidden=win.innerHeight<174||win.innerWidth<535&&win.innerHeight<510
      }
      win.addEventListener('resize',resize)
      resize()
    }else box.addEventListener('keydown',e=>{e.stopPropagation();key(e)})
  }
  function mount(child,mode){
    if(box)clear()
    kind=mode;win=child
    const doc=win?win.document:document
    if(win){
      doc.documentElement.lang='es'
      doc.documentElement.className='mini-window'
      const css=doc.createElement('link')
      css.rel='stylesheet'
      css.href=asset('mini.css?v=24')
      doc.head.append(css)
    }
    box=doc.createElement('section')
    box.className='mini24 mini-'+kind
    box.setAttribute('aria-label','Minirreproductor')
    box.innerHTML=template()
    doc.body.append(box)
    bind();sync();mark()
  }
  async function open(){
    if(opening)return
    if(visible()&&win){try{win.focus()}catch{}return}
    opening=true
    let child,mode='pip'
    try{
      let bar=false
      try{bar=localStorage.getItem('music-mini-size')==='bar'}catch{}
      const width=bar?424:320,height=bar?100:324
      if(window.documentPictureInPicture?.requestWindow&&window.top===window){
        try{child=await window.documentPictureInPicture.requestWindow({width,height,preferInitialWindowPlacement:true})}catch{}
      }
      if(!child&&!matchMedia('(pointer:coarse) and (max-width:710px)').matches){
        mode='popup'
        try{child=window.open('','_blank',`popup=yes,width=${width},height=${height},resizable=yes`)}catch{}
      }
      if(child&&child!==window){
        // Some desktop window managers open at the size of a full tab.
        if(mode==='popup'&&(child.innerWidth>width+100||child.innerHeight>height+100)){
          try{child.resizeTo(width+Math.max(0,child.outerWidth-child.innerWidth),height+Math.max(0,child.outerHeight-child.innerHeight))}catch{}
        }
        mount(child,mode)
      }else{
        mount(null,'inline')
        message('Permití las ventanas emergentes para abrirlo fuera de Música.')
      }
    }catch{
      if(child&&child!==window&&!child.closed)child.close()
      mount(null,'inline')
    }finally{opening=false}
  }
  function preview(){
    if(visible())return
    mount(null,'inline')
    try{if(localStorage.getItem('music-mini-size')==='bar')setBar(true)}catch{}
  }
  window.addEventListener('pagehide',()=>{if(box)close()})
  return {open,preview,close,sync,progress,volume,message,get visible(){return visible()}}
}
