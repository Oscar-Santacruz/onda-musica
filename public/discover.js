import {clean} from './search.js?v=9'
const words=x=>clean(x||'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const styles=[
  ['Afro House',/\bafro ?house\b/],
  ['Tech House',/\btech ?house\b/],
  ['Perreo Funk',/\b(perreo funk|turreo funk|rkt funk|funk perreo)\b/],
  ['Psytrance',/\b(psy ?trance|progressive psy|full on psy)\b/],
  ['Funk brasileño',/\b(funk|baile funk|eletro ?funk|mandelao|funkot|automotivo|funky brasileno|ritmada)\b/],
  ['Reguetón',/\b(reggaeton|regueton|perreo|dembow)\b/],
  ['Cumbia',/\b(cumbia|cumbion)\b/],['Salsa',/\bsalsa\b/],['Bachata',/\bbachata\b/],
  ['Merengue',/\bmerengue\b/],['Guarania',/\bguarania\b/],['Polca',/\b(polca|polka)\b/],
  ['Sertanejo',/\b(sertanejo|eletronejo|arrochadeira|arrocha)\b/],
  ['Synthpop',/\bsynth ?pop\b/],['Vals',/\b(vals|waltz)\b/],['House',/\bhouse\b/],
  ['Techno',/\btechno\b/],['Trance',/\btrance\b/],
  ['Electrónica',/\b(electronica|electroni[ck]|edm|electro|dance|dubstep|drum and bass)\b/],
  ['Hip hop',/\b(hip hop|rap|trap)\b/],['Rock',/\b(rock|metal|punk)\b/],['Jazz',/\bjazz\b/],
  ['Clásica',/\b(clasica|classical)\b/],['Reggae',/\breggae\b/],['Pop',/\bpop\b/]
]
export const genreOptions=styles.map(s=>s[0])
// Explicit ID3 tags and manual corrections take precedence over hints.
const artists=[
  ['Funk brasileño',/^(mc (gu|le|ka|lu|ja|ig|ry|gw|li|sa|jv|do|men|bo|gp)|dj (guuga|japa nk|biel do|oreia|gu\b)|cjnobeat|pedro sampaio|jirayauai|bielzin)/],
  ['Psytrance',/\b(astrix|ace ventura|chapeleiro|liquid soul|infected mushroom|groundbass|captain hook|gorovich|alienatic|dual vision|animato|starlab)\b/],
  ['Urbano latino',/\b(bad bunny|don omar|daddy yankee|j balvin|feid|mora|nicky jam|wisin|quevedo|blessd|de la ghetto|jowell|el alfa|ryan castro|zion|arcangel|karol g)\b/],
  ['Electrónica',/\b(david guetta|calvin harris|alok|hugel|dj snake|benny benassi|daft punk|deadmau5|justice|anyma|bob sinclar|steve angello|avicii|chris lake|armin van buuren|ac slater|fatboy slim|beltran|dubdogz|dj susan|bingo players|matroda|modjo)\b/],
  ['Pop',/\b(bee gees|billie eilish|lady gaga|cher|madonna|taylor swift|shakira|rihanna|britney spears|phil collins|bruno mars|jennifer lopez)\b/],
  ['Rock',/\b(linkin park|soda stereo|queen|metallica|nirvana|coldplay)\b/],
  ['Reggae',/\bbob marley\b/],['Merengue',/\belvis crespo\b/]
]
const code={0:'Blues',2:'Country',3:'Dance',4:'Disco',7:'Hip hop',8:'Jazz',9:'Metal',12:'',13:'Pop',15:'Rap',16:'Reggae',17:'Rock',18:'Techno',22:'Electronic',32:'Classical',34:'Acid',35:'House',38:'Gospel',52:'Electronic',67:'Psychedelic',89:'Bluegrass',147:'Synthpop'}
function explicit(g){
  const label=String(g||'').trim().replace(/^\(?(\d{1,3})\)?$/,(_,n)=>code[n]||'').replace(/^\(\d+\)/,'').trim()
  return /^(other|unknown|desconocido|otros?|n a|sin genero|none|misc|default|unclassifiable|varios)?$/.test(words(label))?'':label
}
export function classify(t){
  if(t.demo)return 'Instrumental'
  const tag=explicit(t.genre)
  if(tag)return styles.find(([,r])=>r.test(words(tag)))?.[0]||tag
  const title=words(t.title),album=words(t.album)
  const style=styles.find(([,r])=>r.test(title+' '+album))
  if(style)return style[0]
  const artist=words(t.artist)
  const known=artists.find(([,r])=>r.test(artist))
  if(known)return known[0]
  if(/\b(extended mix|original mix|club mix|extended|mashup|remix|edit)\b/.test(title))return 'Remixes y edits'
  return 'Sin clasificar'
}
export function catalog(tracks){
  const multiplicity=new Map(),counts=new Map()
  for(const t of tracks){
    const key=words(t.title)+'|'+words(t.artist)
    multiplicity.set(key,(multiplicity.get(key)||0)+1)
  }
  return tracks.map(t=>{
    const title=words(t.title),artist=words(t.artist),key=title+'|'+artist
    const unknown=!title||/^(sin titulo|desconocido|unknown|audio|track|pista|music|cancion|tema|untitled|whatsapp audio|grabacion|aud|mp3|vid|ptt)( \d+)*$/.test(title)||
      /^(aud|ptt|vid)?\d{5,}/.test(title)||/^(para pedidos|contacto|whatsapp|tel)\b/.test(artist)||
      (multiplicity.get(key)>=5&&!t.demo)
    const category=unknown?'Por identificar':classify(t)
    const duplicate=(counts.get(key)||0)>0
    counts.set(key,(counts.get(key)||0)+1)
    return {...t,category,suggest:!unknown&&!duplicate&&!t.demo}
  })
}
const themes=[
 ['Afro House al atardecer','Afro House'],['Baile do Brasil','Funk brasileño'],['Perreo sin pausa','Perreo Funk'],
 ['Psytrance de madrugada','Psytrance'],['Club Tech House','Tech House'],['Urbano en español','Urbano latino','Reguetón'],
 ['Pista electrónica','Electrónica','House','Techno','Trance'],['Otra versión','Remixes y edits'],
 ['Ritmos tropicales','Cumbia','Salsa','Merengue','Bachata'],['Guarania y polca','Guarania','Polca'],
 ['Guitarras','Rock'],['Pop en rotación','Pop','Synthpop']
]
export function suggest(tracks,favs=[],recents=[],dislikes=[]){
  const blocked=new Set(dislikes)
  const eligible=tracks.filter(t=>t.suggest&&!blocked.has(t.id))
  const out=[],seen=new Set(),genres=new Map(),performers=new Map()
  const index=new Map(eligible.map(t=>[t.id,t]))
  function push(id,name,reason,items,min=2){
    const ids=[...new Set(items.map(t=>t?.id).filter(Boolean))]
    const key=ids.slice().sort().join(',')
    if(ids.length<min||seen.has(key))return
    seen.add(key)
    out.push({id,name:name.slice(0,64),reason,ids})
  }
  for(const t of eligible){
    const g=t.category,a=words(t.artist)
    if(!genres.has(g))genres.set(g,[])
    genres.get(g).push(t)
    if(!a||/^(artista desconocido|unknown|varios|various artists|sin artista|desconocido)$/.test(a))continue
    if(!performers.has(a))performers.set(a,[])
    performers.get(a).push(t)
  }
  const likes=favs.map(id=>index.get(id)).filter(Boolean)
  const favGenres=new Set(likes.map(t=>t.category).filter(g=>g!=='Sin clasificar'))
  const skipped=new Set([...recents,...favs])
  push('rediscover','Para redescubrir','Géneros de tus favoritos que no escuchaste últimamente',eligible.filter(t=>favGenres.has(t.category)&&!skipped.has(t.id)).slice(0,30),3)
  for(const [name,...gs] of themes){
    push('genre-'+gs[0],name,gs.join(' · '),gs.flatMap(g=>genres.get(g)||[]))
  }
  for(const [g,items] of genres)if(g!=='Sin clasificar'&&!themes.some(([, ...cats])=>cats.includes(g)))push('cat-'+g,g+' en rotación',g,items,3)
  for(const [artist,items] of [...performers].sort((a,b)=>b[1].length-a[1].length).slice(0,4)){
    push('star-'+artist,'Solo '+items[0].artist,'Por artista',items,3)
  }
  push('edits','Remixes de la colección','Remixes, mashups y versiones extendidas',eligible.filter(t=>/\b(remix|mix|edit|extended|mashup)\b/.test(words(t.title))),4)
  push('variety','Una de cada estilo','Géneros alternados',Array.from({length:6},(_,i)=>[...genres.values()].map(g=>g[i])).flat().filter(Boolean).slice(0,30))
  return out
}
