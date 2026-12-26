import {profileHeader,scoped} from './account.js?v=11'
import {request} from './cloud.js?v=14'

const endpoint='/api/radio/voice'
const preference=scoped('musica:voice-id')
const localVoice=()=>globalThis.speechSynthesis?.getVoices().find(v=>v.localService&&/^es([-_]|$)/i.test(v.lang))
const localExample='Estás escuchando Música. Soy tu DJ. Subí el volumen, que empieza la sesión.'
const post=data=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
export function djNarrator({output,toast,esc,icon,root,access=globalThis.document?.body?.dataset?.djVoice||'local'}){
  // Enabling paid narration only lasts for this tab. Remember just the voice ID.
  let mode='off',id='',voices=[],next='',loading=false,note='',settings=false,ctx,current,last='',remaining=null
  const clips=new Map()
  try{id=localStorage.getItem(preference)||''}catch{}
  const node=()=>root()?.querySelector('[data-dj-voice-panel]')
  const chip=(key,label)=>`<button type="button" class="btn ${mode===key?'chosen':''}" data-do="voice-mode" data-value="${key}" aria-pressed="${mode===key}">${label}</button>`
  function markup(){
    if(output().remote)return '<p>La voz del DJ se reproduce en el equipo que emite la música.</p>'
    const ready=access==='ready'
    const setup=access==='setup'
    const selecting=mode==='eleven'
    const canTest=mode==='device'||(selecting&&id&&!loading&&voices.some(v=>v.id===id))
    return `<div class="voice-head">${icon('volume',18)}<b>Voz del DJ</b></div>
      <div class="studio-actions" role="group" aria-label="Voz del DJ">${chip('off','Sin voz')}${chip('device','Dispositivo')}
        ${ready?chip('eleven','ElevenLabs'):setup?'<button type="button" class="btn" data-do="voice-setup" aria-expanded="'+settings+'">ElevenLabs · Configurar</button>':''}
      </div>
      ${setup&&settings?`<div class="voice-setup"><p>Guardá <strong>ELEVENLABS_API_KEY</strong> como secreto de Música en Configuración → Variables de entorno y secretos. Habilitá lectura de voces y síntesis de voz. Volvé a abrir la radio al publicarse la versión con la clave.</p><div class="studio-actions"><a href="https://elevenlabs.io/app/developers/api-keys" target="_blank" rel="noopener noreferrer">Claves de ElevenLabs</a><a href="https://chatgpt.com/sites" target="_blank" rel="noopener noreferrer">Abrir Sites</a></div></div>`:''}
      ${ready&&mode!=='eleven'?'<p>ElevenLabs usa créditos del titular para presentar canciones. Solo se activa en esta pestaña.</p>':''}
      ${selecting?`<p>ElevenLabs recibe el título y el artista de cada tema del catálogo o de tu cuenta que suene en esta sesión. La prueba y cada anuncio nuevo usan créditos. Máximo 40 pedidos diarios.</p>
        ${voices.length?`<select class="field" aria-label="Elegí una voz de ElevenLabs" name="eleven-id">${voices.map(v=>`<option value="${esc(v.id)}" ${v.id===id?'selected':''}>${esc(v.name)}${v.spanish?' · Español':''}</option>`).join('')}</select>`:''}`:''}
      <div class="studio-actions voice-tools">
        ${canTest?`<button type="button" class="btn" data-do="voice-test">${icon('play',15)}Probar voz</button>`:''}
        ${selecting&&!loading?`<button class="text-btn" type="button" data-do="voice-list">${next?'Más voces':'Actualizar voces'}</button>`:''}
        ${selecting&&remaining!=null?`<small>${remaining} pedidos de voz disponibles hoy</small>`:''}
      </div><p class="voice-status" role="status">${esc(note)}</p>`
  }
  function paint(){const box=node();if(box?.isConnected)box.innerHTML=markup()}
  function report(text){
    note=text
    const box=node()?.querySelector('.voice-status')
    if(box?.isConnected)box.textContent=note
    else if(text)toast(text)
  }
  function save(value){
    id=value
    try{localStorage.setItem(preference,id)}catch{}
  }
  async function list(){
    if(loading||access!=='ready')return
    loading=true;note='Buscando voces de ElevenLabs…';paint()
    try{
      const data=await request(endpoint,post({action:'voices',next}),12500)
      const all=next?[...voices,...data.voices]:data.voices
      voices=[...new Map(all.map(v=>[v.id,v])).values()]
      next=data.next
      if(!voices.some(v=>v.id===id))save(voices[0]?.id||'')
      if(mode==='eleven')note=voices.length?'':'Agregá una voz a tu biblioteca de ElevenLabs y actualizá la lista.'
    }catch(e){if(mode==='eleven')note=e.message}
    finally{loading=false;paint()}
  }
  function prime(){
    if(mode!=='eleven'||output().remote)return
    try{
      const Context=globalThis.AudioContext||globalThis.webkitAudioContext
      if(!ctx||ctx.state==='closed')ctx=new Context()
      if(ctx.state!=='running')ctx.resume().catch(()=>{})
    }catch{}
  }
  function silence(){
    const item=current
    if(!item)return
    current=null
    clearTimeout(item.timer)
    item.abort?.abort()
    if(item.line){item.line.onend=item.line.onerror=null;globalThis.speechSynthesis?.cancel()}
    if(item.source){item.source.onended=null;try{item.source.stop()}catch{};item.source.disconnect();item.gain.disconnect()}
    const p=item.player
    if(p?.audio&&item.duck!==undefined&&p.audio.volume===item.duck){
      try{p.audio.volume=p.volume}catch{}
    }
    if(item.loading)report('')
  }
  function valid(item){
    const p=output()
    return item===current&&item.player===p&&!p.remote&&!p.muted&&(!item.track||(p.playing&&p.id===item.track.id))
  }
  function duck(item){
    const p=item.player
    if(!p.audio||!p.playing)return
    item.duck=Math.min(.15,p.volume*.25)
    // Change only the actual element. Never save this temporary level to the queue.
    try{p.audio.volume=item.duck}catch{}
  }
  function begin(item){
    item.loading=false
    duck(item)
    item.timer=setTimeout(()=>{if(item===current)silence()},16000)
    return ()=>{if(item===current)silence()}
  }
  function local(item,reason=''){
    const v=localVoice()
    if(!v||!globalThis.SpeechSynthesisUtterance){
      silence();report(reason||'Este equipo necesita una voz local en español.');return
    }
    const t=item.track
    const line=item.line=new SpeechSynthesisUtterance(t?'Ahora suena '+t.title+(t.artist?', de '+t.artist:''):localExample)
    line.voice=v;line.lang=v.lang;line.volume=Math.min(1,item.player.volume*1.1)
    line.onend=begin(item)
    line.onerror=()=>{if(item===current){silence();report('No se pudo reproducir la voz del dispositivo.')}}
    report(reason?reason+' Se usó la voz del dispositivo.':'Voz del dispositivo.')
    try{globalThis.speechSynthesis.speak(line)}catch{line.onerror()}
  }
  async function clip(item){
    const t=item.track
    const key=JSON.stringify([id,t?.id,t?.title,t?.artist])
    if(clips.has(key))return clips.get(key)
    const params=post(t?{action:'track',voice:id,id:t.id}:{action:'preview',voice:id})
    item.abort=new AbortController()
    const timer=setTimeout(()=>item.abort.abort(),12500)
    try{
      const res=await fetch(endpoint,{...params,headers:{...params.headers,...profileHeader(),'X-Onda':'1'},cache:'no-store',
        credentials:'same-origin',redirect:'error',signal:item.abort.signal})
      if(!res.ok){
        const msg=(await res.json().catch(()=>null))?.error
        throw Error(msg||'No se pudo generar la voz de ElevenLabs.')
      }
      if(!res.headers.get('Content-Type')?.includes('audio/mpeg'))throw Error('Volvé a abrir Música con tu cuenta.')
      const bytes=await res.arrayBuffer()
      if(!valid(item))return
      remaining=res.headers.get('X-Voice-Remaining')
      const decoded=await ctx.decodeAudioData(bytes)
      if(clips.size>=10)clips.delete(clips.keys().next().value)
      clips.set(key,decoded)
      return decoded
    }finally{clearTimeout(timer)}
  }
  async function play(track){
    const player=output()
    if(player.remote||mode==='off')return
    if(player.muted){if(!track)report('Activá el sonido para probar la voz.');return}
    if(track&&(!player.playing||track.id!==player.id||last===track.id))return
    silence()
    if(track)last=track.id
    const item=current={player,track}
    if(mode==='device')return local(item)
    if(!id||!voices.some(v=>v.id===id)||loading)return local(item,'Todavía no hay una voz de ElevenLabs disponible.')
    if(track&&(!track.cloud&&!track.publicCopy||track.demo))return local(item,'Este archivo solo está en el dispositivo.')
    try{
      prime()
      if(!ctx||ctx.state==='closed')throw Error('El navegador no permite usar la voz de ElevenLabs.')
      if(ctx.state!=='running'){
        await Promise.race([ctx.resume(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Tocá Probar voz para habilitar el audio.')),900))])
      }
      if(!valid(item))return
      item.loading=true;report('Preparando la voz de ElevenLabs…')
      const audio=await clip(item)
      if(!valid(item))return
      if(ctx.state!=='running')throw Error('Tocá Probar voz para habilitar el audio.')
      const source=item.source=ctx.createBufferSource(),gain=item.gain=ctx.createGain()
      source.buffer=audio
      gain.gain.value=Math.min(1,player.volume*1.15)
      source.connect(gain);gain.connect(ctx.destination)
      source.onended=begin(item)
      note='ElevenLabs · '+voices.find(v=>v.id===id).name
      paint();source.start()
    }catch(e){
      if(!valid(item))return
      const msg=e.name==='Error'?e.message:'No se pudo reproducir la voz de ElevenLabs.'
      silence()
      if(track){
        // After a failure, avoid charging for repeated attempts on every skip.
        mode=localVoice()?'device':'off'
        paint()
        if(mode==='device')local(current={player,track},msg)
        else report(msg+' La música sigue sin voz.')
      }else report(msg)
    }
  }
  function action(k,v){
    if(output().remote){silence();paint();return}
    if(k==='voice-setup'){settings=!settings;paint();return}
    if(k==='voice-list'){silence();return list()}
    if(k==='voice-test')return play(null)
    if(k==='voice-id'&&voices.some(t=>t.id===v)){silence();save(v);note='';paint();return}
    if(k!=='voice-mode'||!['off','device','eleven'].includes(v)||v==='eleven'&&access!=='ready')return
    silence();mode=v;last='';settings=false;note=''
    if(mode==='eleven'){
      prime()
      if(!voices.length)return list()
    }
    paint()
  }
  let remote=false
  function update(type){
    const p=output()
    if(!!p.remote!==remote){remote=!!p.remote;silence();paint()}
    if(type==='track'&&p.id!==last)last=''
    if(current&&(!valid(current)||type==='volume'||type==='track'&&current.track?.id!==p.id))silence()
  }
  globalThis.addEventListener?.('pagehide',()=>{silence();clips.clear();ctx?.close().catch(()=>{})})
  return {html:()=>`<section class="voice-panel" data-dj-voice-panel>${markup()}</section>`,
    action,update,play,silence,prime,reset(){silence();last=''}}
}
