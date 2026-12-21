import {request} from './cloud.js?v=13'
import {inviteQR} from './party.js?v=11'

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export function listeningLink(origin,code,playlist=false){
  const sample=playlist?/^(night|focus|sunday)$/:/^o[0-8]$/
  if(typeof code!=='string'||!sample.test(code)&&!uuid.test(code))throw Error('El enlace no es válido.')
  const url=new URL('/',origin)
  url.searchParams.set(playlist?'lista':'escuchar',code)
  return url.href
}
const write=(path,method,data)=>request(path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
const sample=id=>/^o[0-8]$/.test(id)
const songs=n=>n+' '+(n===1?'canción':'canciones')

export function shareLinks({get,art,meta,esc,icon,guest,signInLink,dialog,openModal,top,cloud,copyPrivate,upload,setLinked,toast,
  findList,lists=()=>[],syncList,setListLinked}){
  const line=(t,list=false)=>`<div class="listen-item">${art(list?get(t.ids[0])||t:t)}${meta(list?{title:t.name,artist:'Playlist · '+songs(t.ids.length)}:t)}</div>`
  const button=(key,name,glyph,cls='')=>`<button type="button" data-link="${key}" class="btn ${cls}">${glyph?icon(glyph,17):''}${name}</button>`
  const allTracks=()=>[...cloud.tracks.values()].filter(t=>t.hasLink).map(t=>get(t.id)).filter(Boolean)
  const allLists=()=>lists().filter(t=>t.hasLink)
  function manage(){
    const rows=(items,list)=>items.map(t=>`<button type="button" data-action="copy-${list?'playlist':'track'}" data-id="${esc(t.id)}">${line(t,list)}${icon('right',19)}</button>`).join('')
    const html=rows(allLists(),true)+rows(allTracks(),false)
    openModal('links',top('Enlaces activos')+`<p>Quien tenga el enlace puede escuchar la playlist o canción sin iniciar sesión. Elegí un enlace para copiarlo o desactivarlo.</p>
      <div class="listen-list">${html||'<p>No hay enlaces activos.</p>'}</div>`)
  }
  async function open(id,list=false){
    let t=list?findList(id):get(id)
    if(!t)return
    if(!list&&t.community){
      const original=t.mine&&[...cloud.tracks.values()].find(o=>o.shareId===t.shareId)
      if(!original)return copyPrivate(id)
      t=get(original.id);id=original.id
    }
    if(!t)return
    if(list)t={...t,ids:[...t.ids]}
    const path='/api/'+(list?'playlists':'tracks')+'/'+id+'/link'
    const update=on=>list?setListLinked(id,on):setLinked(id,on)
    const needsUpload=()=>list?t.ids.filter(key=>!sample(key)&&!cloud.tracks.has(key)):[]
    const personal=()=>button('personal',guest||!list&&!t.cloud?'Copiar enlace para este navegador':'Copiar enlace privado para mi cuenta','','secondary')
    openModal('listen-link',top(list?'Compartir playlist':'Compartir canción')+line(t,list)+'<section class="listen-panel"><p role="status">Comprobando enlace…</p></section>')
    const el=dialog.querySelector('.listen-panel')
    const $=s=>el.querySelector(s)
    let grant=null,url='',working=false
    function notice(msg){
      const node=$('[role=status]')
      if(node)node.textContent=msg
    }
    function inactive(msg=''){
      if(!el.isConnected)return
      const pending=needsUpload(),local=list?pending.length>0:!t.cloud
      let body
      if(list&&!t.ids.length)body='<p>Agregá al menos una canción para crear el enlace.</p>'
      else if(guest)body='<p>'+(list?'La playlist está solo en este navegador. Iniciá sesión y creala en tu cuenta para compartirla.':'El archivo está solo en este navegador. Iniciá sesión e importalo en tu cuenta para compartirlo.')+'</p>'+signInLink()
      else if(pending.some(key=>!get(key)?.local))body='<p>Faltan archivos en este dispositivo. Abrí la playlist donde guardaste los MP3 o quitá las canciones que faltan.</p>'
      else {
        const rights=list?'Tengo permiso para compartir las canciones de esta playlist.':'Tengo permiso para compartir esta canción.'
        body=`<p>${list?'Quien reciba el enlace podrá escuchar y guardar los MP3 de esta playlist. El mismo enlace incluirá las canciones que agregues y sincronices después.':'Quien reciba el enlace podrá reproducir y guardar este MP3. No aparecerá en Comunidad ni dará acceso al resto de tu biblioteca.'}</p>
          ${local?'<p>'+(list?'MP3 que se subirán a tu cuenta antes de compartir · '+pending.length:'Se subirá únicamente esta canción a tu cuenta.')+'</p>':''}
          <label class="checkline listen-consent"><input type="checkbox">${rights}</label>
          ${button('create',local?'Subir y crear enlace':'Crear y copiar enlace','link','primary')}`
      }
      el.innerHTML=`<h3>Escuchar sin cuenta</h3>${body}<p role="status"></p>${personal()}`
      const checkbox=$('input[type=checkbox]')
      if(checkbox){
        const b=$('[data-link=create]')
        b.disabled=true
        checkbox.onchange=()=>{b.disabled=!checkbox.checked}
      }
      notice(msg)
    }
    function active(){
      url=listeningLink(location.origin,grant.code,list)
      if(!el.isConnected)return
      const pending=needsUpload()
      const via=list?'la playlist':'el tema'
      const live=list&&!t.demo?'<p>Los cambios sincronizados se verán al volver a abrir el enlace.</p>':''
      el.innerHTML=`<div class="listen-state">${icon('check',17)} Enlace para compartir</div>
        <p>Cualquier persona con este enlace puede escuchar ${via} sin iniciar sesión.</p>
        <input class="field" aria-label="Enlace para compartir" type="text" readonly value="${esc(url)}">
        <div class="listen-buttons">${button('copy','Copiar enlace','link','primary')}${navigator.share?button('native','Compartir','share'):''}</div>
        <p role="status"></p>
        <details><summary>Mostrar código QR</summary><div class="listen-code">${inviteQR(url).replace('para unirte a la Jam','para escuchar '+via)}</div></details>
        ${live}${pending.length?'<p>Hay '+songs(pending.length)+' sin sincronizar. Solo se comparten las de tu cuenta.</p>'+button('sync','Subir y compartir pendientes','upload'):''}
        ${t.demo?'':personal()+button('revoke','Desactivar enlace','close','danger')}
        <div data-confirm></div>`
      $('input').onclick=e=>e.target.select()
    }
    async function copy(){
      if(!url||!el.isConnected)return
      try{await navigator.clipboard.writeText(url);notice('Enlace copiado. Ya podés enviarlo.')}
      catch{
        const input=$('input[readonly]')
        if(input){input.focus();input.select();notice('Tocá «Copiar enlace» o copiá el texto seleccionado.')}
      }
    }
    async function check(){
      if(t.demo){grant={code:t.id};active();await copy();return}
      if(guest||!list&&!t.cloud){inactive();return}
      try{
        grant=await request(path)
        if(!el.isConnected)return
        if(!list&&grant.revision!==t.revision)throw Error('La canción cambió. Actualizá la biblioteca y volvé a abrirla.')
        update(!!grant.code)
        if(grant.code){active();await copy()}else inactive()
      }catch(e){
        if(!el.isConnected)return
        el.innerHTML='<p role="status"></p>'+button('retry','Reintentar','refresh')+personal()
        notice(e.message)
      }
    }
    el.onclick=async e=>{
      const b=e.target.closest('button[data-link]')
      if(!b||working||b.disabled)return
      const k=b.dataset.link
      if(k==='personal'){copyPrivate(id,list);return}
      if(k==='copy'){await copy();return}
      if(k==='native'){
        try{await navigator.share({title:list?t.name+' · Música':t.title+' · '+t.artist,url})}catch(err){if(err.name!=='AbortError')await copy()}
        return
      }
      if(k==='revoke'){
        b.hidden=true
        $('[data-confirm]').innerHTML='<p>El enlace y su QR dejarán de funcionar. Las copias ya guardadas se conservan.'+(list?' Los enlaces individuales siguen activos.':'')+'</p><div class="listen-buttons">'+button('cancel','Cancelar')+button('confirm','Desactivar','','danger')+'</div>'
        $('[data-confirm]').scrollIntoView?.({block:'nearest'});return
      }
      if(k==='cancel'){active();return}
      if(k==='retry'){await check();return}
      working=true
      b.disabled=true
      try{
        if(k==='sync'&&list&&grant?.code){
          await syncList(t,notice,()=>el.isConnected)
          if(el.isConnected){active();notice('Playlist sincronizada. El enlace sigue siendo el mismo.')}
        }else if(k==='create'&&$('input[type=checkbox]')?.checked){
          if(list){
            await syncList(t,notice,()=>el.isConnected)
            if(!el.isConnected)return
          }else if(!t.cloud){
            notice('Subiendo esta canción…')
            await upload(id)
            if(!el.isConnected)return
            t=get(id)
            if(!t?.cloud)throw Error('Primero subí el MP3 a tu cuenta.')
          }
          notice('Creando enlace…')
          grant=await write(path,'POST',list?{name:t.name,ids:t.ids,confirm:'playlist-anyone-live-v1'}:{revision:t.revision,confirm:'link-anyone-authorized-v1'})
          update(true)
          if(!el.isConnected){toast('Enlace activo. Abrilo desde Ajustes.');return}
          active();await copy()
        }else if(k==='confirm'&&grant?.code){
          await write(path,'DELETE',list?{code:grant.code}:{revision:grant.revision,code:grant.code})
          grant=null;url=''
          update(false)
          inactive('Enlace desactivado. La '+(list?'playlist':'canción')+' sigue en tu biblioteca.')
        }
      }catch(err){notice(err.message)}
      finally{working=false;b.disabled=false}
    }
    await check()
  }
  return {open,openPlaylist:id=>open(id,true),manage,count:()=>allTracks().length+allLists().length}
}
