import {clean} from './search.js?v=32'
import {classify} from './discover.js?v=14'

// The key is independent of track IDs, account, playback order and list size.
const key=name=>clean(name||'').replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-+|-+$/g,'')
const unknown=/^(?:|varios(?:-artistas)?|various(?:-artists)?|artistas?-varios|artista-desconocido|sin-artista|desconocido|unknown(?:-artist)?|n-a|va|an[oó]nimo|multiple-artists|sin-clasificar|por-identificar|sin-genero|other|otro|otros|misc|none|null|undefined)$/
const invalidTitle=/^(?:|sin-titulo|track|pista|audio|cancion|tema|untitled|unknown|whatsapp-audio|grabacion|aud|ptt)(?:-\d+)*$|^\d{6,}$/
const joiners=/\s*(?:[;,]|\s[&×]\s|\s+x\s+|\s+(?:feat(?:uring)?|ft|vs)\.?\s+|\/)\s*/i
const labels=new Intl.Collator('es',{sensitivity:'base',numeric:true})
export function creditedArtists(t){
  const extra=String(t.title||'').match(/(?:^|[\s(\[])(?:feat(?:uring)?|ft)\.?\s+([^\])]+)/i)?.[1]
  const seen=new Map()
  for(const part of [t.artist,extra]){
    if(!part)continue
    // Slash-delimited ID3 credits are common. Protect established names.
    const source=String(part).replace(/\bAC\/DC\b/gi,'AC\uE010DC').replace(/\s*\((?:feat(?:uring)?|ft)\.?\s+([^)]*)\)/ig,';$1')
    for(const value of source.split(joiners)){
      const name=value.replace(/\uE010/g,'/').replace(/\s+/g,' ').trim()
      const id=key(name)
      if(!unknown.test(id)&&!seen.has(id))seen.set(id,name)
    }
  }
  return [...seen.values()]
}
// Give explicit genre tags precedence. When a file has no tags, use the
// catalogue classifier and conservative artist hints. Tempo alone is not a genre.
const hints=new Map()
for(const [genre,names] of [
  ['Rock','Ozzy Osbourne|Audioslave|Guns N Roses|Black Sabbath|Iron Maiden|Pantera|Limp Bizkit|Creedence Clearwater Revival|Intoxicados|Callejeros|Don Osvaldo|Patricio Rey y sus Redonditos de Ricota|Revolber|Vecindad Autopsia|Los Fabulosos Cadillacs|Divididos|Rata Blanca|Maná|Gustavo Cerati|Red Hot Chili Peppers|AC/DC|Foo Fighters|The Beatles|U2|Aerosmith|Pink Floyd|Green Day|Deficiente'],
  ['Hip hop','Cartel de Santa|50 Cent|Mobb Deep|The Game|2Pac|Tupac|Jay Z|Lauryn Hill|Ms. Lauryn Hill|Fugees|DJ Shadow|Snoop Dogg|Eminem|Dr. Dre|6ix9ine|Kendrick Lamar|Vico C|Mos Def'],
  ['Pagode','Grupo Menos É Mais|Menos É Mais|Suel|Sorriso Maroto|Thiaguinho|Péricles|Grupo Revelação|Ferrugem'],
  ['Pop','Michael Jackson|Modern Talking|Dua Lipa|Katy Perry|Adele|The Weeknd|Justin Bieber|Ed Sheeran'],
  ['Reguetón','Tego Calderón|Héctor El Father|Ivy Queen|Plan B|Zion y Lennox|Wisin y Yandel'],
  ['Cumbia','La T y La M|Los Ángeles Azules|Los Palmeras|Damas Gratis|Los Socios del Ritmo|Ráfaga'],
  ['Bachata','Aventura|Romeo Santos|Prince Royce'],['Salsa','Marc Anthony|Héctor Lavoe|Celia Cruz|Grupo Niche']
])for(const name of names.split('|'))hints.set(key(name),genre)
export function autoStyle(t,credits=creditedArtists(t)){
  if(t.category==='Por identificar')return ''
  const tag=!t.genre&&t.category&&!unknown.test(key(t.category))?t.category:classify(t)
  if(!unknown.test(key(tag)))return tag
  return hints.get(key(credits[0]))||''
}

// A style queue alternates artists when possible without losing any tracks.
function alternate(songs){
  const groups=new Map()
  for(const t of songs){
    const artist=t.primary
    if(!groups.has(artist))groups.set(artist,[])
    groups.get(artist).push(t.song)
  }
  let buckets=[...groups.values()].sort((a,b)=>b.length-a.length)
  const result=[]
  for(let i=0;buckets.length;i++){
    for(const items of buckets)result.push(items[i])
    buckets=buckets.filter(items=>items.length>i+1)
  }
  return result
}
export function automaticGroups(tracks,dislikes=[]){
  const blocked=new Set(dislikes),groups=new Map(),seen=new Set(),ids=new Set()
  function add(type,name,record){
    const slug=key(name)
    if(unknown.test(slug))return
    const id=type+'.'+slug
    if(!groups.has(id))groups.set(id,{id,type,name,entries:[]})
    groups.get(id).entries.push(record)
  }
  for(const t of tracks){
    if(!t||t.id==null||blocked.has(t.id)||t.community||t.demo||t.category==='Por identificar')continue
    const title=key(t.title)
    if(invalidTitle.test(title))continue
    const artists=creditedArtists(t),primary=key(artists[0])
    const fingerprint=primary?title+'|'+key(t.artist):'id:'+t.id
    if(ids.has(t.id)||seen.has(fingerprint))continue
    ids.add(t.id)
    seen.add(fingerprint)
    const record={song:t,primary}
    const style=autoStyle(t,artists)
    if(style)add('estilo',style,record)
    for(const name of artists)add('artista',name,record)
  }
  const out=[]
  for(const {id,type,name,entries} of groups.values()){
    if(entries.length<2)continue
    const songs=type==='estilo'?alternate(entries):entries.map(t=>t.song)
    out.push({id,type,name,songs,ids:songs.map(t=>t.id),seconds:songs.reduce((s,t)=>s+(Number(t.duration)||0),0)})
  }
  return out.sort((a,b)=>b.ids.length-a.ids.length||labels.compare(a.name,b.name))
}
export function mixCache(){
  let prior,excluded='',value=[]
  return (tracks,dislikes=[])=>{
    const signature=JSON.stringify(dislikes)
    if(prior!==tracks||signature!==excluded){
      prior=tracks;excluded=signature
      value=automaticGroups(tracks.values(),dislikes)
    }
    return value
  }
}
