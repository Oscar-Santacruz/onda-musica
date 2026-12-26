import {meter,deviceMode,enabled,setEnabled} from './meter.js?v=19'
import {requestPlayback,bindTimeline,listenKeys} from './audio-system.js?v=18'
import {danceClip} from './puppies.js?v=14'
import {playbackFocus,followAudio} from './playback-focus.js?v=14'
import {nearbyCovers} from './nearby-covers.js?v=30'
const $=s=>document.querySelector(s)
const audio=$('audio'),play=$('#play'),seek=$('[type=range]'),elapsed=$('#elapsed'),total=$('#total')
const hint=$('[role=status]'),share=$('#share'),copy=$('#copy'),fallback=$('#fallback')
const focus=playbackFocus(()=>{
  audio.pause()
  hint.textContent='Pausado. La música sigue en otra pestaña.'
})
followAudio(audio,focus)
bindTimeline(audio)
const moveTo=time=>{if(Number.isFinite(time)&&Number.isFinite(audio.duration))audio.currentTime=Math.min(audio.duration,Math.max(0,time))}
listenKeys({play:start,pause:()=>audio.pause(),stop:()=>{audio.pause();moveTo(0)},
  seekto:d=>moveTo(d.seekTime),seekbackward:d=>moveTo(audio.currentTime-(d.seekOffset||10)),seekforward:d=>moveTo(audio.currentTime+(d.seekOffset||10))})
