import {pool,curate as basicCurate,train,interpret,classicMatch,isEdit} from './curator.js?v=26'
import {djNarrator} from './dj-voice.js?v=21'
import {scoped} from './account.js?v=11'
import {request} from './cloud.js?v=14'
const vintage='Reguetón de 2000 a 2009. Incluí remixes de clásicos y alterná artistas. Sin afro house.'
const choices=['Fiesta','Entrenar','Enfoque','Relax','Ruta','Recuerdos']
const signals={
  djia:Array.from({length:30},(_,i)=>{const h=6+Math.abs(Math.sin(i*.26)*Math.cos(i*.65)*69)
    return `<rect x="${i*5}" y="${46-h/2}" rx="2" width="3.2" height="${h}"/>`}).join(''),
  radio:Array.from({length:12},(_,i)=>`<circle cx="94" cy="46" r="${6+i*5.9}" fill="none" stroke="currentColor" stroke-width="${i%4?1.4:3}"/>`).join(''),
  party:Array.from({length:10},(_,i)=>`<path d="M${i*13} 98l45-102" stroke="currentColor" stroke-width="${4+i*.6}"/>`).join('')
}
export const studioStrip=icon=>`<section class="studio-strip" aria-label="Modos de escucha">${[
  ['djia','DJ con IA','Pedile una mezcla','wave'],['radio','Radio','Desde una canción','radio'],['party','Jam con QR','Armá una fiesta','jam']
].map(([page,title,copy,glyph])=>`<button class="sound-${page}" data-action="${page}"><svg aria-hidden="true" viewBox="0 0 154 92" fill="currentColor">${signals[page]}</svg>
  ${icon(glyph,23)}<span><b>${title}</b><small>${copy}</small></span></button>`).join('')}</section>`
