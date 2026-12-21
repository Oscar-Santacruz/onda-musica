import {pool,curate,train} from './curator.js?v=11'
import {scoped} from './account.js?v=11'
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
export function musicStudio({library,prefs,get,output,art,meta,esc,icon,toast,saveList,beforeStart,ask}){
  let model={},el,kind,seed,mode='mix',prompt='Música para una fiesta',result=null,target=null,minutes=45
  let station=[],live='',playing=[],history=[],speaking=false,blocked=false,announced='',voice=false,transition=0
  try{model=JSON.parse(localStorage.getItem(modelKey))||{}}catch{}
  const here=()=>el?.isConnected
  const available=()=>pool(library())
  const $=s=>el?.querySelector(s)
  const save=()=>{try{localStorage.setItem(modelKey,JSON.stringify(model))}catch{}}
  const btn=(k,title,glyph='',cls='',id='')=>`<button type="button" class="btn ${cls}" data-do="${k}" data-value="${esc(id)}">${glyph?icon(glyph,17):''}${esc(title)}</button>`
  function mount(root,page,key){
    el=root;kind=page
    const all=available()
    globalThis.speechSynthesis?.getVoices()
    if(page==='radio'){
      const pick=get(key)||seed||get(output().id)||all[0]
      if(pick&&pick.id!==seed?.id){
        if(live==='radio'){stop();output().pause()}
        seed=pick;history=[];station=[]
      }
      if(!station.length)refreshStation()
    }else if(!result||result.tracks.some(t=>!get(t.id)))generate()
    el.onclick=e=>{
      const b=e.target.closest('[data-do]')
      if(b)act(b.dataset.do,b.dataset.value)
    }
    el.onsubmit=e=>{e.preventDefault();e.stopPropagation();generate();draw()}
    el.oninput=e=>{
      const t=e.target
      if(t.name==='prompt')prompt=t.value
      if(t.name==='minutes')minutes=+t.value
      if(t.name==='voice'){
        voice=t.checked
        if(voice&&!speaker()){voice=false;t.checked=false;toast('Este equipo necesita una voz local en español.')}
      }
      if(t.name==='seed')seedOptions(t.value)
    }
    draw()
  }
  function generate(){
    result=curate(available(),{model,prefs,prompt,minutes,target})
    minutes=result.spec.minutes
  }
  function refreshStation(){
    if(!seed)return
    const tracks=available()
    const pick=omit=>curate(tracks,{seed,mode,model,prefs,omit,limit:12}).tracks
    station=pick(history)
    if(!station.length&&tracks.length){
      history=history.slice(-1)
      station=pick(history)
      if(!station.length&&history[0]!==seed.id&&get(seed.id))station=[seed]
    }
  }
  function speaker(){
    return globalThis.speechSynthesis?.getVoices().find(v=>v.localService&&/^es[-_]/i.test(v.lang))
  }
  function announce(t){
    if(!voice||output().remote||output().muted||announced===t.id||speaking)return
    const v=speaker()
    if(!v)return
    const line=new SpeechSynthesisUtterance('Ahora, '+t.title+'. '+(t.artist||''))
    line.voice=v;line.lang=v.lang;line.volume=.85
    announced=t.id;speaking=true
    const player=output(),level=player.volume,duck=Math.min(.2,level)
    const restore=()=>{speaking=false;if(player.volume===duck&&!player.muted)player.volumeTo(level)}
    line.onend=restore;line.onerror=restore
    if(!player.muted)player.volumeTo(duck)
    speechSynthesis.speak(line)
    setTimeout(()=>{if(speaking&&announced===t.id)restore()},12000)
  }
  function stop(){
    transition++;live='';playing=[];blocked=false
    if(speaking)globalThis.speechSynthesis?.cancel()
    if(here())status()
  }
  async function start(type,tracks){
    if(blocked)return
    const ids=tracks.filter(t=>get(t.id)).map(t=>t.id)
    if(!ids.length){toast('No hay más canciones disponibles.');stop();return}
    const p=output(),run=++transition
    beforeStart();live=type;playing=ids;blocked=true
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
    if(!station.length)refreshStation()
    start('radio',station.slice(0,1))
  }
  function update(type,id){
    if(type==='playing'&&live){
      if(!playing.includes(id)&&!blocked){stop();return}
      if(get(id)&&playing.includes(id))announce(get(id))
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
      <div class="studio-actions">${btn('like','Más como esto','heart','',p.id)}${btn('less','Menos','down','',p.id)}${btn('stop','Terminar sesión')}</div>`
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
      el.innerHTML=head+'<p>Agregá música con títulos identificados para comenzar.</p><button class="btn primary" data-action="import">Importar MP3</button>';return
    }
    const voiceUI=('speechSynthesis' in globalThis&&!output().remote)?`<label class="studio-check"><input type="checkbox" name="voice" ${voice?'checked':''}>Presentar canciones por voz en este equipo</label>`:''
    const editor=radio?`<div class="studio-box">
      ${seed?`<div class="seed-card">${art(seed)}<span class="meta"><small>Radio de</small><b>${esc(seed.title)}</b><span>${esc(seed.artist)}</span></span></div>`:''}
      <input class="field" placeholder="Cambiar de canción o artista" aria-label="Buscar canción para la radio" name="seed" autocomplete="off"><div class="seed-list" data-seeds></div>
      <div class="studio-actions">${[['familiar','Conocidas'],['mix','Equilibrio'],['discover','Descubrir']].map(([k,v])=>btn('mode',v,'',mode===k?'chosen':'',k)).join('')}</div>
      ${voiceUI}</div>`:`<form class="studio-box">
      <label for="askdj">Pedile al DJ</label><input name="prompt" class="field" id="askdj" autocomplete="off" maxlength="180" value="${esc(prompt)}" placeholder="Una hora de funk para bailar, sin rock">
      <div class="studio-actions">${choices.map(c=>btn('prompt',c,'',prompt===c?'chosen':'',c)).join('')}</div>
      <div class="studio-actions"><label>Duración <select class="field" name="minutes">${[...new Set([15,30,45,60,90,120,180,240,minutes])].sort((a,b)=>a-b).map(m=>`<option value="${m}" ${minutes===m?'selected':''}>${m} min</option>`).join('')}</select></label>
      <button class="btn primary" type="submit">${icon('wave',18)}Armar selección</button></div>
      ${voiceUI}</form>`
    const label=radio?'A continuación':result.spec.label+' · '+Math.round(list.reduce((s,t)=>s+(t.duration||190),0)/60)+' min aprox.'
    el.innerHTML=head+editor+`<div class="studio-box now-box" data-current hidden></div>
      <div class="studio-actions major-actions">
        ${btn('play',radio?(live==='radio'?'Reiniciar radio':'Encender radio'):'Reproducir',radio?'radio':'play','primary')}
        ${btn('save','Guardar playlist','list')}${btn('retry','Otra selección','refresh')}
        <button type="button" class="btn" data-action="devices">${icon('device',18)}${esc(output().name||'Dispositivos')}</button>
      </div>
      <div class="head-row"><h2>${esc(label)}</h2><small>${list.length} temas</small></div>
      ${!radio?`<div class="studio-actions">${[[.22,'Suave'],[.56,'Media'],[.94,'Alta'],[null,'Auto']].map(([value,l])=>btn('energy',l,'',value===target?'chosen':'',value??'auto')).join('')}</div>`:''}
      <div class="studio-lines">${rows(list)||'<p>Sin más coincidencias. Revisá los filtros o agregá canciones a tu biblioteca.</p>'}</div>
      <details class="studio-notes"><summary>Cómo elige la música</summary>
      <p>El modelo reconoce ambientes en español y aprende en este navegador con «Más como esto» y «Menos». Usa títulos, artistas, estilos, favoritos y escuchas recientes. La energía es estimada. Si faltan coincidencias, completa con otros temas disponibles. La voz requiere una voz local en español.</p>
      ${btn('reset','Borrar aprendizaje local','trash')}</details>`
    status()
  }
  function act(k,v){
    const radio=kind==='radio',list=radio?station:result.tracks,p=output()
    if(k==='toggle'){p.toggle();return}
    if(k==='next'){if(!skip())p.next();return}
    if(k==='stop'){stop();p.pause();return}
    if(k==='reset'){
      ask('Borrar aprendizaje','Se eliminarán las preferencias que le enseñaste al DJ en este navegador. Tus playlists y favoritos se conservan.','Borrar',()=>{model={};save();refreshStation();generate();draw()})
      return
    }
    if(k==='save')return saveList(radio?'Radio de '+seed.title:'DJ · '+result.spec.label,radio?[seed.id,...list.map(t=>t.id)]:list.map(t=>t.id))
    if(k==='play'||k==='pick'){
      const first=k==='pick'?get(v):radio?seed:list[0]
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
    if(k==='like'||k==='less'){
      if(!get(v))return
      train(get(v),k==='like',model);save()
      toast(k==='like'?'Voy a priorizar música parecida.':'Voy a bajar la frecuencia de estos temas.')
      if(live==='radio')refreshStation()
      if(k==='less'){if(!skip())p.next();return}
    }
    if(k==='replace'){
      const other=curate(available(),{seed:radio?seed:null,prompt:radio?'':prompt,model,prefs,mode,omit:list.map(t=>t.id),limit:1}).tracks[0]
      const i=list.findIndex(t=>t.id===v)
      if(other&&i>=0)list[i]=other
      else if(i>=0&&list.length>1)list.splice(i,1)
      else toast('No quedan más alternativas en la biblioteca.')
      draw();return
    }
    if(k==='mode')mode=v
    if(k==='prompt'){prompt=v;target=null}
    if(k==='energy')target=v==='auto'?null:Number(v)
    if(radio)refreshStation()
    else generate()
    draw()
  }
  return {mount,update,ended,skip,stop,get active(){return live},get seed(){return seed?.id||''},fill:tracks=>curate(tracks,{model,prefs,prompt:'Fiesta para bailar',minutes:100,limit:10}).tracks}
}
