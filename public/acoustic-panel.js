import {measured,neighbors,keyName,tempo,character,genreHint} from './acoustic.js?v=26'
import {request} from './cloud.js?v=25'
import {getAudio,updateTrack} from './library.js?v=25'

export function acousticPanel({guest,library,local,cloud,refresh,redraw,toast,ask,esc,signInLink,cmd,btn,art,meta,rows,icon,current,size,loaded}){
  let job=null,progress=null,selected='',mode='sound',message='',failed=false,filter='',sourceKind='',checking=false,checkNote=''
  const digits=n=>n.toLocaleString('es-PY')
  const base=()=>[...library().values()].filter(t=>!t.community&&!t.publicCopy&&!t.demo&&(t.local||t.cloud))
  const pending=tracks=>tracks.filter(t=>!measured(t))
  const onPage=()=>document.querySelector('.ac-lab')
  const status=()=>{
    if(!progress)return message
    const s=progress
    const name=job&&!job.paused?s.title:''
    return [message,name,digits(s.saved)+' guardados',s.skipped?digits(s.skipped)+' ya analizados':'',s.unmatched?digits(s.unmatched)+' sin coincidencia':'',s.failed?digits(s.failed)+' con error':''].filter(Boolean).join(' · ')
  }
  function progressUI(){
    if(!progress&&!message)return ''
    return `<div class="ac-progress" ${failed?'data-error':''}>
      ${progress?`<div><strong data-ac-tally>${digits(progress.done)} / ${digits(progress.total)}</strong><progress aria-label="Archivos revisados" value="${progress.done}" max="${progress.total}"></progress></div>`:''}
      <p data-ac-status role="status">${esc(status())}</p>
      ${job?`<div class="ac-actions">${btn('ac-pause',job.paused?'Continuar':'Pausar',job.paused?'play':'pause')}${btn('ac-stop','Detener','close')}</div>`:''}
      ${!job&&progress?.failedNames.length?`<p>Revisá ${progress.failedNames.map(esc).join(' · ')}.</p>`:''}
      ${!job&&progress?.unmatched&&sourceKind==='folder'?'<p>Solo se vinculan archivos idénticos que ya figuran en tu biblioteca. Los demás quedan intactos.</p>':''}
    </div>`
  }
  let last=0
  function update(s){
    progress=s
    const section=onPage()
    if(!section||Date.now()-last<240&&s.done<s.total)return
    last=Date.now()
    const bar=section.querySelector('progress')
    if(bar){bar.max=s.total;bar.value=s.done}
    const tally=section.querySelector('[data-ac-tally]')
    if(tally)tally.textContent=digits(s.done)+' / '+digits(s.total)
    const label=section.querySelector('[data-ac-status]')
    if(label)label.textContent=status()
  }
  async function storeRemote(items){
    if(!items.length)return new Set()
    const body=JSON.stringify({items})
    // The server applies the same ID and descriptor idempotently if a
    // successful write loses its response. Never retry rejected credentials.
    for(let attempt=0;;attempt++){
      try{
        const response=await request('/api/acoustic',{method:'POST',headers:{'Content-Type':'application/json'},body})
        return new Set(response.saved)
      }catch(error){
        if(attempt>=2||error.status&&error.status<500&&error.status!==429)throw error
        await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)))
      }
    }
  }
  async function commit(items){
    const remote=items.filter(t=>cloud.tracks.has(t.id))
    const saved=await storeRemote(remote)
    for(const {id,sound} of items){
      const t=cloud.tracks.get(id),here=local().find(l=>l.id===id)
      if(t&&!saved.has(id))continue
      if(t)t.acoustic=sound
      if(here){
        try{
          if(!t&&!here.temporary&&!await getAudio(id))continue
          if(!t)await updateTrack({...here,acoustic:sound})
          here.acoustic=sound
          saved.add(id)
        }catch{if(!t)continue}
      }
      if(saved.has(id)&&library().has(id))library().get(id).acoustic=sound
    }
    if(saved.size){
      if(!selected||!library().get(selected)||library().get(selected)?.demo)selected=[...saved][0]
      // Avoid re-rendering unrelated views, audio controls or an open dialog.
      if(onPage())redraw()
    }
    return [...saved]
  }
  async function run(kind,sources){
    if(guest||job||checking)return
    if(!sources.length){message='No hay MP3 pendientes en esta selección.';progress=null;redraw();return}
    const control={paused:false,cancelled:false,wait:()=>new Promise(resolve=>{control.resume=resolve})}
    job=control;failed=false;sourceKind=kind
    progress={done:0,total:sources.length,saved:0,unmatched:0,failed:0,skipped:0,failedNames:[]}
    message='Analizando';redraw()
    let engine
    try{
      const {scan,createAnalyzer}=await import('./acoustic-scan.js?v=28')
      engine=createAnalyzer()
      const folder=kind==='folder'
      progress=await scan({sources,library:new Map(base().map(t=>[t.id,t])),control,folder,
        online:kind==='account'||kind==='all',onProgress:update,measure:engine.measure,commit})
      message=control.cancelled?'Análisis detenido':progress.failed?'Quedan temas por revisar. Volvé a iniciar para reintentarlos.':'Revisión terminada'
      if(kind==='account'&&sources.length===1&&progress.saved)selected=sources[0].id
    }catch(e){
      failed=true
      message=(e.message||'Se interrumpió el análisis.')+' Se conservan los resultados guardados. Volvé a iniciar para continuar.'
    }finally{
      control.resume?.();engine?.close();job=null
      refresh()
      if(onPage())redraw()
      else toast(message+' · '+progress.saved+' guardados')
    }
  }
  function pick(files){
    if(!files?.length)return
    run('folder',Array.from(files).filter(f=>/\.mp3$/i.test(f.name)))
  }
  async function checkBrowser(){
    if(job||checking)return
    checking=true;checkNote='Midiendo Luz de neón en este equipo…';redraw()
    let engine
    try{
      const {createAnalyzer}=await import('./acoustic-scan.js?v=28')
      engine=createAnalyzer()
      const track=library().get('o0')
      const response=await fetch('/audio/0.mp3',{signal:AbortSignal.timeout(30000)})
      if(!response.ok)throw Error('No se pudo cargar la muestra.')
      const sound=await engine.measure(await response.blob(),{duration:track?.duration||129})
      const bpm=sound[1]/4
      checkNote='Luz de neón · '+(bpm?bpm+' BPM medidos':'pulso sin definir')+' · Referencia de 106 BPM · Energía '+sound[2]+'/100.'
    }catch(e){
      checkNote='No se pudo analizar la muestra en este equipo. '+(e.message||'')
    }finally{
      engine?.close();checking=false
      if(onPage())redraw()
      else toast(checkNote)
    }
  }
  function actions(action,id){
    if(action==='ac-check')return checkBrowser()
    if(action==='ac-select'){selected=id;filter='';redraw();return}
    if(action==='ac-mode'){mode=id;redraw();return}
    if(action==='ac-stop'&&job){
      job.cancelled=true;job.paused=false;job.resume?.();message='Terminando el lote';redraw();return
    }
    if(action==='ac-pause'&&job&&!job.cancelled){
      job.paused=!job.paused
      message=job.paused?'En pausa al terminar este archivo':'Analizando'
      if(!job.paused)job.resume?.()
      redraw();return
    }
    if(guest||job||checking)return
    if(action==='ac-account'){
      if(!loaded())return toast('Esperá a que termine de cargar tu biblioteca.')
      // A single explicit start covers every pending MP3, including cached
      // copies. The scanner bounds its own work and checkpoints separately.
      const songs=pending(base()).sort((a,b)=>Number(!!b.local)-Number(!!a.local))
      return run('all',songs)
    }
    if(action==='ac-local')return run('device',pending(base()).filter(t=>t.local))
    if(action==='ac-files'||action==='ac-folder'){
      // Detached picker is separate from the import/upload forms.
      const f=document.createElement('input')
      f.type='file';f.accept='.mp3,audio/mpeg';f.multiple=true
      if(action==='ac-folder')f.setAttribute('webkitdirectory','')
      f.onchange=()=>pick(f.files)
      f.click();return
    }
    if(action==='ac-one'){
      const track=base().find(t=>t.id===id&&!measured(t))
      if(!track)return toast('Este tema ya no está pendiente.')
      if(track.local)return run('device',[track])
      ask('Analizar este tema','Este equipo va a leer audio de tu cuenta ('+size(track.size)+' en total).','Analizar',()=>run('account',[track]))
    }
  }
  function detail(seed,all,scopes){
    if(!seed)return ''
    if(!measured(seed))return `<section class="ac-focus"><div class="ac-seed">${art(seed)}${meta(seed)}</div>
      <p>Este MP3 todavía no tiene análisis.</p>${!guest&&!job&&!checking&&(seed.cloud||seed.local)?btn('ac-one','Analizar este tema','wave',seed.id):''}</section>`
    const a=seed.acoustic,bpm=tempo(seed),hint=genreHint(seed,all)
    const close=neighbors(seed,all,current().dislikes,mode)
    const ids=close.map(x=>x.track.id)
    scopes.sonic=ids
    const metrics=[['Pulso',bpm?Number(bpm.toFixed(1))+' BPM':'Sin pulso claro'],['Energía',a[2]+' / 100'],['Graves',a[3]+' %'],['Tonalidad',keyName(a[6])||'Sin definir']]
    return `<section class="ac-focus">
      <div class="ac-seed">${art(seed)}${meta(seed)}
        <span class="ac-spectrum" aria-label="Distribución de ocho bandas de frecuencia">${a.slice(8).map(v=>`<i style="height:${Math.max(5,Math.min(v*1.45,100))}%"></i>`).join('')}</span>
      </div>
      <div class="ac-numbers">${metrics.map(([k,v])=>`<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
      <p>${esc(character(a))}${hint?' · Posible género por similitud: '+esc(hint):''}${a[1]&&a[7]<60&&!seed.bpm?' · Pulso poco definido':''}. Valores estimados. Se conservan las etiquetas originales.</p>
      <div class="ac-actions">${!current().dislikes.includes(seed.id)&&seed.suggest!==false?btn('radio','Iniciar radio','radio',seed.id,'primary'):''}${ids.length?btn('play-set','Escuchar similares','play','sonic'):''}</div>
    </section>
    <div class="ac-heading"><h2>Sonido parecido</h2><div class="ac-actions">${[['sound','Conjunto'],['pulse','Ritmo'],['bass','Graves']].map(([k,label])=>`<button class="btn" ${cmd('ac-mode',k)} aria-pressed="${k===mode}">${label}</button>`).join('')}</div></div>
    ${ids.length?rows(ids,12):'<p>Para comparar, analizá más temas de tu biblioteca.</p>'}`
  }
  function selectOptions(items,id){
    const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    const needle=norm(filter.trim())
    const match=items.filter(t=>!needle||norm(t.title+' '+t.artist).includes(needle)).slice(0,80)
    const choice=items.find(t=>t.id===id)
    if(choice&&!needle&&!match.includes(choice))match.unshift(choice)
    return match.length?(needle?'<option value="">Elegí un resultado</option>':'')+match.map(t=>`<option value="${esc(t.id)}" ${!needle&&t.id===id?'selected':''}>${esc(t.title)} · ${esc(t.artist)}${measured(t)?'':' · Pendiente'}</option>`).join(''):'<option value="">Sin resultados</option>'
  }
  function view(scopes){
    const all=[...library().values()].filter(t=>!t.community)
    const mine=base(),n=mine.length,todo=pending(mine),done=n-todo.length
    const cached=todo.filter(t=>t.local).length
    const remote=todo.filter(t=>!t.local&&t.cloud)
    const bytes=remote.reduce((sum,t)=>sum+(t.size||0),0)
    const options=all.filter(t=>t.local||t.cloud||measured(t)).sort((a,b)=>
      Number(!!a.demo)-Number(!!b.demo)||Number(measured(b))-Number(measured(a)))
    const seed=options.find(t=>t.id===selected)||mine.find(measured)||options.find(t=>measured(t)&&!t.demo)||options.find(t=>t.demo)||options[0]
    const complete=n?done/n:0
    const waiting=!guest&&!loaded()
    const subtitle=waiting?'Actualizando tu biblioteca…':guest?'Iniciá sesión para analizar tus archivos y encontrar canciones parecidas.':
      !n?'Primero agregá tus MP3 a la biblioteca. Podés explorar cómo funciona con las pistas de muestra.':
      job?'Mantené abierta esta pestaña. El avance se guarda automáticamente.':
      !todo.length?'Tu biblioteca está al día. Ya podés explorar canciones con un sonido parecido.':
      (todo.length===1?'Queda 1 MP3 pendiente.':'Quedan '+digits(todo.length)+' MP3 pendientes.')+
      (remote.length?' Usá Wi-Fi. Se leen tramos de audio de tu cuenta'+(bytes?' ('+size(bytes)+' en archivos)':'')+'.':' Se usan las copias de este equipo.')
    return `<article class="ac-lab">
      <section class="ac-top">
        <div class="ac-kicker">${icon('wave',20)} ANÁLISIS LOCAL</div>
        <h1>Motor de sonido</h1>
        <p>${subtitle}</p>
        ${n&&!guest?`<div class="ac-total"><b>${digits(done)} de ${digits(n)} MP3 analizados</b><span>${Math.min(todo.length?99:100,Math.round(complete*100))} %</span></div><div class="ac-meter"><i style="width:${complete*100}%"></i></div>`:''}
        ${guest?signInLink(false,'/?motor=1'):!job&&!checking&&!waiting?`<div class="ac-actions">
        ${todo.length?btn('ac-account','Analizar todo','wave','','primary'):''}
        ${todo.length?btn('ac-folder','Elegir carpeta','library')+btn('ac-files','Elegir archivos','note'):btn('import','Agregar MP3','upload','','primary')}
        ${cached&&remote.length?btn('ac-local','Analizar guardados aquí ('+digits(cached)+')','device'):''}
        </div>`:''}
        ${progressUI()}
        ${!job&&!checking&&!waiting?`<div class="ac-actions">${btn('ac-check','Probar con una muestra','wave')}</div>`:''}
        ${checkNote&&!job?`<p role="status">${esc(checkNote)}</p>`:''}
      </section>
      ${guest?'':`<p class="ac-note">El motor usa primero las copias de este equipo. Si se corta, «Analizar todo» retoma los pendientes. Solo se sincronizan los rasgos de sonido de tus temas. En canciones públicas, estos datos también son públicos. No consume créditos de IA.</p>`}
      ${seed?`<div class="ac-heading"><h2>Explorar sonido</h2>${seed.demo?'<span class="ac-demo">Pista de muestra</span>':''}</div>
      <div class="ac-picker">
        <input id="ac-find" class="field" type="search" autocomplete="off" placeholder="Buscar por título o artista" aria-label="Buscar por título o artista" value="${esc(filter)}">
        <select id="ac-track" class="field" aria-label="Tema de referencia">${selectOptions(options,seed.id)}</select>
      </div>${detail(seed,all,scopes)}`:''}
    </article>`
  }
  function bind(){
    const input=document.getElementById('ac-find'),select=document.getElementById('ac-track')
    if(!input||!select)return
    input.oninput=()=>{
      filter=input.value
      select.innerHTML=selectOptions([...library().values()].filter(t=>!t.community&&(t.cloud||t.local||measured(t))),selected)
    }
    select.onchange=()=>{if(select.value)actions('ac-select',select.value)}
  }
  return {view,bind,actions,select:id=>{selected=id||'';filter='';mode='sound'},get busy(){return !!job}}
}