const modelKey=scoped('music-taste-1')
export function musicStudio({library,prefs,get,output,art,meta,esc,icon,toast,saveList,beforeStart,ask,less,affinity,guest}){
  const curate=(tracks,opts)=>basicCurate(tracks,{...opts,affinity:affinity?.()})
  let model={},el,kind,seed,mode='mix',prompt='Música para una fiesta',result=null,target=null,minutes=45
  let initialPreset=false
  let intent='',aiIds=[],aiNote='',sequence=0,thinking=false
  const radioAI=globalThis.document?.body?.dataset?.radioAi||'local'
  let station=[],live='',playing=[],history=[],blocked=false,transition=0
  const narrator=djNarrator({output,toast,esc,icon,root:()=>el})
  try{model=JSON.parse(localStorage.getItem(modelKey))||{}}catch{}
  const here=()=>el?.isConnected
  const allowed=t=>t&&!prefs.dislikes?.includes(t.id)
  const available=()=>pool(library()).filter(allowed)
  const $=s=>el?.querySelector(s)
  const save=()=>{try{localStorage.setItem(modelKey,JSON.stringify(model))}catch{}}
  const btn=(k,title,glyph='',cls='',id='')=>`<button type="button" class="btn ${cls}" data-do="${k}" data-value="${esc(id)}">${glyph?icon(glyph,17):''}${esc(title)}</button>`
  function mount(root,page,key){
    el=root;kind=page
    const all=available()
    globalThis.speechSynthesis?.getVoices()
    if(page==='radio'){
      const pick=[get(key),seed,get(output().id),all[0]].find(allowed)
      if(pick&&pick.id===seed?.id&&pick.acoustic!==seed.acoustic){seed=pick;station=[]}
      if(pick&&pick.id!==seed?.id){
        if(live==='radio'){stop();output().pause()}
        resetRadio();seed=pick;history=[];station=[]
      }
      if(key==='regueton-2000'&&!initialPreset){
        initialPreset=true
        setClassics()
      }else if(!station.length||station.some(t=>!allowed(get(t.id))))refreshStation()
    }else if(!result||result.tracks.some(t=>!get(t.id)||!allowed(t)))generate()
    el.onclick=e=>{
      const b=e.target.closest('[data-do]')
      if(b)act(b.dataset.do,b.dataset.value)
    }
    el.onsubmit=e=>{e.preventDefault();e.stopPropagation();generate();draw()}
    el.oninput=e=>{
      const t=e.target
      if(t.name==='prompt')prompt=t.value
      if(t.name==='wish')intent=t.value
      if(t.name==='minutes')minutes=+t.value
      if(t.name==='eleven-id')narrator.action('voice-id',t.value)
      if(t.name==='seed')seedOptions(t.value)
    }
    draw()
  }
  function generate(){
    result=curate(available(),{model,prefs,prompt,minutes,target})
    minutes=result.spec.minutes
  }
  function resetRadio(){
    sequence++;thinking=false;aiIds=[];aiNote=''
  }
  function classicSeed(prefer=false){
    const spec=interpret(intent)
    if(!spec.classics||live)return
    const candidates=available().filter(t=>classicMatch(t,spec))
    if(!candidates.length||!prefer&&seed&&classicMatch(seed,spec))return
    seed=candidates.find(t=>/^bandoleros\b/i.test(t.title)&&!isEdit(t))||candidates.find(t=>!isEdit(t))||candidates[0]
    history=[]
  }
  function setClassics(){
    resetRadio()
    intent=vintage
    classicSeed(true)
    refreshStation()
    aiNote=radioAI==='ready'?'Tocá Armar con IA para que OpenAI ordene la selección.':''
  }
  async function planRadio(){
    if(thinking||radioAI!=='ready'||!seed)return
    classicSeed()
    const eligible=t=>t&&(t.cloud||t.publicCopy)&&!t.demo
    const candidates=curate(available().filter(eligible),{seed,mode,model,prefs,prompt:intent,omit:history,limit:36}).tracks
    if(!candidates.length&&interpret(intent).classics){resetRadio();refreshStation();aiNote='Faltan más clásicos que coincidan en el catálogo. No se consumió una consulta de IA.';draw();return}
    if(!eligible(seed)||!candidates.length){toast('Elegí un tema de tu cuenta o del catálogo con otras canciones disponibles.');return}
    const seq=++sequence
    thinking=true;aiNote='Armando tu selección con OpenAI…';draw()
    try{
      const plan=await request('/api/radio/ai',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({seed:seed.id,mode,prompt:intent,ids:candidates.map(t=>t.id)})})
      if(sequence!==seq)return
      aiIds=plan.ids.filter(id=>allowed(get(id))&&candidates.some(t=>t.id===id))
      aiNote='OpenAI · '+plan.reason+' · '+plan.remaining+' pedidos disponibles hoy.'
    }catch(e){
      if(sequence!==seq)return
      aiIds=[];aiNote=e.message+' Sigue la radio local.'
    }finally{
      if(sequence===seq){thinking=false;refreshStation();if(kind==='radio')draw()}
    }
  }
  function refreshStation(){
    if(!seed)return
    const tracks=available()
    const pick=omit=>curate(tracks,{seed,mode,model,prefs,prompt:intent,omit,limit:12}).tracks
    const priority=aiIds.filter(id=>id!==seed.id&&!history.includes(id)).map(get).filter(allowed)
    station=priority.length?priority:pick(history)
    if(aiIds.length&&!priority.length){aiIds=[];aiNote='Terminó la selección de OpenAI. La radio sigue en modo local.'}
    if(!station.length&&tracks.length){
      history=history.slice(-1)
      station=pick(history)
      if(!station.length&&history[0]!==seed.id&&allowed(get(seed.id))&&(!interpret(intent).classics||classicMatch(seed,interpret(intent))))station=[seed]
    }
  }
  function silence(){narrator.silence()}
  function stop(){
    transition++;live='';playing=[];blocked=false
    narrator.reset()
    if(here())status()
  }
  async function start(type,tracks){
    if(blocked)return
    const ids=tracks.filter(t=>allowed(get(t.id))).map(t=>t.id)
    if(!ids.length){toast('No hay más canciones disponibles.');stop();return}
    const p=output(),run=++transition
    beforeStart();narrator.reset();narrator.prime()
    live=type;playing=ids;blocked=true
    if(!p.remote)p.repeat=0
    const ok=await p.start(ids,ids[0],false,0,true)
    if(transition!==run)return
    blocked=false
    if(ok===false||!p.playing){stop();return}
    if(type==='radio'){
      history=[...history,p.id].slice(-500)
      refreshStation()
    }
    if(here())draw()
  }
  function advance(){
    if(blocked)return
    if(!station.length||station.some(t=>!allowed(get(t.id))))refreshStation()
    if(!station.length){output().pause();stop();return}
    start('radio',station.slice(0,1))
  }
  function update(type,id){
    narrator.update(type)
    if(type==='volume')return
    if(type==='playing'&&live){
      if(!playing.includes(id)&&!blocked){stop();return}
      if(get(id)&&playing.includes(id))narrator.play(get(id))
    }
    if(here())status()
  }
  function ended(){
    if(live==='radio'){advance();return true}
    stop();return false
  }
  function skip(){
    if(live==='radio'&&playing.includes(output().id)){advance();return true}
    return false
  }
  function status(){
    const node=$('[data-current]'),p=output()
    if(!node)return
    const t=p.track
    node.hidden=!live||!t
    if(node.hidden){node.innerHTML='';return}
    node.innerHTML=`<div class="session-now">${art(t)}<span class="meta"><small>${live==='radio'?'Radio continua':'DJ con IA'} · ${esc(p.name||'Este dispositivo')}</small><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></span>
      ${btn('toggle',p.playing?'Pausar':'Seguir',p.playing?'pause':'play') }${btn('next','Siguiente','next')}</div>
      <div class="studio-actions">${btn('like','Más como esto','heart','',p.id)}${btn('less','Menos de esta','less','',p.id)}${btn('stop','Terminar sesión')}</div>`
  }
  function rows(tracks){
    return tracks.map(t=>`<div class="studio-line">
      <button type="button" data-do="pick" data-value="${esc(t.id)}">${art(t)}${meta(t)}${icon('play',15)}</button>
      <span>${esc(t.category||'')}</span><button class="ico" data-do="replace" data-value="${esc(t.id)}" title="Cambiar canción" aria-label="Cambiar ${esc(t.title)}">${icon('refresh',18)}</button></div>`).join('')
  }
  function seedOptions(q){
    const clean=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    const matches=available().filter(t=>clean(t.title+' '+t.artist+' '+t.category).includes(clean(q.trim()))).slice(0,10)
    $('[data-seeds]').innerHTML=q?matches.map(t=>`<button type="button" data-do="seed" data-value="${esc(t.id)}">${art(t)}${meta(t)}</button>`).join('')||'<p>Sin coincidencias en tu biblioteca.</p>':''
  }
  function draw(){
    if(!here())return
    const radio=kind==='radio',list=radio?station:result?.tracks||[]
    const head=`<div class="studio-hero sound-${kind}"><svg class="studio-motif" aria-hidden="true" viewBox="0 0 154 92" fill="currentColor">${signals[kind]}</svg>
      <div class="eyebrow">${radio?'ESTACIÓN PERSONAL':'MODELO LOCAL'}</div>
      <h1>${radio?'Radio inteligente':'DJ con IA'}</h1>
      <p>${radio?'Partí de un tema y descubrí otros de tu colección. La radio se renueva mientras escuchás.':'Describí el ambiente, los artistas y el tiempo que tenés. El DJ elige y ordena tus MP3.'}</p></div>`
    if(!available().length){
      el.innerHTML=head+(pool(library()).length?'<p>Marcaste todos los temas disponibles con «Menos de esta».</p><button class="btn" data-action="less-list">Ver No me gusta</button>':'<p>Agregá música con títulos identificados para comenzar.</p><button class="btn primary" data-action="import">Importar MP3</button>');return
    }
    const voiceUI=narrator.html()
    const classicInfo=radio&&interpret(intent).classics
      ?'Se toma la época del tema original. '+(list.some(isEdit)?'La selección incluye remixes.':''):''
    const radioTools=radio?`<div class="radio-wish">
      <div class="wish-label"><label for="radio-wish">¿Qué querés escuchar?</label>
        <button type="button" class="btn wish-example" data-do="regueton" ${thinking?'disabled':''}>Reguetón 2000</button></div>
      <input class="field" type="text" maxlength="180" autocomplete="off" id="radio-wish" name="wish" ${thinking?'disabled':''} value="${esc(intent)}" placeholder="Funk para la ruta, con menos voces">
      <div class="studio-actions">${btn('tune','Ajustar radio','radio')}
      ${radioAI==='ready'?'<button type="button" class="btn primary" data-do="plan" '+(thinking?'disabled':'')+'>'+icon('wave',17)+'Armar con IA</button>':''}</div>
      ${radioAI==='ready'?'<p>OpenAI recibe tu pedido, el tema inicial y hasta 36 opciones con sus etiquetas y marcas de favorito. Cada selección usa la API una vez. Límite de 20 al día.</p>':''}
      ${radioAI==='setup'?'<details><summary>Activar OpenAI para mi radio</summary><p>En <a href="https://chatgpt.com/sites" target="_blank" rel="noopener noreferrer">ChatGPT Sites</a>, abrí Música, elegí Más acciones y entrá en Configuración. Agregá <strong>OPENAI_API_KEY</strong> en las variables de entorno. Marcala como secreto, ingresá el valor y guardá. Se aplica al volver a publicar el sitio.</p><p>No pegues la clave en la radio ni en un chat. La API se cobra por separado y solo tu cuenta puede usarla. Ajustar radio funciona sin clave.</p></details>':''}
      <p>${esc(classicInfo)}</p><p role="status">${esc(aiNote)}</p></div>`:''
    const editor=radio?`<div class="studio-box">
      ${seed?`<div class="seed-card">${art(seed)}<span class="meta"><small>Radio de</small><b>${esc(seed.title)}</b><span>${esc(seed.artist)}</span></span></div>`:''}
      <input class="field" placeholder="Cambiar de canción o artista" aria-label="Buscar canción para la radio" name="seed" autocomplete="off"><div class="seed-list" data-seeds></div>
      <div class="studio-actions">${[['familiar','Conocidas'],['mix','Equilibrio'],['discover','Descubrir']].map(([k,v])=>btn('mode',v,'',mode===k?'chosen':'',k)).join('')}</div>
      <button class="btn ac-open" type="button" data-action="motor" data-id="${esc(seed?.id||'')}">${icon('wave',17)}${seed?.acoustic?'Sonido y similares':'Motor de sonido'}</button>
      ${radioTools}${voiceUI}</div>`:`<form class="studio-box">
      <label for="askdj">Pedile al DJ</label><input name="prompt" class="field" id="askdj" autocomplete="off" maxlength="180" value="${esc(prompt)}" placeholder="Una hora de funk para bailar, sin rock">
      <div class="studio-actions">${choices.map(c=>btn('prompt',c,'',prompt===c?'chosen':'',c)).join('')}</div>
      <div class="studio-actions"><label>Duración <select class="field" name="minutes">${[...new Set([15,30,45,60,90,120,180,240,minutes])].sort((a,b)=>a-b).map(m=>`<option value="${m}" ${minutes===m?'selected':''}>${m} min</option>`).join('')}</select></label>
      <button class="btn primary" type="submit">${icon('wave',18)}Armar selección</button></div>
      ${voiceUI}</form>`
    const label=radio?'A continuación':result.spec.label+' · '+Math.round(list.reduce((s,t)=>s+(t.duration||190),0)/60)+' min aprox.'
    el.innerHTML=head+editor+`<div class="studio-box now-box" data-current hidden></div>
      <div class="studio-actions major-actions">
        ${btn('play',radio?(live==='radio'?'Reiniciar radio':'Encender radio'):'Reproducir',radio?'radio':'play','primary')}
        ${btn('save',guest?'Guardar playlist':'Guardar playlist pública','list')}${btn('retry','Otra selección','refresh')}
        <button type="button" class="btn" data-action="devices">${icon('device',18)}${esc(output().name||'Dispositivos')}</button>
      </div>
      <div class="head-row"><h2>${esc(label)}</h2><small>${list.length} temas</small></div>
      ${!radio?`<div class="studio-actions">${[[.22,'Suave'],[.56,'Media'],[.94,'Alta'],[null,'Auto']].map(([value,l])=>btn('energy',l,'',value===target?'chosen':'',value??'auto')).join('')}</div>`:''}
      <div class="studio-lines">${rows(list)||'<p>Sin más coincidencias. Revisá los filtros o agregá canciones a tu biblioteca.</p>'}</div>
      <details class="studio-notes"><summary>Cómo elige la música</summary>
      <p>El modelo reconoce ambientes en español y aprende en este navegador con «Más como esto». Con «Menos de esta» excluís el tema hasta que lo quites de Favoritos → No me gusta. Usa títulos, artistas, estilos, favoritos y escuchas recientes. La energía es estimada. Si faltan coincidencias, completa con otros temas disponibles. Las presentaciones por voz se escuchan en el equipo que reproduce la música.</p>
      ${btn('reset','Borrar aprendizaje local','trash')}</details>`
    status()
  }
  function act(k,v){
    const radio=kind==='radio',list=radio?station:result.tracks,p=output()
    if(k.startsWith('voice-'))return narrator.action(k,v)
    if(k==='regueton'&&radio){setClassics();draw();return}
    if(k==='plan'&&radio)return planRadio()
    if(k==='like'&&radio)resetRadio()
    if(radio&&['tune','seed','mode','retry','reset'].includes(k))resetRadio()
    if(k==='toggle'){p.toggle();return}
    if(k==='next'){if(!skip())p.next();return}
    if(k==='stop'){stop();p.pause();return}
    if(k==='reset'){
      ask('Borrar aprendizaje','Se eliminarán las preferencias que le enseñaste al DJ en este navegador. Tus playlists y favoritos se conservan.','Borrar',()=>{model={};save();refreshStation();generate();draw()})
      return
    }
    if(k==='save')return saveList(radio?'Radio de '+seed.title:'DJ · '+result.spec.label,radio?[seed,...list].filter(allowed).map(t=>t.id):list.map(t=>t.id))
    if(k==='play'||k==='pick'){
      const first=k==='pick'?get(v):radio&&allowed(seed)?seed:list[0]
      if(!first)return toast('No hay música disponible para esa selección.')
      if(radio){history=[];start('radio',[first])}
      else start('djia',list.slice(Math.max(0,list.findIndex(t=>t.id===first.id))))
      return
    }
    if(k==='seed'){
      if(live==='radio'){stop();p.pause()}
      seed=get(v);station=[];history=[]
      const u=new URL(location.href)
      u.searchParams.set('radio',v)
      window.history.replaceState({onda:{page:'radio',key:v}},'',u)
    }
    if(k==='less'){less(v);return}
    if(k==='like'){
      if(!get(v))return
      train(get(v),true,model);save()
      toast('Voy a priorizar música parecida.')
      if(live==='radio')refreshStation()
    }
    if(k==='replace'){
      if(radio){resetRadio();aiNote='Selección ajustada en este dispositivo.'}
      const other=curate(available(),{seed:radio?seed:null,prompt:radio?'':prompt,model,prefs,mode,omit:list.map(t=>t.id),limit:1}).tracks[0]
      const i=list.findIndex(t=>t.id===v)
      if(other&&i>=0)list[i]=other
      else if(i>=0&&list.length>1)list.splice(i,1)
      else toast('No quedan más alternativas en la biblioteca.')
      draw();return
    }
    if(k==='mode')mode=v
    if(k==='tune'){classicSeed();aiNote='Selección local actualizada.'}
    if(k==='prompt'){prompt=v;target=null}
    if(k==='energy')target=v==='auto'?null:Number(v)
    if(radio)refreshStation()
    else generate()
    draw()
  }
  function tasteChanged(){
    if((seed||kind==='radio')&&!allowed(seed)){resetRadio();seed=available()[0]}
    if(seed)refreshStation()
    else station=[]
    if(result)generate()
    if(here())draw()
  }
  return {mount,update,ended,skip,stop,silence,tasteChanged,get active(){return live},get seed(){return seed?.id||''},fill:tracks=>curate(tracks,{model,prefs,prompt:'Fiesta para bailar',minutes:100,limit:10}).tracks}
}
