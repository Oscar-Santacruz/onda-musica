export const clean=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()

// Common “artist – title” separators should not force an online lookup.
const songText=s=>clean(s).replace(/[\s\-–—.,:!?¡¿"'“”()\[\]\/|_;&+]+/g,' ').trim()
export function matchesLink(name,q){
  const words=songText(q)
  const text=songText(name+' YouTube Music')
  return !!words&&words.split(' ').every(word=>text.includes(word))
}
// The same normalization is used for titles, artists and playlist names.
export const searchWords=q=>(songText(q)||clean(q)).split(/\s+/).filter(Boolean)
const cache=new WeakMap()
export function songIndex(t){
  if(!t)return ''
  const raw=[t.title,t.artist,t.album,t.category,t.genre,t.year].join(' ')
  const entry=cache.get(t)
  if(entry?.raw===raw)return entry.text
  const text=songText(raw)
  cache.set(t,{raw,text})
  return text
}
export function matchesText(text,words){
  const normalized=songText(text)
  return words.every(word=>normalized.includes(word))
}
export function matchesPlaylist(list,words){
  const title=songText(list.name)
  const rest=words.filter(w=>!title.includes(w))
  return !rest.length||!!list.songs?.some(t=>{
    const text=songIndex(t)
    return rest.every(w=>text.includes(w))
  })
}
export function filterSongs(ids,q,get,field=''){
  const words=searchWords(q)
  return ids.filter(id=>{
    const t=get(id)
    if(!t)return false
    const value=field?songText(field==='category'?[t.genre,t.category].join(' '):t[field]||''):songIndex(t)
    return words.every(w=>value.includes(w))
  })
}
export function searchLists(lists,pages,q){
  const words=searchWords(q)
  if(!words.length)return []
  const seen=new Set()
  return [...lists.map(l=>({id:l.id,name:l.name,count:l.ids.length})),
    ...pages.map(l=>({code:l.code,name:l.name,count:l.count}))]
    .filter(l=>{
      const key=l.code||l.id
      if(seen.has(key)||!matchesText(l.name,words))return false
      seen.add(key)
      return true
    })
}

// Build a destination only. Typing never sends a request to YouTube Music.
export function searchMusic(ids,q,get,{pending=false,offline=false,unavailable=false,savedVideo=false,savedList=false}={}){
  const term=q.trim()
  const matches=term?filterSongs(ids,term,get):[]
  if(!term||matches.length||savedVideo||savedList)return {matches}
  if(!songText(term))return {matches,message:'Escribí un título o artista.'}
  if(pending)return {matches,message:'Buscando en tu biblioteca…'}
  if(offline)return {matches,message:'Sin coincidencias en el dispositivo. Conectate para buscar en YouTube Music.'}
  if(/^(?:https?:\/\/|(?:music\.|www\.|m\.)?youtube\.com\/|youtu\.be\/)/i.test(term)){
    return {matches,message:'Pegá un enlace de video o playlist de YouTube, o escribí un título o artista.'}
  }
  const destination=new URL('https://music.youtube.com/search')
  destination.searchParams.set('q',term)
  const message=unavailable
    ?'No se pudo actualizar tu cuenta. No hay coincidencias en la biblioteca disponible.'
    :'Sin coincidencias en tu biblioteca.'
  return {matches,message,url:destination.href,automatic:!unavailable}
}
