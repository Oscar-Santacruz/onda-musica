import {clean,searchWords,songIndex} from './search.js?v=32'
import {icon} from './icons.js?v=24'

// Keep filtering independent of playback. Only choosing a result starts a new queue.
function credits(song){
  return String(song.artist||'').split(/\s+(?:feat(?:uring)?\.?|ft\.?|x|vs\.?|\/)\s+|\s*;\s*/i).map(v=>v.trim()).filter(Boolean)
}
export function filterTracks(songs,term,artist=''){
  const words=searchWords(term),chosen=clean(artist)
  if(!words.length&&!chosen)return songs
  return songs.filter(song=>{
    if(chosen&&!credits(song).some(name=>clean(name)===chosen))return false
    const text=songIndex(song)
    return words.every(word=>text.includes(word))
  })
}
export function artistNames(songs){
  const names=new Map()
  for(const t of songs)for(const name of credits(t)){
    const key=clean(name)
    if(key&&!names.has(key))names.set(key,name)
  }
  return [...names.values()].sort((a,b)=>a.localeCompare(b,'es',{sensitivity:'base',numeric:true}))
}
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export function playlistFilter(){
  let id=null,songs=[],term='',artist='',names=[],visible=[]
  function update(){
    visible=filterTracks(songs,term,artist)
    return visible
  }
  function open(key,tracks){
    if(id!==key){term='';artist=''}
    id=key
    songs=tracks
    names=artistNames(songs)
    if(artist&&!names.includes(artist))artist=''
    return update()
  }
  const active=()=>!!(term||artist)
  const summary=()=>!active()?'':!visible.length?'Sin coincidencias':visible.length+' de '+songs.length
  function markup(){
    return `<div class="list-find" role="search" aria-label="Filtrar esta lista">
      <div class="lf-input">${icon('search',20)}
        <input id="lf-query" type="search" aria-label="Buscar en esta lista" placeholder="Buscar en esta lista" autocomplete="off" enterkeyhint="search" value="${escape(term)}">
        <button type="button" id="lf-clear" aria-label="Quitar filtros" ${active()?'':'hidden'}>${icon('close',21)}</button>
      </div>
      <label class="lf-artist">${icon('user',19)}
        <select id="lf-artist" aria-label="Filtrar por artista">
          <option value="">Todos los artistas</option>${names.map(n=>`<option value="${escape(n)}" ${artist===n?'selected':''}>${escape(n)}</option>`).join('')}
        </select>
      </label>
      <span class="lf-count" role="status" aria-live="polite">${summary()}</span>
    </div>`
  }
  function bind(root,changed){
    const input=root.querySelector('#lf-query'),select=root.querySelector('#lf-artist')
    if(!input||!select)return
    const clear=root.querySelector('#lf-clear'),count=root.querySelector('.lf-count')
    function apply(){
      term=input.value
      artist=select.value
      update()
      clear.hidden=!active()
      count.textContent=summary()
      changed(visible)
    }
    clear.onclick=()=>{
      input.value=select.value=''
      apply()
      input.focus({preventScroll:true})
    }
    input.oninput=apply
    select.onchange=apply
    input.onkeydown=e=>{
      if(e.key==='Escape'&&active()){
        e.stopPropagation()
        e.preventDefault()
        clear.onclick()
      }
      if(e.key==='Enter'){e.preventDefault();input.blur()}
    }
  }
  return {open,markup,bind,get active(){return active()}}
}
