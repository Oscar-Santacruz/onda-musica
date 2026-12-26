// The operating system owns Bluetooth pairing and the physical audio route.
export function requestPlayback(host=navigator){
  try{if(host.audioSession&&host.audioSession.type!=='playback')host.audioSession.type='playback'}catch{}
}
export function canRoute(audio){
  return typeof audio?.webkitShowPlaybackTargetPicker==='function'||typeof audio?.remote?.prompt==='function'
}
export async function pickOutput(audio){
  if(typeof audio?.webkitShowPlaybackTargetPicker==='function')return audio.webkitShowPlaybackTargetPicker()
  if(typeof audio?.remote?.prompt==='function')return audio.remote.prompt()
  throw Error('Elegí la salida de audio en tu dispositivo.')
}
export function bindTimeline(audio,host=navigator){
  const session=host.mediaSession
  if(typeof session?.setPositionState!=='function')return
  let last=-1
  function sync(event){
    const reset=event.type==='emptied'||event.type==='error'
    const duration=audio.duration,position=audio.currentTime,rate=audio.playbackRate||1
    if(reset){
      last=-1
      try{session.setPositionState()}catch{}
      return
    }
    if(!Number.isFinite(duration)||duration<=0||!Number.isFinite(position)||!Number.isFinite(rate)||rate<=0)return
    if(event.type==='timeupdate'&&last>=0&&Math.abs(position-last)<4)return
    last=position
    try{session.setPositionState({duration,position:Math.max(0,Math.min(position,duration)),playbackRate:rate})}catch{}
  }
  for(const event of ['playing','pause','loadedmetadata','durationchange','timeupdate','seeked','ratechange','ended','emptied','error'])audio.addEventListener(event,sync)
}
export function listenKeys(actions,host=navigator){
  if(!host.mediaSession)return
  for(const [name,fn] of Object.entries(actions)){
    try{host.mediaSession.setActionHandler(name,fn)}catch{}
  }
}
