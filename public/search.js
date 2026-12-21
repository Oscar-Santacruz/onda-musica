export const clean=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()

// Common “artist – title” separators should not force an online lookup.
const songText=s=>clean(s).replace(/[\s\-–—.,:!?¡¿"'“”()\[\]\/|]+/g,' ').trim()
export function matchesLink(name,q){
  const words=songText(q)
  const text=songText(name+' YouTube Music')
  return !!words&&words.split(' ').every(word=>text.includes(word))
}
export function filterSongs(ids,q,get){
  const words=(songText(q)||clean(q)).split(/\s+/)
  return ids.filter(id=>{
    const t=get(id),value=songText([t.title,t.artist,t.album,t.category,t.genre].join(' '))
    return words.every(w=>value.includes(w))
  })
}

// Build a destination only. Typing never sends a request to YouTube Music.
export function searchMusic(ids,q,get,{pending=false,offline=false,unavailable=false,savedVideo=false}={}){
  const term=q.trim()
  const matches=term?filterSongs(ids,term,get):[]
  if(!term||matches.length||savedVideo)return {matches}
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
