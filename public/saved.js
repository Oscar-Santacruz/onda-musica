import {icon} from './icons.js?v=18'
import {profile} from './account.js?v=11'
import {getAudio} from './library.js?v=25'
let preparing
export function prepareOffline(){
  if(!/^[a-f0-9]{32}$/.test(profile)||!navigator.serviceWorker?.register)return Promise.resolve(false)
  if(!preparing)preparing=(async()=>{
    const registration=await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'})
    const w=registration.installing||registration.waiting
    if(!registration.active&&w)await new Promise((resolve,reject)=>{
      const timeout=setTimeout(reject,20000)
      function check(){
        if(w.state==='activated'||w.state==='redundant'){
          w.removeEventListener('statechange',check);clearTimeout(timeout)
          if(w.state==='activated')resolve();else reject()
        }
      }
      w.addEventListener('statechange',check);check()
    })
    if(!registration.active||localStorage.getItem('music-current-session')!==profile)return false
    localStorage.setItem('musica-offline-ready',profile)
    return true
  })().catch(()=>{preparing=null;return false})
  return preparing
}
export function downloadPlan(ids,lookup){
  const selected=[...new Set(ids)].map(lookup)
  const mine=selected.filter(t=>t&&!t.publicCopy&&!t.demo&&!t.community&&(t.cloud||t.local))
  const files=mine.filter(t=>t.cloud&&!t.local)
  return {files,bytes:files.reduce((n,t)=>n+t.size,0),skipped:selected.length-mine.length,
    saved:mine.filter(t=>t.local&&!t.temporary).map(t=>t.id)}
}
export function safeFilename(t){
  const name=[t.artist,t.title].filter(Boolean).join(' - ').replace(/[\x00-\x1F\\/:*?"<>|]/g,' ').replace(/\s+/g,' ').trim().slice(0,135)
  return (name||'Musica')+'.mp3'
}
export function savedMusic({dialog,openModal,top,esc,count,size,local,lists,get,guest,signIn,saveAll,play,selected}){
  let choice=selected||'saved',limit=35,packing=false,stop=false
  openModal('downloads',top('En este dispositivo')+'<div class="saved-panel"></div>')
  const panel=dialog.querySelector('.saved-panel'),$=s=>panel.querySelector(s)
  const notify=text=>{if($('[role=status]'))$('[role=status]').textContent=text}
  const files=()=>local().filter(t=>!t.temporary)
  const choices=()=>[{id:'saved',name:'Todo lo guardado',ids:files().map(t=>t.id)},...lists()]
  const active=()=>choices().find(l=>l.id===choice)||choices()[0]
  const plan=()=>downloadPlan(active().ids,get)
  let offline=guest?'': 'Comprobando el acceso sin conexión…'
  function render(message=''){
    if(!panel.isConnected)return
    const data=plan()
    const saved=data.saved.slice(0,limit).map((id,i)=>{
      const t=get(id)
      return `<div class="saved-song"><button data-start="${i}" aria-label="Reproducir ${esc(t.title)}">${icon('play',18)}</button>
        <span><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></span>
        <button data-export="${i}" aria-label="Guardar archivo MP3 de ${esc(t.title)}" title="Guardar archivo MP3">${icon('download',19)}</button></div>`
    }).join('')
    panel.innerHTML=`<p>${count(files().length)} guardadas · ${size(files().reduce((s,t)=>s+t.size,0))}</p>
      <select class="field" aria-label="Elegir colección para guardar">${choices().map(l=>`<option value="${esc(l.id)}" ${choice===l.id?'selected':''}>${esc(l.name)}</option>`).join('')}</select>
      <div class="saved-actions">
        ${data.saved.length?'<button type="button" class="btn primary" data-start="0">'+icon('play',17)+'Reproducir</button>':''}
        ${!guest&&data.files.length?'<button type="button" class="btn" data-pack>'+icon('download',17)+'Guardar '+data.files.length+' · '+size(data.bytes)+'</button>':''}
      </div>
      ${data.skipped?'<p>Solo se guardan tus propios MP3. Se omiten '+data.skipped+' temas de otras fuentes.</p>':''}
      <p data-support>${esc(offline)}</p>
      <p role="status">${esc(message)}</p>
      ${guest?'<p>Iniciá sesión para guardar MP3 de tu cuenta y abrir Música sin conexión.</p>'+signIn(false,'/?descargas=1'):''}
      ${saved||'<p>Elegí una playlist o abrí el menú de una canción propia y tocá «Guardar en el dispositivo».</p>'}
      ${data.saved.length>limit?'<button class="btn" data-more>Mostrar más</button>':''}
      ${saved?'<p>Con la flecha de cada canción podés guardar el MP3 en Archivos o copiarlo después a una memoria USB.</p>':''}`
  }
  render()
  if(!guest)prepareOffline().then(ok=>{
    offline=ok?'Preparado para abrir sin conexión. Si borrás los datos del sitio se eliminan las copias.':'Este navegador no confirmó el arranque sin conexión. Para llevarte un MP3, guardalo en Archivos.'
    if($('[data-support]'))$('[data-support]').textContent=offline
  })
  panel.onchange=e=>{if(e.target.matches('select')){choice=e.target.value;limit=35;render()}}
  panel.onclick=async e=>{
    const b=e.target.closest('button')
    if(!b)return
    if(b.hasAttribute('data-stop')){stop=true;b.disabled=true;return}
    if(packing)return
    const data=plan()
    if(b.hasAttribute('data-more')){limit+=35;render()}
    if(b.hasAttribute('data-start')){
      const id=data.saved[+b.dataset.start]
      if(id)play(data.saved,id)
    }
    if(b.hasAttribute('data-export')){
      const t=get(data.saved[+b.dataset.export])
      if(!t?.local||t.temporary)return
      try{
        const blob=await getAudio(t.id)
        if(!blob||!panel.isConnected)throw Error()
        const link=document.createElement('a')
        link.download=safeFilename(t);link.href=URL.createObjectURL(blob)
        panel.append(link);link.click();link.remove()
        setTimeout(()=>URL.revokeObjectURL(link.href),60000)
      }catch{notify('No se pudo leer la copia local.')}
    }
    if(b.hasAttribute('data-pack')&&!guest&&data.files.length){
      packing=true;stop=false
      panel.innerHTML='<progress max="'+data.files.length+'" value="0"></progress><p role="status"></p><button class="btn" data-stop>Detener después de este tema</button>'
      const progress=$('progress')
      try{
        const n=await saveAll(data.files,done=>{
          progress.value=done
          notify('Guardando '+done+' de '+data.files.length+' · Mantené esta ventana abierta.')
          return !stop&&panel.isConnected
        })
        render((stop?'Carga detenida. ':'')+'Copias guardadas en este equipo · '+n)
      }catch(e){render(e.message)}
      finally{packing=false}
    }
  }
}