const clock=n=>Math.floor(n/60)+':'+String(Math.floor(n)%60).padStart(2,'0')
const url=new URL('/',location.origin)
const rows=[...document.querySelectorAll('.song')],playlist=rows.length>0
const key=playlist?'lista':'escuchar'
url.searchParams.set(key,new URL(location.href).searchParams.get(key))
const cover=$('.cover'),title=$('#title'),artist=$('#artist')
if(playlist)nearbyCovers(document)
const initial=rows.map((_,i)=>i)
let order=initial.slice(),index=0,repeat=false,shuffle=false
const shareCounts=$('#share-counts')
if(shareCounts){
  shareCounts.checked=enabled()
  shareCounts.onchange=()=>{setEnabled(shareCounts.checked);shareCounts.checked=enabled()}
}
meter(audio,()=>({path:audio.getAttribute('src'),context:playlist?'shared':'direct',device:deviceMode(),via:'stream'}))
const link=url.href
const pup=$('#puppy'),motion=matchMedia('(prefers-reduced-motion: reduce)')
let showPup=true
pup.onclick=()=>{showPup=false;pup.hidden=true}
function puppy(){
  pup.hidden=!showPup||motion.matches||audio.paused||audio.ended||audio.readyState<2
  if(!pup.hidden){
    const src=danceClip(index)
    if(pup.firstElementChild.getAttribute('src')!==src)pup.firstElementChild.src=src
  }
}
motion.addEventListener?.('change',puppy)
function state(){
  puppy()
  const on=!audio.paused&&!audio.ended
  play.classList.toggle('playing',on)
  play.setAttribute('aria-label',on?'Pausar':'Reproducir')
  if(playlist)rows[index].classList.toggle('playing',on)
  if('mediaSession' in navigator)try{navigator.mediaSession.playbackState=on?'playing':'paused'}catch{}
}
function timeline(){
  const n=audio.duration
  if(!Number.isFinite(n)||!n)return
  seek.disabled=false
  seek.max=n
  if(!seek.matches(':active'))seek.value=audio.currentTime
  seek.setAttribute('aria-valuetext',clock(+seek.value)+' de '+clock(n))
  elapsed.textContent=clock(+seek.value)
  total.textContent=clock(n)
  seek.style.setProperty('--pos',100*(+seek.value)/n+'%')
}
const failed=()=>{state();hint.textContent=playlist?'No se pudo reproducir. Volvé a abrir el enlace para actualizar la playlist.':'No se pudo reproducir. Revisá la conexión o si el enlace sigue activo.'}
for(const event of ['playing','pause','ended','play'])audio.addEventListener(event,state)
for(const event of ['durationchange','loadedmetadata','timeupdate','seeked','ended'])audio.addEventListener(event,timeline)
audio.addEventListener('error',failed)
async function start(){
  hint.textContent=''
  if(audio.error)audio.load()
  requestPlayback()
  focus.arm('audio')
  try{await audio.play()}catch(e){if(e.name!=='AbortError'){focus.release('audio');failed()}}
}
function toggle(){
  if(!audio.paused&&!audio.ended){audio.pause();return}
  if(playlist&&audio.ended&&index===order.at(-1)){select(order[0]);return}
  start()
}
play.onclick=toggle
seek.oninput=()=>{elapsed.textContent=clock(+seek.value);seek.style.setProperty('--pos',100*seek.value/seek.max+'%')}
seek.onchange=()=>{if(audio.readyState)audio.currentTime=+seek.value}
document.addEventListener('keydown',e=>{
  if(e.code==='Space'&&e.target===document.body&&!e.repeat){e.preventDefault();toggle()}
})
async function copyLink(){
  try{await navigator.clipboard.writeText(link);hint.textContent='Enlace copiado.'}
  catch{fallback.value=link;fallback.hidden=false;fallback.focus();fallback.select();hint.textContent='Copiá el enlace seleccionado.'}
}
copy.onclick=copyLink
if(navigator.share){
  share.hidden=false
  share.onclick=async()=>{
    try{await navigator.share({title:document.title,url:link})}
    catch(e){if(e.name!=='AbortError')copyLink()}
  }
}
function mediaInfo(){
  if('mediaSession' in navigator)try{
    navigator.mediaSession.metadata=new MediaMetadata({title:title.textContent,artist:artist.textContent,
      album:playlist?$('h1').textContent:'Música',artwork:!cover.hidden?[{src:cover.src}]:[]})
  }catch{}
}
function select(i){
  const row=rows[i]
  if(!row)return
  audio.dispatchEvent(new Event('musica-change'))
  const last=rows[index]
  last.removeAttribute('aria-current')
  last.classList.remove('playing')
  index=i
  row.setAttribute('aria-current','true')
  title.textContent=row.querySelector('b').textContent
  artist.textContent=row.querySelector('.labels span').textContent
  const img=row.querySelector('img')
  if(img){cover.src=img.dataset.cover||img.src;cover.hidden=false}
  else{cover.removeAttribute('src');cover.hidden=true}
  mediaInfo()
  seek.disabled=true
  seek.max=row.dataset.duration
  seek.value=0
  seek.removeAttribute('aria-valuetext')
  seek.style.setProperty('--pos','0%')
  elapsed.textContent='0:00'
  total.textContent=clock(+row.dataset.duration)
  if(audio.getAttribute('src')!==row.dataset.source)audio.src=row.dataset.source
  else if(audio.readyState){audio.currentTime=0;timeline()}
  start()
}
function step(delta,automatic=false){
  const pos=order.indexOf(index)+delta
  if(automatic&&!repeat&&pos===order.length)return
  select(order[(pos+order.length)%order.length])
}
if(playlist){
  rows.forEach((row,i)=>row.onclick=()=>i===index&&!audio.ended?toggle():select(i))
  $('#prev').onclick=()=>step(-1)
  $('#next').onclick=()=>step(1)
  audio.addEventListener('ended',()=>{
    if(!focus.owns('audio'))return
    focus.release('audio')
    step(1,true)
  })
  $('#repeat').onclick=e=>{
    repeat=!repeat
    e.currentTarget.setAttribute('aria-pressed',String(repeat))
  }
  $('#shuffle').onclick=e=>{
    shuffle=!shuffle
    e.currentTarget.setAttribute('aria-pressed',String(shuffle))
    order=initial.slice()
    if(!shuffle)return
    order.splice(index,1)
    for(let i=order.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1))
      const tmp=order[i];order[i]=order[j];order[j]=tmp
    }
    order.unshift(index)
  }
  if(rows.length===1)for(const id of ['#prev','#next','#shuffle'])$(id).disabled=true
  listenKeys({nexttrack:()=>step(1),previoustrack:()=>step(-1)})
}
cover.onerror=()=>{cover.hidden=true}
mediaInfo()
audio.controls=false
$('.transport').hidden=false
