// A play() promise can remain pending when a mobile connection drops.
// Only one reload is allowed until the media clock actually advances again.
export function streamWatch(audio,{canRetry,retry,failed,state,timeout=9000}){
  let timer,active=false,retried=false,waiting=false,anchor=0,advancedAt=0
  function clear(){clearTimeout(timer);timer=undefined}
  function stop(){
    clear()
    active=waiting=retried=false
  }
  function fail(){
    if(!active)return
    const again=!retried&&canRetry()
    clear()
    active=false
    if(again){retried=true;retry()}
    else {stop();failed()}
  }
  function wait(){
    if(!active||waiting)return
    clear()
    waiting=true
    anchor=audio.currentTime||0
    timer=setTimeout(()=>{
      if(!active||!waiting)return
      if(!audio.paused&&!audio.seeking&&audio.readyState>=3&&audio.currentTime>anchor+.05)ready()
      else fail()
    },timeout)
    timer.unref?.()
    state(retried?'retrying':'loading')
  }
  function begin(resuming=false){
    if(!resuming)stop()
    active=true
    waiting=false
    wait()
  }
  // Background tabs can stop dispatching waiting/stalled. Check the media
  // clock infrequently and only retry if the buffer is actually empty.
  function checkBuffer(){
    const position=audio.currentTime
    timer=setTimeout(()=>{
      if(!active||waiting||audio.paused||audio.ended)return
      if(!audio.seeking&&audio.readyState<3&&Math.abs(audio.currentTime-position)<.05)fail()
      else checkBuffer()
    },timeout)
    timer.unref?.()
  }
  function ready(){
    if(!active||audio.paused||audio.ended)return
    clear()
    advancedAt=audio.currentTime||0
    checkBuffer()
    if(waiting){waiting=false;state('')}
  }
  audio.addEventListener('playing',ready)
  audio.addEventListener('timeupdate',()=>{
    if(!active||audio.paused||audio.seeking)return
    if(waiting&&audio.readyState>=3&&audio.currentTime>anchor+.05)ready()
    if(!waiting&&audio.currentTime>advancedAt+5)retried=false
  })
  audio.addEventListener('waiting',()=>{if(!audio.paused&&!audio.ended)wait()})
  audio.addEventListener('stalled',()=>{if(!audio.paused&&!audio.ended&&audio.readyState<3)wait()})
  audio.addEventListener('ended',stop)
  return {begin,stop,fail}
}
