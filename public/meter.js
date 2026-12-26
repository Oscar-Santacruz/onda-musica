// Count progress from the media clock, bounded by time actually playing.
// No polling, tracking pixel, audio bytes or private track names enter a report.
const flag='musica:stats-off'
let disabled=false
export function enabled(){
  try{return !disabled&&localStorage.getItem(flag)!=='1'&&navigator.globalPrivacyControl!==true&&navigator.doNotTrack!=='1'}
  catch{return false}
}
export function setEnabled(on){
  disabled=!on
  try{if(on)localStorage.removeItem(flag);else localStorage.setItem(flag,'1')}catch{}
  window.dispatchEvent(new Event('musica-privacy'))
}
export function deviceMode(){
  if(document.querySelector('dialog[open] .wrist'))return 'watch'
  if(document.querySelector('dialog[open] .drive'))return 'auto'
  return matchMedia('(max-width:700px)').matches?'phone':matchMedia('(pointer:coarse)').matches?'tablet':'computer'
}
function send(data){
  const p=document.body.dataset.profile||(document.body.dataset.audience==='guest'?'guest':'')
  const headers={'Content-Type':'application/json','X-Onda':'1',...(p?{'X-Music-Profile':p}:{'X-Music-Audience':'member'})}
  return fetch('/api/plays',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
    referrerPolicy:'no-referrer',keepalive:true,headers,body:JSON.stringify(data)}).catch(()=>{})
}
export function meter(audio,describe,{report=send,clock=()=>performance.now(),allowed=enabled,windowRef=window,doc=document}={}){
  let session=null,t=0,pos=0,moving=false,seconds=0,logged=-1,checkpoint=false,playAt=null,stopped=false
  function sample(){
    const now=clock(),p=audio.currentTime||0
    if(session&&moving&&!audio.seeking){
      const amount=p-pos,delta=Math.max(0,(now-t)/1000)
      if(amount>0&&amount<=delta*(audio.playbackRate||1)+.65)seconds+=Math.min(amount,delta+.06)
    }
    pos=p;t=now
  }
  function flush(closed=false,error=false){
    if(!session||!allowed())return
    const whole=Math.min(86400,Math.floor(seconds+.02))
    if(whole<2&&!error||!closed&&whole===logged)return
    logged=whole
    try{return report({...session,seconds:whole,error,closed})}catch{}
  }
  function stop(error=false){
    if(!session)return
    sample()
    flush(true,error)
    session=null;moving=false;playAt=null
  }
  function begin(){
    if(!allowed()||stopped)return
    const d=describe()
    if(!d?.path||!/^\/api\/(listen|listas|tracks|community)\/[^?]+\/audio$/.test(d.path))return
    if(session?.path!==d.path){
      stop()
      seconds=0;logged=-1;checkpoint=false
      session={...d,play:crypto.randomUUID(),pauses:0,stalls:0,seeks:0,delay:0}
    }
  }
  const bump=k=>{if(session)session[k]=Math.min(250,session[k]+1)}
  const on=(name,f)=>audio.addEventListener(name,f,true)
  on('play',()=>{if(!session){playAt=clock();begin()}})
  on('playing',()=>{
    if(audio.paused||audio.ended)return
    begin()
    if(!session)return
    if(playAt!==null){session.delay=Math.max(1,Math.min(60000,Math.round(clock()-playAt)));playAt=null}
    sample();moving=true
  })
  on('timeupdate',()=>{
    if(!moving||!session)return
    sample()
    if(!checkpoint&&seconds>=30){checkpoint=true;flush()}
  })
  on('seeking',()=>{if(session){moving=false;bump('seeks')}})
  on('seeked',()=>{sample();moving=!!session&&!audio.paused&&!audio.ended&&audio.readyState>=3})
  on('waiting',()=>{if(!moving)return;sample();moving=false;if(seconds>0&&!audio.seeking)bump('stalls')})
  on('pause',()=>{
    if(!session)return
    sample();moving=false
    if(!audio.ended){bump('pauses');flush()}
  })
  on('ended',()=>stop())
  on('musica-change',()=>stop())
  on('emptied',()=>{if(!audio.getAttribute('src'))stop()})
  on('error',()=>{if(session&&audio.getAttribute('src'))stop(true)})
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden){sample();flush()}})
  windowRef.addEventListener('pagehide',e=>{if(!e.persisted)stop();else{sample();flush()}})
  const privacy=()=>{if(!allowed()){session=null;moving=false;stopped=true}else stopped=false}
  windowRef.addEventListener('musica-privacy',privacy)
  windowRef.addEventListener('storage',privacy)
  return {stop,snapshot:()=>{sample();return flush()}}
}
