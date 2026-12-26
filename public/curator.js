// Intent inference is a multinomial naive Bayes classifier trained on Spanish
// prompts. Personalization is online logistic regression over sparse song features.
// Neither the model nor the feature extraction requires external services.
import {similarity} from './acoustic.js?v=26'
import {clean} from './search.js?v=9'
const tokens=s=>clean(s||'').replace(/[^\p{L}\d]+/gu,' ').trim().split(/\s+/).filter(x=>x.length>1&&!/^(un|la|los|las|con|para|de|del|el|sin|que|en|mi|me|algo|unos|una|por|quiero|poneme|pone|musica|temas|canciones|horas|minutos)$/.test(x))
const examples=[
 ['Fiesta',.79,'fiesta bailar baile bailando perreo noche asado juntada cumpleaños previas previa parrilla amigos boliche discoteca fiesta after bailar rumba cumbia cachaca regueton reggaeton funk ritmo sábado party viernes pista casa fiesta tropical latino carnaval fiesta levantar pista invitados'],
 ['Entrenar',.96,'entrenar correr trotar gym pesas fuerza potencia energia energia arriba intenso intensa intensidad entrenamiento entrenando corriendo fuerte gimnasio moverme motivacion velocidad rapido rapida cardio gimnasio levantar correr saltar aerobicos enérgica techno psytrance correr ejercicio potente'],
 ['Enfoque',.28,'trabajar estudiar foco enfoque concentracion concentrarme programar programando código oficina leyendo leer instrumental instrumentales tranquila ambiente focus jazz lofi estudio trabajo fondo productividad concentrado trabajar trabajar estudiar estudiar coding'],
 ['Relax',.18,'tranquilo tranquila tranquilos relajarme relajante suave suave lentos lento lenta dormir chill relax descansar bajar revoluciones tarde atardecer amanecer despejarme siesta descanso calma mate playa domingo tranqui relajado tranquila terere calmado suaves dormir'],
 ['Ruta',.60,'viaje viajar carretera auto ruta ruta camino manejando manejar conduciendo conducir volante ruta kilómetros rock carretera salir pasear ciudad nocturno ruta manejar'],
 ['Romántico',.38,'amor enamorados romantica romantico romanticas pareja cena romantica baladas lento juntos aniversario bachata san valentin corazones romanticas cita'],
 ['Recuerdos',.57,'clasicos clasicas retro recuerdos nostalgia noventa ochenta 90 80 2000 viejitos viejas viejos recuerdo antiguas antes discoteca disco oldies 90s 80s nostalgia colegio temazos infancia']
]
const vocabulary=new Set()
const classes=examples.map(([label,energy,corpus])=>{
  const words=tokens(corpus),counts=new Map()
  for(const w of words){vocabulary.add(w);counts.set(w,(counts.get(w)||0)+1)}
  return {label,energy,counts,n:words.length}
})
export function intent(text){
  const words=tokens(text).filter(w=>vocabulary.has(w))
  if(!words.length)return {label:'Selección personal',energy:.6}
  const scored=classes.map(c=>({label:c.label,energy:c.energy,
    score:words.reduce((s,w)=>s+Math.log(((c.counts.get(w)||0)+.32)/(c.n+vocabulary.size*.32)),0)}))
  const best=scored.sort((a,b)=>b.score-a.score)[0]
  return {label:best.label,energy:best.energy}
}
export function interpret(text,minutes=45){
  const query=clean(text).replace(/\b(?:reggaeton|regeton|regeaton|regueton|reggueton)\b/g,'regueton')
  const split=query.split(/\b(?:sin|evita|evitar|excepto|nada de|menos|no pongas)\b/)
  const positive=split.shift()
  const exclude=split.flatMap(x=>x.split(/,| y | ni /)).map(x=>x.replace(/\b\d+\s*(?:horas?|h|min\w*)\b/g,'').replace(/[.,!?]+$/g,'').trim()).filter(x=>x.length>1)
  const duration=/\b(\d+(?:[.,]\d+)?)\s*(h(?:oras?|rs?)?|min(?:utos?)?|m)\b/.exec(query)
  if(duration)minutes=Math.min(240,Math.max(1,Math.round(+duration[1].replace(',','.')*(duration[2][0]==='h'?60:1))))
  else if(/\bmedia hora\b/.test(query))minutes=30
  else if(/\buna hora\b/.test(query))minutes=60
  const terms=new Set(tokens(positive))
  const classics=terms.has('regueton')&&/\b(?:2000s?|200[1-9]|viejitos?|clasicos?|old school)\b/.test(positive)
  const originals=exclude.some(s=>/\b(?:remix(?:es)?|remezclas?)\b/.test(s))||/\bsolo originales\b/.test(positive)
  return {...intent(positive),minutes,exclude,positive,terms,classics,originals}
}
const normalized=t=>clean([t.title,t.artist,t.category,t.genre,t.album].filter(Boolean).join(' ')).replace(/\b(?:reggaeton|regeton|regeaton|regueton|reggueton)\b/g,'regueton')
// Recognize the underlying song separately from the date of a DJ edit.
// These title/artist matches cover untagged classics in the collection.
// Also allow future uploads with explicit period and genre metadata.
const classicPairs=[
  [/\bdon omar\b/,/^(?:bandoleros|conteo|salio el sol|regueton latino|dile|dale don dale|pobre diabla|angelito|ella y yo|virtual diva)\b/],
  [/\bdaddy yankee\b/,/^(?:lo que paso paso|no me dejes solo|gasolina|rompe|llamado de emergencia|ella me levanto|impacto|tu principe)\b/],
  [/\bwisin\b.*\byandel\b/,/^(?:rakata|noche de sexo|llame pa verte|sexy movimiento|pam pam|abusadora|ahora es|me estas tentando)\b/],
  [/\btego calderon\b/,/^(?:pa que retozen|guasa guasa|al natural)\b/],
  [/\bivy queen\b/,/^(?:quiero bailar|te he querido te he llorado|dile)\b/]
]
const canonical=s=>clean(s||'').replace(/[^\p{L}\d]+/gu,' ').trim().replace(/\breggaeton\b/g,'regueton')
export const isEdit=t=>/\b(?:remix|remezcla|edit|mashup|bootleg|rework|afro house|tech house|version dj)\b/.test(canonical(t.title))
export function classicMatch(t,spec){
  const title=canonical(t.title),artist=canonical(t.artist)
  const s=normalized(t)
  if(spec.exclude.some(e=>s.includes(e))||spec.originals&&isEdit(t))return false
  if(classicPairs.some(([a,b])=>a.test(artist)&&b.test(title)))return true
  return /\b200\d\b/.test([t.year,t.title,t.album].join(' '))&&/\b(?:regueton|perreo|urbano latino)\b/.test(s)
}
function energy(t){
  if(t.acoustic?.[0]===1&&!t.demo)return t.acoustic[2]/100
  const s=normalized(t)
  if(/psytrance|techno|hardstyle|metal|drum and bass|speed/.test(s))return .98
  if(/perreo|baile|funk|merengue|trance|tech house/.test(s))return .87
  if(/cumbia|electro|regueton|urbano|salsa|dance|rock|remix/.test(s))return .75
  if(/afro house|house|disco|polca|hip hop|synthpop/.test(s))return .67
  if(/chill|acustico|jazz|clasica|ambient|lofi|relax|piano/.test(s))return .17
  if(/guarania|bachata|romantic|balada|lento|vals|reggae/.test(s))return .37
  return t.demo?[.76,.32,.19,.81,.43,.27,.35,.68,.51][+t.id[1]]??.5:.51
}
function features(t){
  return ['song/'+t.id,'artist/'+clean(t.artist||''),'style/'+clean(t.category||''),'energy/'+Math.round(energy(t)*4)]
}
export function preference(t,model={}){
  const score=features(t).reduce((n,k)=>n+(Number(model[k])||0),0)
  return 1/(1+Math.exp(-score))
}
export function train(t,like,model={}){
  const error=Number(!!like)-preference(t,model)
  features(t).forEach((k,i)=>{model[k]=Math.max(-5,Math.min(5,(Number(model[k])||0)+[1.2,.68,.54,.26][i]*error))})
  return model
}
export function pool(library){
  const own=library.filter(t=>!t.demo&&t.suggest!==false&&t.title)
  return own.length?own:library.filter(t=>t.demo)
}
export function curate(library,{prompt='',seed=null,minutes=45,mode='mix',model={},prefs={},affinity=null,omit=[],target=null,limit=60,random=Math.random}={}){
  const spec=interpret(prompt,minutes),energyTarget=target??(seed?energy(seed):spec.energy)
  const avoid=new Set([...omit,...(prefs.dislikes||[])]),recents=new Set((prefs.recents||[]).slice(0,25)),likes=new Set(prefs.favs)
  const peak=spec.label==='Fiesta'||spec.label==='Entrenar'
  const seedTerms=new Set(seed?tokens(normalized(seed)):[])
  const variety=mode==='discover'?1.6:mode==='familiar'?.15:.68
  const candidates=[]
  for(const t of library){
    if(!t||avoid.has(t.id)||t.id===seed?.id)continue
    const words=normalized(t),artist=clean(t.artist||'')
    if(spec.exclude.some(e=>words.includes(e)))continue
    const terms=new Set(tokens(words))
    const overlap=[...spec.terms].filter(w=>terms.has(w)).length
    let score=overlap*3+(preference(t,model)-.5)*5
    if(artist.length>2&&spec.positive.includes(artist))score+=6
    if(spec.classics){
      if(!classicMatch(t,spec))continue
      if(!isEdit(t))score+=5
    }
    if(seed){
      const fit=similarity(seed.acoustic,t.acoustic)
      if(fit!==null)score+=(fit-.37)*6.2
      const same=t.category&&t.category===seed.category&&t.category!=='Sin clasificar'
      const related=[...seedTerms].filter(x=>terms.has(x)).length
      score+=(same?2.7:0)+(artist&&artist===clean(seed.artist||'')?2.2:0)+Math.min(1.5,related*.36)
    }
    if(spec.label==='Enfoque'&&/instrumental|piano|ambient|jazz|lofi/.test(words))score+=3
    if(spec.label==='Recuerdos'&&/retro|classic|clasico|\b(19[6789]\d|200\d)\b/.test(words))score+=3
    if(spec.label==='Romántico'&&/bachata|amor|love|balada|romant/.test(words))score+=3
    if(affinity)score+=affinity.get(t.id)||0
    if(likes.has(t.id))score+=mode==='familiar'?2.2:mode==='discover'?-.5:.85
    if(recents.has(t.id))score+=mode==='familiar'?1:mode==='discover'?-4:-1.25
    candidates.push({t,score:score+random()*variety,energy:energy(t),artist,overlap})
  }
  const tracks=[],recentArtists=seed?[clean(seed.artist||'')]:[]
  let seconds=0,last=seed?energy(seed):null
  const budget=seed?Infinity:spec.minutes*60
  while(candidates.length&&tracks.length<limit&&seconds<budget){
    let highest=-Infinity,index=0
    const p=seconds/budget
    const goal=peak&&target==null&&!seed?energyTarget-.18+.28*Math.sin(p*Math.PI):energyTarget
    for(const [i,c] of candidates.entries()){
      let rank=c.score-3.8*Math.abs(c.energy-goal)
      if(last!=null)rank-=1.4*Math.abs(last-c.energy)
      if(recentArtists.includes(c.artist))rank-=c.artist===recentArtists[0]?3.9:1
      if(rank>highest){highest=rank;index=i}
    }
    const [pick]=candidates.splice(index,1)
    const length=Number(pick.t.duration)||190
    if(tracks.length&&seconds+length>budget&&seconds+length-budget>budget-seconds)continue
    tracks.push(pick.t);seconds+=length;last=pick.energy
    recentArtists.unshift(pick.artist);recentArtists.length=Math.min(3,recentArtists.length)
  }
  return {tracks,seconds,spec,energy:energyTarget}
}
