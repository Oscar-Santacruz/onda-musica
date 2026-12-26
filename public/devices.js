import {canRoute,pickOutput} from './audio-system.js?v=18'
import {scoped,profileHeader} from './account.js?v=11'
import {request} from './cloud.js?v=14'
const api='/api/devices'
const post=data=>request(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)},12000)
const deviceName=()=>/iPhone/.test(navigator.userAgent)?'iPhone':/iPad/.test(navigator.userAgent)?'iPad':
  /Android/.test(navigator.userAgent)?'Android':/Windows/.test(navigator.userAgent)?'PC Windows':/Mac/.test(navigator.userAgent)?'Mac':/Linux/.test(navigator.userAgent)?'PC Linux':'Navegador'
export const browserName=ua=>/Edg(?:A|iOS)?\//.test(ua)?'Edge':/OPR\//.test(ua)?'Opera':
  /Firefox|FxiOS/.test(ua)?'Firefox':/Chrome|CriOS/.test(ua)?'Chrome':/Safari/.test(ua)?'Safari':''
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
      else if(c.op==='next'){
        if(player.nextOverride?.())return 'ok'
        await player.jump((player.pos+1)%player.queue.length)
      }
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
  let self=null,ack=null,pulsing=false,pulseTimer,fastUntil=0,missed=0,dirty=false,joining=false
  let target=null,waiting=null,view=null,listTimer,watchAt=0,checking=null,selection='',devices=[],sendTrack=''
  let lastTick=0,lastRefresh=0,snapshot,chain=Promise.resolve(),nextTimer,levelTimer,seekTimer,restoring=false
  let signed=false,closed=false,automatic=true,detached=false,offline=false,routing=null,epoch=0,attempt=0
  let miniOpen=false,standbyTimer,lastPulseOk=0
  const visible=()=>!document.hidden||miniOpen
  const followKey=scoped('music-auto-output')
  const nameKey=scoped('music-device-label')
  const savedLabel=()=>{try{return localStorage.getItem(nameKey)||deviceName()}catch{return deviceName()}}
  const follows=()=>signed&&automatic&&!detached&&!closed
  const online=()=>view?.isConnected&&dialog.open
  const say=msg=>{if(online())view.querySelector('[role=status]').textContent=msg;else toast(msg)}
  const state=()=>target?.state||{}
  const track=()=>get(state().track)||(state().title?{id:'remote',title:state().title,artist:state().artist,remote:true}:null)
  const summary=()=>{
    const s=describe(local,canSend)
    s.browser=browserName(navigator.userAgent)
    if(!s.track){s.title=local.track?'Archivo de este dispositivo':'';s.artist=''}
    return s
  }
  const badge=()=>{
    button.classList.toggle('on',!!target)
    document.querySelector('#connect-top')?.classList.toggle('on',!!target)
    const label=target?(offline?'Sin conexión con ':state().playing?'Sonando en ':'En pausa en ')+target.label:
      self?'Disponible para tu cuenta':'Dispositivos'
    button.title=label
    button.setAttribute('aria-label',target?'Dispositivos · '+label:'Dispositivos')
    bar.hidden=!target
    document.body.classList.toggle('remote-output',!!target)
    if(target){
      bar.classList.toggle('disconnected',offline)
      bar.innerHTML=icon('connect',16)+'<span>'+esc(label)+'</span>'+icon('down',14)
    }
  }
  function forget(){
    self=null;ack=null;dirty=false;retryHereUntil=0;clearTimeout(pulseTimer);storage('receiver','');badge()
    if(online())receiver()
  }
  function leave(){
    const old=self
    forget()
    if(old)post({action:'leave',id:old.id}).catch(()=>{})
  }
  function queuePulse(ms){
    clearTimeout(pulseTimer)
    if(!self||closed)return
    if(pulsing){dirty=true;return}
    pulseTimer=setTimeout(pulse,ms)
  }
  async function pulse(){
    clearTimeout(pulseTimer)
    if(!self||pulsing||closed)return
    const from=self
    pulsing=true;dirty=false
    const update=()=>post({action:'pulse',id:from.id,secret:from.secret,state:summary(),...ack})
    try{
      const res=await update()
      if(from!==self)return
      missed=0;lastPulseOk=Date.now()
      if(res.active)fastUntil=Date.now()+20000
      const c=res.command
      if(c&&ack?.ack!==c.id){
        fastUntil=Date.now()+35000
        // An explicit transfer to this browser takes it out of controller
        // mode before playback. Passive heartbeats never start audio.
        const receiving=!!target&&['start','play','jump','previous','next'].includes(c.op)
        if(receiving){restoring=true;detach(false)}
        const result=await executeCommand(c,local,available)
        if(receiving){restoring=false;schedule()}
        if(from!==self)return
        ack={ack:c.id,result}
        if(errors[result])toast(errors[result])
        dirty=false
        await update()
      }
    }catch(e){
      if(from===self&&(e.status===401||e.status===404||++missed>=4)){
        // When another controller explicitly removed this still-live
        // output, keep it disabled in this tab until the user opts back in.
        if(e.status===404&&Date.now()-lastPulseOk<60000)detached=true
        forget()
        // A suspended phone may outlive its heartbeat.
        if(follows()&&local.playing&&e.status!==401)queueRecovery()
        else if(online())say('Este equipo quedó fuera de línea.')
      }
    }finally{
      pulsing=false
      if(self)queuePulse(dirty?90:Date.now()<fastUntil?850:local.playing?4800:10500)
    }
  }
  let recovery,retryHereUntil=0
  function queueRecovery(){
    clearTimeout(recovery)
    recovery=setTimeout(()=>{if(follows()&&local.playing&&!self&&!target&&!routing)enable(savedLabel(),true)},3000)
  }
  // Show signed-in, idle browsers as destinations too. Registration
  // never reserves the output and cannot start the local player.
  function offerStandby(){
    clearTimeout(standbyTimer)
    if(!follows()||!visible()||self||joining||routing||restoring)return
    standbyTimer=setTimeout(()=>{
      if(follows()&&visible()&&!self&&!routing&&!restoring)enable(savedLabel(),true)
    },300)
  }
  function adopt(device,auto){
    self=device;ack=null;missed=0;lastPulseOk=Date.now()
    if(!auto)storage('receiver',device.label)
    fastUntil=Date.now()+(auto?4000:30000)
    badge();receiver()
  }
  async function enable(label,auto=false){
    if(self||!label||joining||target&&!auto||closed||!signed)return
    joining=true
    const token=epoch
    try{
      const device=await post({action:'join',label,state:summary()})
      if(token!==epoch||closed||target&&!auto||self||auto&&!follows()||!device?.id||!device?.secret){
        if(device?.id)post({action:'leave',id:device.id}).catch(()=>{})
        return
      }
      if(!auto)try{localStorage.setItem(nameKey,device.label)}catch{}
      adopt(device,auto);pulse();schedule(0)
    }catch(e){
      storage('receiver','')
      if(auto&&local.playing)queueRecovery()
      if(!auto||online())say(e.message)
      receiver()
    }finally{joining=false}
  }
  function localEvent(type){
    if(!signed||closed||!['playing','controls','finished','volume','track'].includes(type))return
    if(type==='playing')retryHereUntil=0
    if(type==='playing'&&target&&!restoring){
      // A hardware media action must not start a second stream on a controller.
      local.pause();return
    }
    if(type==='playing'&&!self&&!target&&follows()&&!routing&&!restoring)enable(savedLabel(),true)
    if(self)queuePulse(type==='playing'?25:130)
    if(!target&&!local.playing)schedule()
    if(online()&&!target)panel()
  }
  function finishPending(result=false){
    if(!waiting)return
    const w=waiting;waiting=null
    clearTimeout(w.timer);w.resolve(result)
  }
  function detach(manual=true){
    epoch++;attempt++
    if(manual)detached=true
    selection='';target=null;snapshot=null;watchAt=0;offline=false
    storage('output','');clearInterval(nextTimer);clearTimeout(levelTimer);clearTimeout(seekTimer)
    finishPending()
    change(routed);badge();if(online()){receiver();panel()}
    schedule()
  }
  function lost(){
    if(!target)return
    finishPending()
    if(!offline){
      offline=true;badge();notify('controls')
      say('Se perdió la conexión con '+target.label+'. La música no va a empezar aquí.')
      panel()
    }
  }
  function setTarget(device){
    const initial=target?.id!==device.id,back=offline
    const old=target?.state
    if(initial){
      epoch++;finishPending();clearTimeout(levelTimer);clearTimeout(seekTimer)
      if(self&&!follows())leave()
      retryHereUntil=0
    }
    target=device;selection=device.id;offline=false
    lastRefresh=performance.now()-Math.min(device.ageMs||0,65000)
    lastTick=Date.now()
    const s=device.state
    const titleChanged=initial||old?.track!==s.track||old?.title!==s.title||old?.artist!==s.artist
    const changed=back||titleChanged||old?.playing!==s.playing||old?.repeat!==s.repeat||old?.shuffle!==s.shuffle
    if(initial){
      snapshot=null;watchAt=0
      change(remote);storage('output',device.id)
      clearInterval(nextTimer)
      nextTimer=setInterval(()=>{if(target&&visible()&&!offline){notify('progress');updatePosition()}},475)
      receiver()
    }
    if(changed||!button.title.includes(device.label))badge()
    if(titleChanged||JSON.stringify(old?.next)!==JSON.stringify(s.next))notify('track')
    if(changed)notify(s.playing&&s.track&&get(s.track)?'playing':'controls',s.track)
    if(initial||s.volume!==old?.volume||s.muted!==old?.muted)notify('volume')
    if(!initial&&s.finished&&s.finished!==old?.finished)notify('finished',s.finished)
    if(Date.now()>watchAt){watchAt=Date.now()+15000;post({action:'watch',id:device.id}).catch(()=>{})}
    if(back&&online())say('Conectado a '+device.label)
  }
  function discoverable(){
    return follows()&&visible()&&!local.playing&&!restoring&&!routing
  }
  function schedule(ms){
    clearTimeout(listTimer)
    if(closed||!signed||!visible()&&!waiting)return
    if(online()||selection||discoverable()){
      const delay=waiting?420:selection?(offline?4800:remote.playing?1600:3200):online()?3900:9000
      listTimer=setTimeout(refresh,ms??delay)
    }
  }
  function refresh(){
    if(checking)return checking
    if(!signed||closed||!online()&&!selection&&!discoverable())return
    const token=epoch
    checking=(async()=>{
      try{
        const result=await request(api,{},9500)
        if(token!==epoch||closed)return
        devices=result.devices;lastTick=Date.now()
        if(self&&devices.some(d=>d.id===self.id&&d.pending))queuePulse(0)
        const other=devices.filter(d=>d.id!==self?.id)
        const current=other.find(d=>d.id===selection)
        const active=other.filter(d=>d.state.playing).sort((a,b)=>b.updated-a.updated||a.id.localeCompare(b.id))[0]
        // A paused selection stays bound for Play. Follow a new active output
        // only while there is no command, transfer or local playback in flight.
        if(active&&discoverable()&&!waiting&&!current?.state.playing)setTarget(active)
        else if(current){
          setTarget(current)
          if(waiting&&current.ack===waiting.id){
            if(current.result!=='ok')say(errors[current.result]||errors.blocked)
            else if(online())say('Conectado a '+current.label)
            finishPending(current.result==='ok')
          }
        }else if(target)lost()
        else if(selection){selection='';storage('output','')}
        panel()
        offerStandby()
      }catch(e){
        if(token!==epoch||closed)return
        if(target&&Date.now()-lastTick>14000)lost()
        if(online())say(e.message)
      }finally{
        checking=null;schedule()
      }
    })()
    return checking
  }
  async function resolveOutput(){
    // The owner is authenticated by the server. The browser may supply only
    // its own tab capability. On a mobile network error we stay silent.
    if(selection&&!target){
      await refresh()
      if(target)return remote
      if(selection){say('No se pudo verificar la salida activa. Revisá Dispositivos.');return null}
    }
    if(target)return remote
    if(!follows()||local.playing)return local
    const token=++epoch
    clearTimeout(pulseTimer)
    for(let tries=0;tries<4;tries++){
      const started=Date.now(),from=self
      try{
        const response=await post({action:'route',label:from?.label||savedLabel(),...(from?{id:from.id,secret:from.secret}:{})})
        if(token!==epoch||closed||!follows()){
          if(response.receiver&&!from)post({action:'leave',id:response.receiver.id}).catch(()=>{})
          return null
        }
        if(response.target){
          setTarget(response.target)
          if(!devices.some(d=>d.id===target.id))devices.push(target)
          panel()
          return remote
        }
        if(response.receiver){
          if(!self)adopt(response.receiver,true)
          // A second tap after a browser blocks play() must call audio.play
          // synchronously. Limit that path to this server reservation.
          retryHereUntil=started+4500
          return local
        }
        if(!response.starting)break
        await new Promise(resolve=>setTimeout(resolve,440))
        if(token!==epoch||closed)return null
      }catch(e){
        if(token!==epoch||closed)return null
        if(e.status===404&&from&&from===self){forget();continue}
        say(e.status===429?e.message:'No se pudo confirmar dónde suena tu cuenta. Revisá Dispositivos.')
        return null
      }
    }
    say('Otro equipo está iniciando la reproducción. Esperá unos segundos.')
    return null
  }
  function routeAction(op,args){
    if(restoring||closed)return false
    if(target)return remote[op](...args)
    if(!follows()||local.playing||self&&Date.now()<retryHereUntil)return local[op](...args)
    const serial=++attempt
    if(!routing)routing=resolveOutput().finally(()=>{
      routing=null
      if(self)queuePulse(500)
      schedule()
    })
    return routing.then(output=>{
      if(!output||closed||serial!==attempt)return false
      if(output===remote&&op==='toggle'&&remote.playing)return true
      return output[op](...args)
    })
  }
  // Only user-facing playback goes through discovery. A receiver applies a
  // command directly to the real Player, so commands cannot bounce back.
  const actions=new Set(['start','play','toggle','next','previous','jump'])
  const routed=new Proxy(local,{
    get(player,k){
      if(actions.has(k))return (...args)=>routeAction(k,args)
      const output=target?remote:player
      if(k==='pause')return ()=>{attempt++;output.pause()}
      const value=output[k]
      return typeof value==='function'?value.bind(output):value
    },
    set(player,k,value){(target?remote:player)[k]=value;return true}
  })
  function dispatch(op,value=0,data={}){
    const address=target?.id
    if(!address||offline){if(offline){say('Esperando conexión con '+target.label+'. La salida sigue en ese equipo.');refresh()}return Promise.resolve(false)}
    async function issue(){
      if(target?.id!==address||offline||closed)return false
      const id=unique()
      try{
        await post({action:'send',id:address,op,value,requestId:id,...data})
        if(target?.id!==address||offline||closed)return false
        if(online())say('Enviando a '+target.label+'…')
        return await new Promise(resolve=>{
          const timer=setTimeout(()=>{if(waiting?.id===id){finishPending();say('El otro equipo no confirmó la orden. La salida no cambió.');schedule()}},23000)
          waiting={id,resolve,timer}
          schedule(210)
        })
      }catch(e){say(e.message);if(e.status===404)lost();return false}
    }
    chain=chain.then(issue,issue)
    return chain
  }
  function send(ids,first,shuffle=false,value=0,single=false,ordered=false){
    const allowed=ids.filter(canSend)
    if(!allowed.length||first&&!canSend(first)){say('Elegí MP3 del catálogo, de tu cuenta o de muestra.');return Promise.resolve(false)}
    if(allowed.length<ids.length)say('Las canciones guardadas solo aquí se omiten.')
    const queue=allowed.slice()
    if(shuffle&&!ordered)for(let i=queue.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[queue[i],queue[j]]=[queue[j],queue[i]]}
    const current=first||queue[0]
    if(shuffle&&first&&!ordered){queue.splice(queue.indexOf(first),1);queue.unshift(first)}
    const segment=queue.length<=500?queue:queue.slice(queue.indexOf(current),queue.indexOf(current)+500)
    snapshot=segment.slice()
    return dispatch('start',value,{track:current,queue:segment,shuffle,single})
  }
  const remote={
    remote:true,get offline(){return offline},get name(){return target?.label||''},get playing(){return !offline&&!!state().playing},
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
  async function choose(id,controlOnly=false){
    const d=devices.find(item=>item.id===id)
    if(!d||d.id===self?.id||restoring||routing||waiting)return
    const previous=target,source=previous?remote:local
    const track=sendTrack||source.id
    const transfer=!controlOnly&&(!!sendTrack||source.playing&&!d.state.playing)
    if(transfer&&!canSend(track)){say('Este archivo está solo en el dispositivo de origen.');return}
    const ids=sendTrack?[sendTrack]:previous?remainingQueue():source.queue.slice(source.pos)
    const shuffle=source.shuffle
    detached=false;restoring=true
    try{
      // The current output must go silent before asking a different
      // receiver to play. Never restart another speaker after a timeout.
      if(!controlOnly&&previous&&previous.id!==id&&source.playing){
        if(!await dispatch('pause')||target?.id!==previous.id||remote.playing)return
      }
      const value=sendTrack?0:source.elapsed
      if(local.playing)local.pause()
      setTarget(d);panel();receiver();schedule()
      const ok=!transfer||await send(ids,track,!!shuffle&&!sendTrack,value,false,true)
      if(ok&&target?.id===id){
        if(online())dialog.close()
        toast('Controlando '+d.label+' desde la barra de reproducción.')
      }
    }finally{restoring=false;schedule()}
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
    if(offline){
      detach();dialog.close();toast('Elegiste este equipo. El otro podría seguir sonando sin conexión.');return
    }
    const rest=remainingQueue().filter(canSend),position=remote.elapsed,shuffle=remote.shuffle,repeat=remote.repeat
    if(!remote.playing){
      if(id&&canSend(id)){
        local.base=rest;local.queue=rest.slice();local.shuffle=shuffle;local.repeat=repeat
        local.jump(0,false);local.seek(position);local.save()
      }
      detach(false);dialog.close();return
    }
    if(!id||!rest.includes(id)){say('Este archivo está solo en el otro dispositivo.');return}
    restoring=true
    try{
      // Explicit transfer is the only control that brings audio back. Wait
      // for the previous output to acknowledge pause before touching audio.
      if(!await dispatch('pause')||!target||remote.playing)return
      detach(false)
      local.repeat=repeat
      const result=await executeCommand({op:'start',value:position,track:id,queue:rest,shuffle},local,available)
      dialog.close()
      if(result!=='ok')toast('Tocá Reproducir aquí para continuar con la canción.')
      else toast('Ahora suena en este dispositivo.')
    }finally{
      restoring=false
      if(local.playing&&follows()&&!self)enable(savedLabel(),true)
      schedule()
    }
  }
  function receiver(){
    if(!online()||!signed)return
    view.querySelector('[data-auto]').checked=follows()
    const el=view.querySelector('.receiver')
    el.innerHTML=self?`<div class="receiver-online"><div>${icon('connect',24)}<b>${esc(self.label)}</b></div><button type="button" class="text-btn" data-off>Desactivar</button></div>
      <p class="minor">Tu cuenta puede controlar la reproducción mientras Música esté abierta.</p>`:target||follows()?'':
      `<details><summary>Habilitar este equipo como salida</summary><form class="join-player">
      <label>Nombre del dispositivo<input required maxlength="40" autocomplete="off" class="field" name="nickname" value="${esc(savedLabel())}"></label>
      <button class="btn primary" type="submit">Habilitar en este equipo</button></form>
      <p class="minor">Abrí Música con tu cuenta en ambos equipos. En el que va a sonar, activá esta opción y reproducí un tema. Mantené la pestaña abierta.</p></details>`
    el.hidden=!!target||!self&&follows()
    if(self&&!target)el.querySelector('[data-off]').onclick=()=>setAutomatic(false)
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
    const peers=devices.filter(d=>d.id!==self?.id).sort((a,b)=>Number(b.state.playing)-Number(a.state.playing)||b.updated-a.updated)
    const rows=view.querySelector('.device-rows')
    const row=(item,here=false)=>{
      const active=here?!selection:item.id===selection
      const s=here?summary():item.state
      const name=here?'Este navegador web':item.label
      const device=here?deviceName():item.label
      const glyph=/iPhone|iPad|Android|[Cc]elular|[Tt]eléfono/.test(device)?'phone':/reloj|watch/i.test(device)?'watch':'device'
      const browser=[here?self?.label||savedLabel():'',s.browser].filter(Boolean).join(' · ')
      const status=here&&target?'Escuchar aquí':s.playing?'Sonando'+(s.title?' · '+s.title:''):
        !here&&s.position>0?'En pausa · '+(s.title||'Sin canción'):here?browser:'Disponible'
      const statusText=!here&&browser?browser+' · '+status:status
      const mark=active?(s.playing?'<i class="eq-mini" aria-hidden="true"><i></i><i></i><i></i></i>':icon('check',17)):''
      return `<button type="button" ${here?'data-local':'data-target="'+esc(item.id)+'"'} aria-pressed="${active}">
        ${icon(glyph,23)}<span class="meta"><b>${esc(name)}</b><span>${esc(statusText)}</span></span>${mark}</button>`
    }
    const html=row(null,true)+peers.map(d=>row(d)).join('')
    if(rows.dataset.rendered!==html){
      const focused=rows.contains(document.activeElement)?document.activeElement.closest('button'):null
      rows.innerHTML=html;rows.dataset.rendered=html
      if(focused)Array.from(rows.children).find(b=>b.dataset.target===focused.dataset.target)?.focus({preventScroll:true})
    }
    const hint=view.querySelector('[data-empty]')
    if(hint)hint.hidden=!!peers.length||!!target||!follows()
    const deck=view.querySelector('.remote-deck')
    deck.hidden=!target
    if(!target)return
    const s=state()
    const key=JSON.stringify([target.id,s.title,s.artist,s.playing,sendTrack,offline])
    if(deck.dataset.key!==key){
      deck.dataset.key=key
      const control=(op,ico,name)=>`<button type="button" class="ico" data-remote="${op}" aria-label="${name}">${icon(ico,22)}</button>`
      deck.innerHTML=offline?`<div class="eyebrow">Sin conexión · ${esc(target.label)}</div><p class="minor">La música sigue en el otro equipo si aún está activo. Abrí Música allí para recuperar el control.</p><button type="button" data-refresh class="btn">Volver a conectar</button>`:`<div class="eyebrow">Controlando · ${esc(target.label)}</div><strong>${esc(s.title||'Sin canción')}</strong>
        <p class="minor">${esc(s.artist)}</p>
        <div class="remote-controls">${control('previous','prev','Anterior en otro equipo')}${control('toggle',s.playing?'pause':'play',s.playing?'Pausar otro equipo':'Reproducir en otro equipo')}${control('next','next','Siguiente en otro equipo')}</div>
        <label class="remote-slider"><span data-clock></span><input type="range" max="1000" aria-label="Posición remota" data-adjust="seek"></label>
        <label class="remote-slider">${icon('volume',18)}<input type="range" max="1000" aria-label="Volumen remoto" data-adjust="volume"></label>
        ${sendTrack?'<button type="button" class="btn primary choose-folder" data-send>Enviar canción</button>':''}
        <div class="output-actions"><button class="text-btn" data-unlink>Dejar de controlar</button><button class="text-btn danger" data-leave>Deshabilitar salida</button></div>`
    }
    updatePosition()
  }
  async function cast(){
    const a=local.audio
    const hint=view.querySelector('[data-cast-note]')
    const help=msg=>{hint.hidden=false;hint.textContent=msg}
    if(target){help('Elegí «Escuchar aquí» antes de transmitir desde este navegador.');return}
    const apple=typeof a?.webkitShowPlaybackTargetPicker==='function'
    const tips=apple?'En el Centro de control, abrí AirPlay y elegí un equipo de la misma red.':
      'En Chrome, abrí el menú ⋮ y elegí Transmitir, guardar y compartir → Transmitir. Seleccioná esta pestaña y un equipo de la misma red.'
    if(!canRoute(a)||!a.currentSrc&&!a.src){help(!a?.currentSrc&&!a?.src?'Reproducí una canción en este navegador. '+tips:tips);return}
    hint.hidden=true
    try{await pickOutput(a)}
    catch(error){if(error?.name!=='NotAllowedError'&&error?.name!=='AbortError')help(tips)}
  }
  function show(id='',login=''){
    sendTrack=id
    const apple=typeof local.audio?.webkitShowPlaybackTargetPicker==='function'
    const castName=apple?'AirPlay':'Dispositivos Google Cast'
    openModal('devices',top('Conectar')+`<div id="remote-view">
      ${id?'<p class="connect-send">Enviar «'+esc(get(id)?.title)+'»</p>':''}
      <div class="device-rows"></div>
      <button type="button" class="cast-option" data-cast>${icon(apple?'airplay':'cast',23)}<b>${castName}</b>${icon('right',16)}</button>
      <p class="connect-hint" data-cast-note hidden></p>
      <p role="status"></p><section class="remote-deck" hidden></section>
      ${login?'<div class="connect-login"><p>Iniciá sesión con la misma cuenta en los dos equipos para usar el control remoto.</p>'+login+'</div>':`
        <p class="connect-hint" data-empty hidden>Abrí Música con tu cuenta en otro equipo para verlo acá.</p>
        <div class="connect-foot"><details class="connect-options"><summary>${icon('settings',17)}Opciones de conexión</summary>
          <label class="follow-account"><span><b>Detección automática</b><small>Controlá el equipo que suena sin interrumpir la música.</small></span><input type="checkbox" role="switch" data-auto></label>
          <section class="receiver"></section>
          <button type="button" class="text-btn" data-action="equipments">${icon('phone',18)}Celular, auto y reloj</button>
        </details>
        <button type="button" class="ico" data-refresh title="Actualizar dispositivos" aria-label="Actualizar dispositivos">${icon('refresh',17)}</button></div>`}
      </div>`,'connect-panel')
    view=dialog.querySelector('#remote-view')
    receiver();panel()
    view.onclick=async e=>{
      const b=e.target.closest('button')
      if(!b)return
      if(b.hasAttribute('data-cast')){await cast();return}
      if(b.dataset.target){
        if(!id&&b.dataset.target===selection){dialog.close();return}
        await choose(b.dataset.target)
      }else if(b.hasAttribute('data-local')){
        if(target)await listenHere()
        else {dialog.close();if(id)routed.start([id],id,false)}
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
      if(e.target.hasAttribute('data-auto')){setAutomatic(e.target.checked);return}
      const op=e.target.dataset.adjust
      if(!op||!target)return
      if(op==='seek')remote.seek(e.target.value/1000*remote.duration)
      else remote.volumeTo(e.target.value/1000)
      e.target.blur()
    }
    refresh()
  }
  function setAutomatic(value){
    automatic=value;detached=false;epoch++;attempt++
    try{localStorage.setItem(followKey,value?'1':'0')}catch{}
    if(!value){
      if(target||selection)detach(false)
      if(self)leave()
    }else if(local.playing&&!self)enable(savedLabel(),true)
    receiver();panel();refresh()
  }
  function restore(){
    signed=true;closed=false
    try{automatic=localStorage.getItem(followKey)!=='0'}catch{}
    selection=storage('output')||''
    if(!selection&&storage('receiver'))enable(storage('receiver'))
    return refresh()
  }
  addEventListener('pagehide',()=>{
    if(!signed)return
    closed=true;epoch++;attempt++;finishPending()
    if(self)fetch(api,{method:'POST',keepalive:true,credentials:'same-origin',headers:{'Content-Type':'application/json','X-Onda':'1',...profileHeader()},
      body:JSON.stringify({action:'leave',id:self.id})}).catch(()=>{})
    self=null;ack=null;retryHereUntil=0;clearTimeout(standbyTimer);clearTimeout(recovery);clearTimeout(pulseTimer);clearTimeout(listTimer);clearInterval(nextTimer)
    clearTimeout(levelTimer);clearTimeout(seekTimer)
  })
  addEventListener('pageshow',e=>{
    if(e.persisted&&signed){
      if(target){target=null;change(routed)}
      restore()
      if(local.playing&&follows()&&!self)enable(savedLabel(),true)
    }
  })
  function wake(){
    if(closed||!signed||!visible())return
    if(self)queuePulse(0)
    if(!checking)refresh()
  }
  function setMini(open){miniOpen=open;if(visible())wake();else schedule()}
  document.addEventListener('visibilitychange',()=>{if(!visible())schedule();else wake()})
  addEventListener('online',wake)
  addEventListener('focus',()=>{if(Date.now()-lastTick>1300)wake()})
  async function peers(){
    devices=(await request(api,{},9500)).devices
    return devices.filter(d=>d.id!==self?.id).map(({id,label,state})=>({id,label,playing:state.playing}))
  }
  return {show,restore,localEvent,detach,peers,setMini,player:routed,control:id=>choose(id,true),get active(){return !!target}}
}
