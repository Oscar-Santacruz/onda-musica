import {demo,analyse,synth,barLength,arrangement,schedule} from './mix-engine.js?v=9'
import {getAudio} from './library.js?v=25'
const known=[106,92,82,121,78,112,76,118,86]
export function openMixer({dialog,openModal,top,player,tracks,esc,clock,icon,seeds=[],focus}){
  const choices=[...demo,...tracks.filter(t=>!t.community).map(t=>({...t,title:t.title+' · '+t.artist,bpm:t.demo?known[+t.id.slice(1)]:null,estimate:t.bpm||(t.acoustic?.[7]>=60?t.acoustic[1]/4:0)}))]
  const find=id=>choices.find(t=>t.id===id)
  const options=choices.map(t=>`<option value="${esc(t.id)}">${esc(t.title)}</option>`).join('')
  let context,job,plan,origin,frame,token=0,playing=false,loading=false,abort
  const cache=new Map()
  openModal('mix',top('Mesa DJ')+`<div id="mixer">
    <div class="modes"><label>Mezcla<select class="field mode">
      <option value="layers">Entrada por capas</option><option value="chain">Enganchado</option><option value="together">Juntas desde el inicio</option>
    </select></label>
    <label>Fundido<select class="field bars">${[2,4,8,16].map(n=>`<option value="${n}" ${n===4?'selected':''}>${n} compases</option>`).join('')}</select></label></div>
    <div class="strips">${['A','B','C'].map((letter,i)=>`<article class="strip hue-${i}">
      <div class="strip-name"><b>${letter}</b><select class="field song" aria-label="Pista ${letter}">${i===2?'<option value="">Sin tercera pista</option>':''}${options}</select></div>
      <div class="tuning">
        <label>BPM<input class="field bpm" aria-label="BPM ${letter}" type="number" inputmode="decimal" step=".01" min="40" max="240" placeholder="Auto"></label>
        <label>Compás<select class="field sig" aria-label="Compás ${letter}"><option value="4">4/4</option><option value="3">3/4</option></select></label>
        <label>Inicio (s)<input class="field cue" aria-label="Inicio ${letter} en segundos" inputmode="decimal" type="number" step=".001" min="0" placeholder="Auto"></label>
      </div>
      <div class="level">${icon('volume',17)}<input type="range" aria-label="Volumen ${letter}" min="0" max="100" value="${[55,66,55][i]}" class="gain"><span></span></div>
      <div class="beats"></div>
    </article>`).join('')}</div>
    <div class="mix-footer">
      <div class="mix-clock"><strong></strong><span></span></div>
      <div class="actions">
        <button class="btn primary listen" type="button">${icon('play',18)}Mezclar</button>
        <button class="btn analyze" type="button">Analizar BPM</button><button class="text-btn reset" type="button">Demo 128 / 96</button>
      </div><p role="status"></p>
    </div>
    <details><summary>Cómo alinear los temas</summary><p>La pista A marca la duración del compás. Elegí dos o tres MP3. Indicá el compás, corregí los BPM si hace falta y ubicá «Inicio» en el primer tiempo fuerte. El análisis es aproximado. Cambiar la velocidad también modifica el tono.</p>
    <p>El enganchado encadena las pistas con fundidos. En capas, cada pista entra después del número de compases elegido. La mezcla suena mientras esta ventana esté abierta. Funciona con tus MP3 y las demos originales.</p></details>
  </div>`,'mix-modal')
  const root=dialog.querySelector('#mixer'),$=s=>root.querySelector(s),msg=$('[role=status]')
  const rows=[...root.querySelectorAll('.strip')].map(el=>Object.fromEntries([['el',el],...['song','bpm','cue','sig','gain','beats'].map(k=>[k,el.querySelector('.'+k)])]))
  const live=()=>root.isConnected&&dialog.open
  const active=()=>rows.filter(r=>r.song.value)
  const volume=r=>+r.gain.value/100
  const status=s=>{if(live())msg.textContent=s}
  function details(){
    const beats=+rows[0].sig.value,bpm=+rows[0].bpm.value
    const bar=bpm>=40&&bpm<=240?barLength(bpm,beats):0
    $('.mix-clock strong').textContent=bar?bar.toFixed(3).replace('.',',')+' s por compás':'BPM por analizar'
    for(const r of rows){
      const muted=!r.song.value
      r.el.classList.toggle('off',muted)
      r.song.title=find(r.song.value)?.title||'Sin tercera pista'
      r.gain.nextElementSibling.textContent=r.gain.value+'%'
      r.gain.style.setProperty('--pc',r.gain.value+'%')
      r.beats.innerHTML='<i></i>'.repeat(+r.sig.value)
      for(const k of ['bpm','sig','cue','gain'])r[k].disabled=muted
    }
    $('.bars').disabled=$('.mode').value==='together'
  }
  function change(r){
    const song=find(r.song.value)
    r.bpm.value=song?.bpm||song?.estimate||''
    r.sig.value=song?.beats||4
    r.cue.value=song?.bpm?0:''
    details()
  }
  function init(ids){
    rows.forEach((r,i)=>{r.song.value=ids.length>=2?ids[i]||'':demo[i].id;change(r)})
    $('.mode').value=ids.length>=2?'chain':'layers'
    details()
    status(ids.length>=2?'Ajustá el compás de cada tema. Los BPM vacíos se estiman al mezclar.':'Demo original con synthpop y house en 4/4 y vals en 3/4.')
  }
  function lock(busy){
    for(const el of root.querySelectorAll('input:not(.gain),select,.analyze,.reset'))el.disabled=busy
    $('.listen').innerHTML=busy?(loading?'Cancelar':'Detener'):icon('play',18)+'Mezclar'
    if(!busy)details()
  }
  function stop(){
    focus?.release('mix')
    token++;abort?.abort();cancelAnimationFrame(frame);job?.stop();job=null
    playing=loading=false
    $('.mix-clock span').textContent=''
    lock(false)
  }
  async function decode(t,signal){
    if(cache.has(t.id))return cache.get(t.id)
    const hz=24000
    let buffer
    if(demo.some(d=>d.id===t.id)){
      const pcm=synth(t.id,hz)
      buffer=context.createBuffer(1,pcm.length,hz);buffer.copyToChannel(pcm,0)
    }else{
      if(t.duration>900||t.size>48000000)throw Error('Para mezclar elegí archivos de hasta 15 minutos y 48 MB cada uno.')
      let file
      if(t.url){
        const res=await fetch(t.url,{credentials:'same-origin',signal})
        if(!res.ok)throw Error('No se pudo abrir un MP3. Revisá tu conexión.')
        file=await res.blob()
      }else file=await getAudio(t.id)
      if(!file||file.size>48000000)throw Error('Revisá la disponibilidad y el tamaño de los archivos.')
      const off=new OfflineAudioContext(2,1,hz)
      buffer=await off.decodeAudioData(await file.arrayBuffer())
    }
    signal.throwIfAborted()
    cache.set(t.id,buffer)
    return buffer
  }
  function tick(){
    if(!playing||!live())return
    const seconds=Math.max(0,context.currentTime-origin)
    if(seconds>=plan.duration){stop();status('Mezcla terminada.');return}
    $('.mix-clock span').textContent=clock(seconds)+' / '+clock(plan.duration)+' · Compás '+(1+Math.floor(seconds/plan.bar))
    active().forEach((r,i)=>{
      const elapsed=seconds/plan.bar-plan.items[i].start
      const index=elapsed<0||elapsed>=plan.items[i].bars?-1:Math.floor(elapsed%1*(+r.sig.value))
      ;[...r.beats.children].forEach((el,k)=>el.classList.toggle('lit',k===index))
    })
    frame=requestAnimationFrame(tick)
  }
  async function run(onlyAnalysis){
    if(playing||loading){stop();status('Mezcla detenida.');return}
    if(new Set(active().map(r=>r.song.value)).size!==active().length){status('Elegí canciones distintas para cada pista.');return}
    if(!onlyAnalysis)focus?.arm('mix')
    const n=++token
    abort=new AbortController()
    const signal=abort.signal
    try{
      loading=true;lock(true);status('Preparando audio…')
      context||=new AudioContext()
      await context.resume()
      if(n!==token)return
      const parts=[],decks=[]
      const current=active()
      for(const id of cache.keys())if(!current.some(r=>r.song.value===id))cache.delete(id)
      if(current.reduce((total,r)=>total+(find(r.song.value).duration||60),0)>1800)throw Error('Elegí pistas que sumen hasta 30 minutos para mezclar en este dispositivo.')
      for(const [i,r] of current.entries()){
        const t=find(r.song.value)
        status('Analizando pista '+'ABC'[i]+'…')
        const buffer=await decode(t,signal)
        if(n!==token||!live())return
        if(!r.bpm.value||!r.cue.value||onlyAnalysis){
          const info=t.bpm?{bpm:t.bpm,cue:0}:analyse(buffer.getChannelData(0),buffer.sampleRate,+r.sig.value)
          if(info){
            if(!r.bpm.value||onlyAnalysis)r.bpm.value=info.bpm
            if(!r.cue.value||onlyAnalysis)r.cue.value=info.cue
          }
        }
        if(!r.bpm.value)throw Error('No detecté un pulso regular. Ingresá los BPM de la pista '+'ABC'[i]+'.')
        parts.push(buffer)
        decks.push({bpm:+r.bpm.value,beats:+r.sig.value,cue:+r.cue.value,seconds:buffer.duration})
      }
      plan=arrangement(decks,$('.mode').value,+$('.bars').value)
      if(onlyAnalysis){
        stop();status('BPM estimados. Revisá el compás y el inicio de cada pista antes de mezclar.');return
      }
      if(plan.items.some(t=>t.rate<.55||t.rate>1.8))throw Error('Las velocidades son muy distintas. Revisá los BPM y el compás.')
      if(!player.remote)player.pause()
      if(focus&&!focus.claim('mix'))return
      loading=false;playing=true;details();lock(true)
      origin=context.currentTime+.12
      job=schedule(context,parts,plan,current.map(volume),origin)
      status(plan.items.map((t,i)=>'ABC'[i]+' ×'+t.rate.toFixed(3)).join('   ·   '))
      tick()
    }catch(e){if(n===token){stop();status(e.message||'No se pudo preparar la mezcla.')}}
  }
  for(const r of rows){
    r.song.onchange=()=>change(r)
    r.bpm.oninput=r.sig.onchange=()=>details()
    r.gain.oninput=()=>{
      r.gain.nextElementSibling.textContent=r.gain.value+'%'
      r.gain.style.setProperty('--pc',r.gain.value+'%')
      job?.nodes[rows.indexOf(r)]?.level.gain.setTargetAtTime(volume(r),context.currentTime,.025)
    }
  }
  $('.mode').onchange=details
  $('.listen').onclick=()=>run(false)
  $('.analyze').onclick=()=>run(true)
  $('.reset').onclick=()=>init([])
  init(seeds.filter(id=>find(id)).slice(0,3))
  const release=()=>{
    stop();cache.clear()
    if(context&&context.state!=='closed')context.close().catch(()=>{})
  }
  release.interrupt=()=>{
    if(playing||loading){stop();status('La reproducción pasó a otra pestaña.')}
  }
  return release
}
