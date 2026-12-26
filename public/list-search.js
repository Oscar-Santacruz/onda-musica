import {clean,searchWords,songIndex} from './search.js?v=32'
import {automaticGroups,creditedArtists as credits} from './automatic.js?v=33'
import {mixShelf,safeText as escape} from './mix-shelf.js?v=33'
import {icon} from './icons.js?v=24'

// Keep filtering independent of playback. Only choosing a result starts a new queue.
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
export function playlistFilter(){
  let id=null,songs=[],term='',artist='',names=[],visible=[]
  const shelf=mixShelf()
  let groups=[],group=null
  const mixes=()=>shelf.view(groups,{layout:'inline',scope:id,active:group?.id})
  function update(){
    visible=filterTracks(group?.songs||songs,term,artist)
    return visible
  }
  function open(key,tracks,{automatic=false,dislikes=[]}={}){
    if(id!==key){term='';artist='';group=null}
    groups=automatic?automaticGroups(tracks,dislikes):[]
    group=groups.find(g=>g.id===group?.id)||null
    id=key
    songs=tracks
    names=artistNames(songs)
    if(artist&&!names.includes(artist))artist=''
    return update()
  }
  const active=()=>!!(term||artist||group)
  const summary=()=>!active()?'':!visible.length?'Sin coincidencias':visible.length+' de '+songs.length
  function markup(){
    return `${groups.length?`<div class="lf-mixes">${mixes()}</div>`:''}<div class="list-find" role="search" aria-label="Filtrar esta lista">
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
    function apply(play=false){
      term=input.value
      artist=select.value
      update()
      clear.hidden=!active()
      count.textContent=summary()
      changed(visible,play)
    }
    const box=groups.length&&root.querySelector('.lf-mixes')
    function pick(item){
      group=item
      input.value=select.value=''
      if(box){
        box.innerHTML=mixes()
        shelf.bind(box,pick)
      }
      apply(!!item)
      if(item)box?.querySelector('summary')?.focus({preventScroll:true})
      else input.focus({preventScroll:true})
    }
    if(box)shelf.bind(box,pick)
    clear.onclick=()=>pick(null)
    input.oninput=()=>apply()
    select.onchange=()=>apply()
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
