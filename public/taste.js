// A transparent content-based ranker shared by Música, the radio and the DJ.
// No network access. Ranking weights are initial heuristics, not probabilities.
import {similarity,tempo as trackTempo} from './acoustic.js?v=26'
const key=s=>(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const add=(map,k,n)=>{if(k&&n>0)map.set(k,(map.get(k)||0)+n)}
const top=map=>[...map].sort((a,b)=>b[1]-a[1]).slice(0,5).map(x=>x[0])
const usable=s=>s&&!/^(?:varios|various artists|artista desconocido|unknown(?: artist)?|sin artista|sin album|unknown album|desconocido|sin clasificar|por identificar|otros?|n a)$/.test(key(s))
const jitter=(id,day)=>{
  let h=day|0
  for(const c of id)h=Math.imul(h^c.charCodeAt(0),16777619)
  return ((h^(h>>>16))>>>0)/4294967296
}
function features(t){
  const artists=[...new Set((t.artist||'').split(/\s*(?:\/|;|\bfeat\.?\s|\bft\.?\s|\bfeaturing\s)\s*/i).map(s=>s.trim()).filter(usable))].slice(0,6)
  const primary=key(artists[0])
  const category=usable(t.category)?t.category:''
  return {t,artists,primary,category,album:primary&&usable(t.album)?primary+'|'+key(t.album):'',
    signature:primary+'|'+key(t.title),ref:t.catalogCode||t.id}
}
export function tasteProfile(tracks,prefs={},profile={},groups=[],{now=Date.now(),limit=24}={}){
  const songs=tracks.filter(t=>!t.demo&&!t.community&&t.category!=='Por identificar').map(features)
  const blocked=new Set(prefs.dislikes||[]),avoid=new Set(songs.filter(f=>blocked.has(f.t.id)).map(f=>f.signature))
  const favs=new Set(prefs.favs||[]),selected=new Set(profile.genres||[])
  const history=new Map((profile.learning===false?[]:profile.history||[]).map(r=>[r.code,r]))
  const album=new Map(),artist=new Map(),genre=new Map(),years=new Map(),tempo=new Map()
  const artists=new Map(),categories=new Map(),listWeight=new Map(),related=new Map(),anchors=new Map()
  const day=Math.floor(now/86400000),sounds=[]
  let plays=0,complete=0,chosen=0,brief=0
  for(const l of prefs.lists||[]){
    const w=Math.min(1.1,3/Math.sqrt(Math.max(1,l.ids.length)))
    for(const id of l.ids)add(listWeight,id,w)
  }
  // Whole playlists can be saved with one tap. Keep their total below a
  // handful of explicit likes, even in a library with hundreds of entries.
  const scale=Math.min(1,18/Math.max(1,[...listWeight.values()].reduce((a,b)=>a+b,0)))
  for(const f of songs){
    const {t,category}=f
    add(categories,category,1)
    if(avoid.has(f.signature))continue
    const h=history.get(f.ref)
    if(h){plays+=h.plays;complete+=h.complete;chosen+=h.chosen;brief+=h.brief}
    // Cap single-day loops. Independent returns and recent full plays matter.
    const long=h?Math.min(4,Math.log1p(h.total)+.7*Math.log1p(h.days)):0
    const recent=h?Math.min(2,Math.log1p(h.recent)*.95):0
    const explicit=favs.has(t.id)?5:0
    const weight=long+recent+explicit+Math.min(1.5,(listWeight.get(t.id)||0)*scale)
    if(!weight)continue
    if(long+explicit>0)anchors.set(f.ref,Math.min(3,long+explicit))
    f.artists.forEach((s,i)=>{
      const k=key(s)
      add(artist,k,weight*(i ? .55:1))
      if(!artists.has(k))artists.set(k,s)
    })
    add(genre,category,weight)
    add(album,f.album,weight)
    if(t.year)add(years,t.year,weight)
    if(trackTempo(t))add(tempo,Math.round(trackTempo(t)),weight)
    if(t.acoustic&&long+explicit>0)sounds.push({t,weight:long+explicit})
  }
  // Bound work even for long histories. Never include dislikes or hidden listening.
  sounds.sort((a,b)=>b.weight-a.weight)
  sounds.length=Math.min(10,sounds.length)
  // Only public track keys and the listener's own positive signals cross here.
  for(const l of groups){
    const mass=l.ids.reduce((n,id)=>n+(anchors.get(id)||0),0)
    if(!mass)continue
    for(const id of l.ids)add(related,id,(mass-(anchors.get(id)||0))/Math.sqrt(Math.max(4,l.ids.length)))
  }
  const affinity=new Map(),candidates=[],seen=new Set(avoid)
  const maxGenre=Math.max(12,...genre.values()),maxArtist=Math.max(5,...artist.values())
  const neighborhood=(weights,k,w)=>{
    if(!k)return 0
    let n=0
    for(let i=-w;i<=w;i++)n+=(weights.get(k+i)||0)*(1-Math.abs(i)/(w+1))
    return Math.min(.65,Math.log1p(n)*.3)
  }
  for(const f of songs){
    const {t,category,primary,ref,signature}=f
    if(t.suggest===false||seen.has(signature))continue
    seen.add(signature)
    const h=history.get(ref)
    let score=0,best=0,why='Para explorar'
    const plus=(v,msg)=>{score+=v;if(v>best){best=v;why=msg}}
    if(selected.has(category))plus(5.3,'Elegiste '+category)
    if(genre.has(category))plus(3*Math.sqrt(genre.get(category)/maxGenre),'Por tu afinidad con '+category)
    let match='',strength=0
    for(const [i,s] of f.artists.entries()){
      const n=(artist.get(key(s))||0)*(i ? .65:1)
      if(n>strength){strength=n;match=s}
    }
    if(match)plus(3.6*Math.sqrt(strength/maxArtist),'Por '+match)
    if(album.has(f.album))plus(2.7*Math.min(1,album.get(f.album)/5),'Del álbum '+t.album)
    if(related.has(ref))plus(Math.min(3.3,2*Math.log1p(related.get(ref))),'Comparte playlist con temas que te gustan')
    if(t.year)plus(neighborhood(years,t.year,4),'De una época que escuchás · '+t.year)
    if(trackTempo(t))plus(neighborhood(tempo,Math.round(trackTempo(t)),6),'Ritmo cercano · '+trackTempo(t)+' BPM')
    if(t.acoustic&&sounds.length){
      let nearest=null,fit=.53
      for(const sample of sounds){
        if(sample.t.id===t.id)continue
        const s=similarity(t.acoustic,sample.t.acoustic)
        if(s>fit){fit=s;nearest=sample.t}
      }
      if(nearest)plus((fit-.53)*7.5,'Suena parecido a '+nearest.title)
    }
    // A short listen is ambiguous. Repeated clean early exits affect this song only.
    const penalty=(h?.brief||0)>=2?Math.min(3,h.brief*.65):0
    affinity.set(t.id,Math.min(1.8,score*.28)-penalty)
    if(favs.has(t.id))continue
    const recent=h?.last&&now-h.last<86400000
    const rank=score-penalty-(recent?5:h?.plays?1.6:0)-(listWeight.has(t.id) ? .5:0)+jitter(t.id,day)*.5
    candidates.push({id:t.id,rank,primary,why,novel:!strength&&!!best&&!h?.plays})
  }
  candidates.sort((a,b)=>b.rank-a.rank)
  const picks=[],counts=new Map()
  while(candidates.length&&picks.length<limit){
    const explore=picks.length%5===4,previous=picks.at(-1)?.primary
    let best=-Infinity,index=0
    for(const [i,c] of candidates.entries()){
      const rank=c.rank-(c.primary?(counts.get(c.primary)||0)*1.7+(previous===c.primary?8:0):0)+(explore&&c.novel?2:0)
      if(rank>best){best=rank;index=i}
    }
    const [next]=candidates.splice(index,1)
    add(counts,next.primary,1)
    picks.push(next)
  }
  return {picks,affinity,genres:top(genre),artists:top(artist).map(k=>artists.get(k)),
    options:[...new Set([...selected,...[...categories].sort((a,b)=>b[1]-a[1]).map(x=>x[0])])],
    plays,complete,chosen,brief,known:!!(genre.size||artist.size||selected.size)}
}
