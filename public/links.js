import {validLink} from './youtube.js?v=6'
const keys={track:'cancion',playlist:'playlist',shared:'aporte',yt:'youtube',suggestion:'seleccion',automatic:'automatica'}
export function readRoute(input){
  const url=new URL(input)
  const routes=Object.entries(keys).filter(([,param])=>url.searchParams.has(param))
  if(!routes.length)return null
  const [page,param]=routes[0],key=url.searchParams.get(param)
  if(page==='playlist'&&key==='youtube')return null
  if(routes.length>1||url.searchParams.getAll(param).length!==1)return {page:'invalid'}
  const ok=page==='track'?/^(?:o[0-8]|m\d{1,10}-[a-f0-9]{1,64})$/.test(key):
    page==='playlist'?/^(?:p\d{10,18}|night|focus|sunday)$/.test(key):
    page==='shared'?/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key):
    page==='automatic'?/^(?:estilo|artista)\.[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(key):
    page==='yt'?validLink(key):key.length>0&&key.length<=320
  return ok?{page,key}:{page:'invalid'}
}
export function musicLink(origin,page,key){
  const url=new URL('/',origin)
  url.searchParams.set(keys[page],key)
  if(readRoute(url)?.page!==page)throw Error('Enlace inválido')
  return url.href
}
