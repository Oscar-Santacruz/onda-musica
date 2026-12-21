// Solo comparamos versiones normalizadas: se conservan los acentos y la grafía original.
const key=value=>(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const ad=/\b(?:publicidad\s+musical|para pedidos|pedidos al|whatsapp|spotifydown|descarga gratis|www |https? )\b/
const generic=/^((?:track|pista|faixa|audio|archivo|desconocid[oa]|unknown(?: artist| title| album)?|sin titulo|sin album|sin artista|artista desconocido|id|untitled|placeholder)(?: ?\d+)?|(?:cancion|musica|titulo|artista|album) ?\d+)(?: \1)*$/
function usable(value){
  const k=key(value)
  return k&&!ad.test(k)&&!generic.test(k)?value.trim():''
}
const comparable=value=>key(value.replace(/[(\[][^()[\]]*\b(?:remix|mix)\s*[)\]]$/i,''))
  .replace(/\s+(?:feat|ft|featuring)\b.*$/,'')
  .replace(/\s+(?:remix|mix|radio edit|en vivo|live|remaster(?:ed)?(?: \d+)?)$/,'').replaceAll(' ','')

export class MetadataError extends Error{}
export function preflight(info,name=''){
  const stem=name.replace(/\.mp3$/i,'').replaceAll('_',' ').trim()
    .replace(/^(?:\d{1,4}\s*[-.‒–—]\s+|\d{3}\s+)/,'')
  const parts=stem.split(/\s+[-‒–—]\s+/)
  const fileArtist=parts.length>1?usable(parts.shift()):''
  const fileTitle=usable(parts.join(' - '))
  const title=usable(info.title),artist=usable(info.artist)
  const numeric=/^\d+$/.test(fileTitle)
  const numberedList=!artist&&!fileArtist&&/\(\s*\d+\s*\)$/.test(fileTitle)
  const mismatch=title&&fileTitle&&!numeric&&comparable(title)!==comparable(fileTitle)
  if(mismatch&&artist&&fileArtist&&comparable(artist)===comparable(fileArtist))
    throw new MetadataError('El título no coincide con el archivo. Revisá la etiqueta y el nombre del MP3.')
  if(!title&&(!fileTitle||numeric||numberedList))throw new MetadataError(name?
    'Falta un título claro. Renombrá el archivo como «Artista - Título.mp3» y volvé a elegirlo.':
    'Falta un título claro. Corregilo en «Editar información» y volvé a sincronizar.')
  if(!title&&artist&&fileArtist&&comparable(artist)!==comparable(fileArtist))
    throw new MetadataError('El artista no coincide con el archivo. Revisá la etiqueta y el nombre del MP3.')

  const out={...info,title:title||fileTitle,artist:artist||(!mismatch&&fileArtist)||'Artista desconocido',
    album:usable(info.album)||'Sin álbum'}
  if([info.title,info.artist,info.album].some(value=>ad.test(key(value)))){
    delete out.image
    if('cover' in out)out.cover=''
  }
  return out
}
