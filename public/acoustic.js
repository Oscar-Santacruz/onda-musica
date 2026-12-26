// Shared by radio, personal recommendations and the Music MCP. V1 payload:
// [version, quarter BPM, energy, bass, brightness, attack, key, pulse agreement, 8 bands].
const notes=['Do','Do♯','Re','Mi♭','Mi','Fa','Fa♯','Sol','Sol♯','La','Si♭','Si']
export const keyName=k=>k>0&&k<=24?notes[(k-1)%12]+(k>12?' menor':' mayor'):''
export const tempo=t=>t?.bpm||((t?.acoustic?.[1]||0)/4)||0
export const measured=t=>t?.acoustic?.[0]===1&&t.acoustic.length===16
export function character(a){
  if(a[2]>=76)return 'Enérgica'
  if(a[2]<=32)return 'Tranquila'
  if(a[3]>=60)return 'Graves marcados'
  if(a[4]>=57)return 'Brillante'
  if(a[5]>=59)return 'Percusiva'
  return 'Equilibrada'
}
export function similarity(a,b,mode='sound'){
  if(!a||!b||a[0]!==1||b[0]!==1)return null
  let dist=0
  for(let i=8;i<16;i++)dist+=(a[i]-b[i])**2
  const tone=Math.exp(-Math.sqrt(dist)/42)
  const intensity=Math.exp(-Math.abs(a[2]-b[2])/29)
  const bass=Math.exp(-Math.abs(a[3]-b[3])/21)
  const attacks=Math.exp(-Math.abs(a[5]-b[5])/26)
  const speed=a[1]&&b[1]?Math.abs(Math.log2(a[1]/b[1])):null
  const pulse=speed==null?0:Math.max(Math.exp(-speed*6),.78*Math.exp(-Math.abs(speed-1)*9))
  const reliable=speed==null?0:Math.min(a[7],b[7])/100
  const rhythm=attacks*(1-reliable*.82)+pulse*.82*reliable
  if(mode==='bass')return .6*bass+.28*tone+.12*rhythm
  if(mode==='pulse')return .73*rhythm+.17*intensity+.10*tone
  return .38*tone+.26*rhythm+.22*intensity+.14*bass
}
export function neighbors(seed,tracks,blocked=[],mode='sound',limit=12){
  if(!measured(seed))return []
  const skip=new Set([...blocked,seed.id])
  const list=[]
  for(const t of tracks){
    if(skip.has(t.id)||!measured(t)||!!t.demo!==!!seed.demo||t.community||t.suggest===false&&!t.demo)continue
    if(seed.catalogCode&&seed.catalogCode===t.catalogCode)continue
    const fit=similarity(seed.acoustic,t.acoustic,mode)
    list.push({track:t,fit});skip.add(t.id)
  }
  return list.sort((a,b)=>b.fit-a.fit).slice(0,limit)
}
// A local, conservative nearest-neighbor hint, never written into the user's tags.
export function genreHint(seed,tracks){
  if(!measured(seed)||!['Sin clasificar','Por identificar'].includes(seed.category))return ''
  const known=tracks.filter(t=>t.category&&!['Sin clasificar','Por identificar','Remixes y edits'].includes(t.category))
  const close=neighbors(seed,known,[],'sound',5).filter(t=>t.fit>=.62)
  const votes=new Map()
  for(const {track} of close)votes.set(track.category,(votes.get(track.category)||0)+1)
  return [...votes].find(([,n])=>n>=3&&n>close.length/2)?.[0]||''
}
