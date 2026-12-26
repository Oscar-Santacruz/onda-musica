// Fetch only the public metadata. Audio and artwork stay on demand.
export function readPublicTracks(rows,items=new Map(),member=false){
  for(const {code,title,artist,album='',genre='',year,bpm,acoustic,duration,art,added=0,libraryId} of rows){
    if(typeof code!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(code))continue
    const owned=member&&/^m\d{1,10}-[a-f0-9]{1,64}$/.test(libraryId)
    const id=owned?libraryId:'a-'+code,path=owned?'/api/tracks/'+libraryId:'/api/listen/'+code
    items.set(id,{id,title,artist,album,genre,...(year?{year}:{}),...(bpm?{bpm}:{}),...(acoustic?{acoustic}:{}),duration,added,catalogCode:code,...(owned?{cloud:true}:{publicCopy:true}),url:path+'/audio',cover:art?path+'/cover':''})
  }
  return items
}
export function needsCatalog(prior,available){
  // Player.restore also saves the initial unplayed queue. That is not a
  // listening session and should not trigger a full download on every visit.
  if(!Array.isArray(prior?.queue)||!(prior.elapsed>0||prior.pos>0))return false
  const known=new Set(available.map(t=>t.id))
  return prior.queue.some(id=>typeof id==='string'&&id.startsWith('a-')&&!known.has(id))
}
export async function loadDirectory(request,others=false){
  const items=new Map()
  let offset=0
  do{
    const page=await request('/api/catalog?offset='+offset+(others?'&others=1':''))
    if(!Array.isArray(page?.tracks)||page.next!==null&&(!Number.isSafeInteger(page.next)||page.next<=offset))throw Error('Catálogo incompleto.')
    readPublicTracks(page.tracks,items)
    offset=page.next
  }while(offset!==null)
  return [...items.values()]
}
// One song can have only one explicit rating. Neutral restores eligibility.
export function rate(prefs,id,kind){
  const wasOn=prefs[kind].includes(id)
  for(const key of ['favs','dislikes'])prefs[key]=prefs[key].filter(x=>x!==id)
  if(!wasOn)prefs[kind].unshift(id)
  return !wasOn
}
export function nextAllowed(queue,pos,dislikes,wrap=false){
  const hidden=new Set(dislikes)
  for(let i=pos+1;i<queue.length;i++)if(!hidden.has(queue[i]))return i
  if(wrap)for(let i=0;i<=pos&&i<queue.length;i++)if(!hidden.has(queue[i]))return i
  return -1
}
