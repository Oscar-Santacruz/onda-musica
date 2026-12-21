import {scoped,profileHeader} from './account.js?v=11'
import {request} from './cloud.js?v=11'
const api='/api/devices'
const post=data=>request(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)},12000)
const deviceName=()=>/iPhone/.test(navigator.userAgent)?'iPhone':/iPad/.test(navigator.userAgent)?'iPad':
  /Android/.test(navigator.userAgent)?'Android':/Windows/.test(navigator.userAgent)?'PC Windows':/Mac/.test(navigator.userAgent)?'Mac':'Navegador'
const storage=(k,v)=>{try{if(v===undefined)return sessionStorage.getItem(scoped('music-'+k));if(!v)sessionStorage.removeItem(scoped('music-'+k));else sessionStorage.setItem(scoped('music-'+k),v)}catch{}}
export function describe(player,allowed=()=>true){
  return {title:player.track?.title||'',artist:player.track?.artist||'',position:player.elapsed||0,
    duration:player.duration||0,playing:player.playing,muted:player.muted,volume:player.volume,
    shuffle:player.shuffle,repeat:player.repeat,track:allowed(player.id)?player.id:'',
    remaining:Math.max(0,(player.queue?.length||0)-(player.pos||0)-1),finished:player.finished||'',
    next:(player.queue||[]).slice(player.pos+1,player.pos+19).map(id=>allowed(id)?id:'')}
}
export async function executeCommand(c,player,available){
  try{
    if(c.op==='pause')player.pause()
    else if(c.op==='volume'||c.op==='mute'){
      const level=c.op==='mute'?player.volume||.76:c.value
      player.volumeTo(level,c.op==='mute'?!player.muted:false)
      if(player.audio&&c.op==='volume'&&level>0&&Math.abs(player.audio.volume-level)>.025){
        player.volume=player.audio.volume;player.save?.();return 'volume'
      }
      player.save?.()
    }else if(c.op==='seek'){if(!player.duration)return 'missing';player.seek(c.value)}
    else if(c.op==='shuffle')player.toggleShuffle()
    else if(c.op==='repeat'){player.repeat=c.value;player.save();player.notify('controls')}
    else if(c.op==='clear')player.clearQueue()
    else if(c.op==='remove')player.remove(player.pos+c.value)
    else if(c.op==='enqueue'||c.op==='soon'){
      if(!(await available(c.track,[c.track])).includes(c.track))return 'missing'
      if(!player.track){player.queue=[c.track];player.base=[c.track];player.jump(0,false)}
      else player.enqueue(c.track,c.op==='soon')
    }else{
      if(c.op==='start'){
        const ids=await available(c.track,c.queue),allowed=new Set(ids)
        if(!allowed.has(c.track))return 'missing'
        const list=c.queue?c.queue.filter(i=>allowed.has(i)):ids
        player.base=[...list];player.queue=[...list];player.shuffle=!!c.shuffle
        if(c.single)player.repeat=0
        player.jump(list.indexOf(c.track),false)
        if(c.value>0)player.seek(c.value)
        await player.play()
      }else if(!player.track)return 'missing'
      else if(c.op==='play')await player.play()
      else if(c.op==='next')await player.jump((player.pos+1)%player.queue.length)
      else if(c.op==='previous')await player.jump((player.pos+player.queue.length-1)%player.queue.length)
      else if(c.op==='jump'&&player.queue[player.pos+c.value])await player.jump(player.pos+c.value)
      else return 'blocked'
      if(!player.playing||player.audio?.paused)return 'blocked'
    }
    return 'ok'
  }catch{return 'blocked'}
}
const errors={volume:'Usá los botones de volumen del equipo que suena.',missing:'El equipo no tiene esta canción. Sincronizá los MP3 primero.',blocked:'Tocá Reproducir una vez en el otro equipo para habilitar el audio.'}
const unique=()=>crypto.randomUUID()
export function deviceControls({player:local,available,esc,clock,icon,toast,openModal,top,dialog,canSend,get,change,notify}){
  const button=document.querySelector('#devices'),bar=document.querySelector('#output-name')
  let self=null,ack=null,pulsing=false,pulseTimer,fastUntil=0,missed=0
  let target=null,waiting=null,view=null,listTimer,watchAt=0,checking=false,selection='',devices=[],sendTrack=''
  let lastTick=0,lastRefresh=0,snapshot,chain=Promise.resolve(),nextTimer,levelTimer,seekTimer,restoring=false
  const online=()=>view?.isConnected&&dialog.open
  const say=msg=>{if(online())view.querySelector('[role=status]').textContent=msg;else toast(msg)}
  const state=()=>target?.state||{}
  const track=()=>get(state().track)||(state().title?{id:'remote',title:state().title,artist:state().artist,remote:true}:null)
  const badge=()=>{
    button.classList.toggle('on',!!(target||self))
    button.title=target?'Sonando en '+target.label:self?'Disponible para tu cuenta':'Dispositivos'
    bar.hidden=!target
    document.body.classList.toggle('remote-output',!!target)
    if(target)bar.innerHTML=icon('connect',16)+'<span>'+esc(target.label)+'</span>'+icon('down',14)
  }
  function forget(){
    self=null;ack=null;clearTimeout(pulseTimer);storage('receiver','');badge()
    if(online())receiver()
  }
  function leave(){
    const old=self
    forget()
    if(old)post({action:'leave',id:old.id}).catch(()=>{})
  }
  async function pulse(){
    clearTimeout(pulseTimer)
    if(!self||pulsing)return
    const from=self
    pulsing=true
    const update=()=>post({action:'pulse',id:from.id,secret:from.secret,state:describe(local,canSend),...ack})
    try{
      const res=await update()
      if(from!==self)return
      missed=0
      if(res.active)fastUntil=Date.now()+20000
      const c=res.command
      if(c&&ack?.ack!==c.id){
        fastUntil=Date.now()+35000
        const result=await executeCommand(c,local,available)
        if(from!==self)return
        ack={ack:c.id,result}
        if(errors[result])toast(errors[result])
        await update()
      }
    }catch(e){
      if(from===self&&(e.status===401||e.status===404||++missed>=4)){
        forget();say('Este equipo quedó fuera de línea. Volvé a habilitarlo.')
      }
    }finally{
      pulsing=false
      if(self)pulseTimer=setTimeout(pulse,Date.now()<fastUntil?850:4800)
    }
  }
  async function enable(label){
    if(self||!label)return
    try{
      if(target)detach()
      self=await post({action:'join',label,state:describe(local,canSend)})
      storage('receiver',self.label)
      missed=0;fastUntil=Date.now()+35000
      badge();receiver();pulse();refresh()
    }catch(e){storage('receiver','');say(e.message);receiver()}
  }
  function localEvent(type){
    if(self&&['playing','controls','finished','volume','track'].includes(type)&&!pulsing){
      clearTimeout(pulseTimer);pulseTimer=setTimeout(pulse,200)
    }
  }
  function detach(){
    selection='';target=null;snapshot=null;watchAt=0
    storage('output','');clearInterval(nextTimer);clearTimeout(levelTimer);clearTimeout(seekTimer)
    if(waiting){waiting.resolve(false);waiting=null}
    change(local);badge();if(online()){receiver();panel()}
  }
  function setTarget(device){
    const initial=target?.id!==device.id
    const old=target?.state
    target=device;selection=device.id;lastRefresh=performance.now()
    const s=device.state
    const titleChanged=initial||old?.track!==s.track||old?.title!==s.title||old?.artist!==s.artist
    const changed=titleChanged||old?.playing!==s.playing||old?.repeat!==s.repeat||old?.shuffle!==s.shuffle
    if(initial){
      snapshot=null
      change(remote);badge();storage('output',device.id)
      clearInterval(nextTimer)
      nextTimer=setInterval(()=>{if(target&&!document.hidden&&s!==null){notify('progress');updatePosition()}},475)
    }
    if(titleChanged||JSON.stringify(old?.next)!==JSON.stringify(s.next))notify('track')
    if(changed)notify(s.playing&&s.track&&get(s.track)?'playing':'controls',s.track)
    if(initial||s.volume!==old?.volume||s.muted!==old?.muted)notify('volume')
    if(!initial&&s.finished&&s.finished!==old?.finished)notify('finished',s.finished)
    if(Date.now()>watchAt){watchAt=Date.now()+15000;post({action:'watch',id:device.id}).catch(()=>{})}
  }
  function schedule(ms){
    clearTimeout(listTimer)
    if(online()||selection)listTimer=setTimeout(refresh,ms??(waiting?470:selection?1550:3900))
  }
  async function refresh(){
    if(checking||!online()&&!selection)return
    checking=true
    try{
      devices=(await request(api,{},9500)).devices;lastTick=Date.now()
      if(selection){
        const found=devices.find(d=>d.id===selection)
        if(!found||found.id===self?.id){detach();say('El otro equipo se desconectó. El audio local sigue en pausa.')}
        else{
          setTarget(found)
          if(waiting&&found.ack===waiting.id){
            const w=waiting;waiting=null
            if(found.result!=='ok')say(errors[found.result]||errors.blocked)
            else if(online())say('Conectado a '+found.label)
            w.resolve(found.result==='ok')
          }
        }
      }
      panel()
    }catch(e){
      if(target&&Date.now()-lastTick>27000)detach()
      if(online())say(e.message)
    }finally{
      if(waiting&&Date.now()>waiting.deadline){waiting.resolve(false);waiting=null;say('No se pudo confirmar la orden. Revisá el equipo.')}
      checking=false;schedule()
    }
  }
  function dispatch(op,value=0,data={}){
    const address=target?.id
    if(!address)return Promise.resolve(false)
    async function issue(){
      if(target?.id!==address)return false
      const id=unique()
      try{
        await post({action:'send',id:address,op,value,requestId:id,...data})
        if(target?.id!==address)return false
        if(online())say('Enviando a '+target.label+'…')
        return await new Promise(resolve=>{
          waiting={id,resolve,deadline:Date.now()+23000}
          schedule(210)
        })
      }catch(e){say(e.message);if(e.status===404)detach();return false}
    }
    chain=chain.then(issue,issue)
    return chain
  }
  function send(ids,first,shuffle=false,value=0,single=false){
    const allowed=ids.filter(canSend)
    if(!allowed.length||first&&!canSend(first)){say('Solo se pueden enviar MP3 sincronizados o demos.');return Promise.resolve(false)}
    if(allowed.length<ids.length)say('Solo se enviarán las canciones sincronizadas.')
    const queue=allowed.slice()
    if(shuffle)for(let i=queue.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[queue[i],queue[j]]=[queue[j],queue[i]]}
    const current=first||queue[0]
    if(shuffle&&first){queue.splice(queue.indexOf(first),1);queue.unshift(first)}
    const segment=queue.length<=500?queue:queue.slice(queue.indexOf(current),queue.indexOf(current)+500)
    snapshot=segment.slice()
    return dispatch('start',value,{track:current,queue:segment,shuffle,single})
  }
  const remote={
    remote:true,get name(){return target?.label||''},get playing(){return !!state().playing},
    get track(){return track()},get id(){return state().track||'remote'},
    get elapsed(){return Math.min(this.duration,(state().position||0)+(this.playing?(performance.now()-lastRefresh)/1000:0))},
    get duration(){return state().duration||0},get volume(){return state().volume??.7},get muted(){return state().muted},
    get repeat(){return state().repeat||0},set repeat(v){dispatch('repeat',v)},
    get shuffle(){return state().shuffle},get pos(){return 0},
    get audio(){return {paused:!this.playing}},get queue(){return [this.id,...(state().next||[])]},
    get base(){return snapshot?.includes(this.id)?snapshot:this.queue},get remaining(){return state().remaining||0},
    toggle:()=>dispatch(remote.playing?'pause':'play'),play:()=>dispatch('play'),pause:()=>dispatch('pause'),
    next:()=>dispatch('next'),previous:()=>dispatch('previous'),toggleShuffle:()=>dispatch('shuffle'),
    save(){},changed(){},reconcile(){},start:send,jump:i=>dispatch('jump',i),remove:i=>dispatch('remove',i),
    clearQueue:()=>dispatch('clear'),enqueue:(id,next)=>canSend(id)?dispatch(next?'soon':'enqueue',0,{track:id}):say('Primero subí esta canción a tu cuenta.'),
    seek(t){clearTimeout(seekTimer);seekTimer=setTimeout(()=>dispatch('seek',Math.max(0,Math.min(t,remote.duration))),170)},
    volumeTo(v,m=false){clearTimeout(levelTimer);levelTimer=setTimeout(()=>dispatch(m?'mute':'volume',v),140)}
  }
  async function choose(id){
    const d=devices.find(item=>item.id===id)
    if(!d||restoring)return
    const previous=target,source=previous?remote:local
    const track=sendTrack||source.id,transfer=!!sendTrack||source.playing&&!d.state.playing&&canSend(track)
    const value=sendTrack?0:source.elapsed
    const ids=sendTrack?[sendTrack]:previous?remainingQueue():source.queue.slice(source.pos)
    if(self)leave()
    restoring=true
    setTarget(d);panel();receiver();schedule()
    let ok=true
    if(transfer)ok=await send(ids,track,false,value)
    if(ok&&target?.id===id){
      if(local.playing)local.pause()
      if(previous&&previous.id!==id&&previous.state.playing)post({action:'send',id:previous.id,requestId:unique(),op:'pause'}).catch(()=>say('Revisá si el equipo anterior se pausó.'))
      if(dialog.open&&online())dialog.close()
      toast('Controlando '+d.label+' desde la barra de reproducción.')
    }else if(!ok&&local.playing)detach()
    restoring=false
  }
  function remainingQueue(){
    const tail=remote.queue
    if(snapshot&&snapshot.length>tail.length){
      const i=snapshot.indexOf(remote.id)
      if(i>=0&&snapshot.length-i-1===remote.remaining&&tail.every((id,j)=>snapshot[i+j]===id))return snapshot.slice(i)
    }
    return tail.filter(Boolean)
  }
  async function listenHere(){
    if(!target||restoring)return
    const id=state().track
    if(!remote.playing){
      if(id&&canSend(id)){
        const rest=remainingQueue().filter(canSend),position=remote.elapsed
        local.base=rest;local.queue=rest.slice();local.shuffle=remote.shuffle;local.repeat=remote.repeat
        local.jump(0,false);local.seek(position);local.save()
      }
      detach();dialog.close();return
    }
    if(!id){say('Este archivo está solo en el otro dispositivo. Podés desconectar el control.');return}
    restoring=true
    try{
      const result=await executeCommand({op:'start',value:remote.elapsed,track:id,queue:remainingQueue(),shuffle:remote.shuffle},local,available)
      if(result!=='ok'){say(errors[result]);return}
      if(!await dispatch('pause')){local.pause();return}
      detach();dialog.close()
    }finally{restoring=false}
  }
  function receiver(){
    if(!online())return
    const el=view.querySelector('.receiver')
    el.innerHTML=self?`<div class="receiver-online"><div>${icon('connect',24)}<b>${esc(self.label)}</b></div><button type="button" class="text-btn" data-off>Desactivar</button></div>
      <p class="minor">Este navegador acepta órdenes de tu cuenta. Para habilitar el audio, reproducí una canción aquí.</p>`:target?'':
      `<details><summary>Habilitar este equipo como salida</summary><form class="join-player">
      <label>Nombre del dispositivo<input required maxlength="40" autocomplete="off" class="field" name="nickname" value="${esc(deviceName())}"></label>
      <button class="btn primary" type="submit">Habilitar en este equipo</button></form>
      <p class="minor">Abrí Música con tu cuenta en ambos equipos. En el que va a sonar, activá esta opción y reproducí un tema. Mantené la pestaña abierta.</p></details>`
    el.hidden=!!target
    if(self)el.querySelector('[data-off]').onclick=()=>{leave();refresh()}
    const form=el.querySelector('form')
    if(form)form.onsubmit=e=>{
      e.preventDefault();e.stopPropagation()
      form.querySelector('button').disabled=true
      const label=form.elements.nickname.value.trim()||deviceName()
      enable(label)
    }
  }
  function updatePosition(){
    if(!online()||!target)return
    const span=view.querySelector('[data-clock]')
    if(!span)return
    span.textContent=clock(remote.elapsed)
    for(const r of view.querySelectorAll('[data-adjust]')){
      if(r===document.activeElement||r.matches(':active'))continue
      const seek=r.dataset.adjust==='seek'
      r.disabled=seek&&!remote.duration
      r.value=1000*(seek?(remote.elapsed/(remote.duration||1)):remote.muted?0:remote.volume)
      r.style.setProperty('--pc',r.value/10+'%')
    }
  }
  function panel(){
    if(!online())return
    const peers=devices.filter(d=>d.id!==self?.id)
    const rows=view.querySelector('.device-rows')
    const list=peers.map(d=>`<button type="button" data-target="${d.id}" aria-pressed="${d.id===selection}">${icon('connect',23)}
      <span class="meta"><b>${esc(d.label)}</b><span>${d.state.playing?'Suena':'En pausa'} · ${esc(d.state.title||'Sin canción')}</span></span>${icon(d.id===selection?'check':'right',18)}</button>`).join('')
    const html=`<button type="button" data-local aria-pressed="${!selection}">${icon('device',22)}<span class="meta"><b>Este dispositivo</b><span>${target?'Traer reproducción aquí':esc(self?.label||deviceName())}</span></span>${icon(!selection?'check':'right',18)}</button>`+list+
      (peers.length?'':'<p class="minor">Sin otros equipos activos. Habilitá la salida en la PC o el celular donde querés escuchar.</p>')
    if(rows.dataset.rendered!==html){rows.innerHTML=html;rows.dataset.rendered=html}
    const deck=view.querySelector('.remote-deck')
    deck.hidden=!target
    if(!target){const details=view.querySelector('details');if(details&&!peers.length&&!details.dataset.opened){details.open=true;details.dataset.opened='1'}return}
    const s=state()
    const key=JSON.stringify([target.id,s.title,s.artist,s.playing,sendTrack])
    if(deck.dataset.key!==key){
      deck.dataset.key=key
      const control=(op,ico,name)=>`<button type="button" class="ico" data-remote="${op}" aria-label="${name}">${icon(ico,22)}</button>`
      deck.innerHTML=`<div class="eyebrow">Controlando · ${esc(target.label)}</div><strong>${esc(s.title||'Sin canción')}</strong>
        <p class="minor">${esc(s.artist)}</p>
        <div class="remote-controls">${control('previous','prev','Anterior en otro equipo')}${control('toggle',s.playing?'pause':'play',s.playing?'Pausar otro equipo':'Reproducir en otro equipo')}${control('next','next','Siguiente en otro equipo')}</div>
        <label class="remote-slider"><span data-clock></span><input type="range" max="1000" aria-label="Posición remota" data-adjust="seek"></label>
        <label class="remote-slider">${icon('volume',18)}<input type="range" max="1000" aria-label="Volumen remoto" data-adjust="volume"></label>
        ${sendTrack?'<button type="button" class="btn primary choose-folder" data-send>Enviar canción</button>':''}
        <div class="output-actions"><button class="text-btn" data-unlink>Dejar de controlar</button><button class="text-btn danger" data-leave>Deshabilitar salida</button></div>`
    }
    updatePosition()
  }
  function show(id=''){
    sendTrack=id
    openModal('devices',top('Dispositivos')+`<div id="remote-view">
      <div class="head-row"><h3>${id?'Enviar «'+esc(get(id)?.title)+'»':'Elegí dónde escuchar'}</h3>
      <button type="button" class="ico" data-refresh aria-label="Actualizar dispositivos">${icon('refresh',18)}</button></div>
      <div class="device-rows"></div><section class="remote-deck" hidden></section>
      <p role="status"></p><section class="receiver"></section></div>`)
    view=dialog.querySelector('#remote-view')
    receiver();panel()
    view.onclick=async e=>{
      const b=e.target.closest('button')
      if(!b)return
      if(b.dataset.target){
        if(!id&&b.dataset.target===selection){dialog.close();return}
        await choose(b.dataset.target)
      }else if(b.hasAttribute('data-local')){
        if(target)await listenHere()
        else {dialog.close();if(id)local.start([id],id,false)}
      }else if(b.hasAttribute('data-send'))await choose(selection)
      else if(b.hasAttribute('data-refresh'))refresh()
      else if(['toggle','previous','next'].includes(b.dataset.remote))remote[b.dataset.remote]()
      else if(b.hasAttribute('data-unlink')){detach();say('El otro equipo conserva su reproducción.')}
      else if(b.hasAttribute('data-leave')&&target){
        try{await post({action:'leave',id:target.id});detach();refresh()}catch(err){say(err.message)}
      }
    }
    view.oninput=e=>{if(e.target.dataset.adjust)e.target.style.setProperty('--pc',e.target.value/10+'%')}
    view.onchange=e=>{
      const op=e.target.dataset.adjust
      if(!op||!target)return
      if(op==='seek')remote.seek(e.target.value/1000*remote.duration)
      else remote.volumeTo(e.target.value/1000)
      e.target.blur()
    }
    refresh()
  }
  function restore(){
    if(storage('output')){selection=storage('output');refresh()}
    else if(storage('receiver'))enable(storage('receiver'))
  }
  addEventListener('pagehide',()=>{
    if(self)fetch(api,{method:'POST',keepalive:true,credentials:'same-origin',headers:{'Content-Type':'application/json','X-Onda':'1',...profileHeader()},
      body:JSON.stringify({action:'leave',id:self.id})}).catch(()=>{})
    self=null;clearTimeout(pulseTimer);clearTimeout(listTimer);clearInterval(nextTimer)
  })
  addEventListener('pageshow',e=>{if(e.persisted){if(target){target=null;change(local)}restore()}})
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(self)pulse();if(online()||selection)refresh()}})
  return {show,restore,localEvent,detach,get active(){return !!target}}
}
