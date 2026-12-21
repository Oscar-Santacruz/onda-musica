const hosts=new Set(['music.youtube.com','youtube.com','www.youtube.com','m.youtube.com','youtu.be'])
const idFormat=/^(?:[a-zA-Z0-9_-]{8,128}|LM|LL|WL)$/
export const validListID=id=>typeof id==='string'&&idFormat.test(id)
export const accountList=id=>['LM','LL','WL'].includes(id)
export const playlistName=id=>id==='LM'?'Música que me gusta':id==='LL'?'Videos que me gustan':id==='WL'?'Ver más tarde':'Playlist · '+id.slice(-6)

// A playlist ID can also be 11 characters. A video key is distinct from all
// existing playlist IDs and is never used verbatim as a URL.
export const isVideo=id=>typeof id==='string'&&/^v:[A-Za-z0-9_-]{11}$/.test(id)
export const validLink=id=>isVideo(id)||validListID(id)
export const linkName=id=>isVideo(id)?'Video · '+id.slice(2):playlistName(id)

// Keep only validated identifiers. A shared video can carry a playlist too.
export function mediaIDs(value){
  const raw=String(value||'').trim()
  if(!raw||raw.length>4096||/[\s\\]/.test(raw))return {}
  let url
  try{url=new URL(/^https?:\/\//i.test(raw)?raw:'https://'+raw)}catch{return {}}
  if(!hosts.has(url.hostname)||!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port)return {}
  const lists=url.searchParams.getAll('list'),videos=url.searchParams.getAll('v')
  if(lists.length>1||videos.length>1)return {}
  const path=url.pathname.replace(/\/$/,'')
  const single=url.hostname==='youtu.be'?path.match(/^\/([A-Za-z0-9_-]{11})$/):
    path.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})$/)
  const listPage=path==='/playlist'||path==='/embed/videoseries'
  if(!single&&(url.hostname==='youtu.be'||!listPage&&path!=='/watch'))return {}
  if(single&&videos.length)return {}
  const id=single?.[1]||(path==='/watch'?videos[0]:null)
  const keys={}
  if(!listPage&&id&&isVideo('v:'+id))keys.video='v:'+id
  if(validListID(lists[0])&&(listPage||single||path==='/watch'))keys.playlist=lists[0]
  return keys
}
export const playlistID=value=>mediaIDs(value).playlist||''
export function mediaKey(value,choice='video'){
  const {video,playlist}=mediaIDs(value)
  return (choice==='playlist'?playlist:video)||playlist||video||''
}

export function urlsFor(id,origin){
  if(!validLink(id))throw Error('Enlace de YouTube inválido.')
  if(isVideo(id)){
    const video=id.slice(2)
    const embed=new URL('https://www.youtube.com/embed/'+video)
    embed.search=new URLSearchParams({playsinline:'1',hl:'es',origin})
    return {
      canonical:'https://music.youtube.com/watch?v='+video,
      youtube:'https://www.youtube.com/watch?v='+video,
      embed:embed.href
    }
  }
  const canonical=new URL('https://music.youtube.com/playlist')
  canonical.searchParams.set('list',id)
  const embed=new URL('https://www.youtube.com/embed')
  embed.search=new URLSearchParams({listType:'playlist',list:id,playsinline:'1',hl:'es',origin})
  return {canonical:canonical.href,embed:embed.href}
}

// Only the canonical public video URL goes to YouTube. Never render the HTML
// in its oEmbed response. The user can always replace the suggested name.
export async function videoTitle(id,signal){
  if(!isVideo(id))return ''
  const endpoint=new URL('https://www.youtube.com/oembed')
  endpoint.searchParams.set('url','https://www.youtube.com/watch?v='+id.slice(2))
  endpoint.searchParams.set('format','json')
  try{
    const response=await fetch(endpoint,{credentials:'omit',referrerPolicy:'no-referrer',signal})
    if(!response.ok)return ''
    const {title}=await response.json()
    if(typeof title!=='string')return ''
    return title.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,80).replace(/[\ud800-\udbff]$/,'')
  }catch{return ''}
}

export class LinkedLists {
  constructor(cloud,store){
    this.cloud=cloud
    this.store=store
    this.local=[]
    try{
      const saved=JSON.parse(this.store.getItem('onda-youtube-local')||'[]')
      this.local=saved.filter(x=>validLink(x?.id)&&typeof x.name==='string')
    }catch{}
  }
  get items(){
    const shared=this.cloud.youtube
    const known=new Set(shared.map(x=>x.id))
    return [...this.local.filter(x=>!known.has(x.id)).map(x=>({...x,local:true})),...shared]
  }
  get(id){return this.items.find(item=>item.id===id)}
  write(items){
    try{this.store.setItem('onda-youtube-local',JSON.stringify(items))}
    catch{throw Error('El navegador no pudo guardar los cambios.')}
    this.local=items
  }
  async change(type,id,name,localOnly=false){
    if(!validLink(id))throw Error('Revisá el enlace de YouTube.')
    if(type!=='remove'){
      name=name?.trim()||linkName(id)
      if(name.length>80||/[\u0000-\u001f\u007f]/.test(name))throw Error('Revisá el nombre del enlace.')
    }
    const rest=this.local.filter(x=>x.id!==id)
    if(localOnly){
      if(type==='add'&&this.get(id))return {duplicate:true}
      this.write(type==='remove'?rest:[{id,name},...rest])
      return {}
    }
    const result=await this.cloud.linkPlaylist(type,id,name)
    if(this.local.some(x=>x.id===id))this.write(rest)
    return result
  }
}
