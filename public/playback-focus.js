// All Música pages on the same browser storage partition, including anonymous
// links. A page announces playback, never navigation or remote-control state.
// No account identifiers, capabilities, track names or URLs leave the tab.
const key='musica:audio-focus:1'
const valid=m=>m&&Number.isSafeInteger(m.at)&&m.at>0&&typeof m.tab==='string'&&m.tab.length>0&&m.tab.length<=64
const newer=(a,b)=>valid(a)&&(!valid(b)||a.at>b.at||(a.at===b.at&&a.tab>b.tab))
const decode=raw=>{try{return JSON.parse(raw)}catch{return null}}

export function playbackFocus(onYield,host=window){
  const tab=host.crypto?.randomUUID?.()||Math.random().toString(36).slice(2)
  const read=()=>{try{return decode(host.localStorage.getItem(key))}catch{return null}}
  const write=m=>{try{host.localStorage.setItem(key,JSON.stringify(m))}catch{}}
  const pending=new Map()
  let latest=read(),current='',counter=0,channel,closed=false
  let superseded=false
  const receive=m=>{
    if(closed||!newer(m,latest))return
    latest=m
    if(m.tab===tab)return
    const targets=new Set()
    if(current){targets.add(current);current=''}
    for(const [kind,ticket] of pending){
      // In a tie, a stream already playing wins over an unfinished load.
      if(ticket.at>m.at){targets.delete(kind);continue}
      pending.delete(kind);targets.add(kind)
    }
    if(targets.has('audio'))superseded=true
    for(const kind of targets)onYield(kind)
  }
  const check=()=>{
    const stored=read()
    receive(stored)
    // Concurrent writes with equal clocks still converge on one winner.
    if(current&&latest?.tab===tab&&valid(stored)&&newer(latest,stored))write(latest)
  }
  const storage=e=>{if(e.key===key)receive(decode(e.newValue))}
  try{
    channel=new host.BroadcastChannel(key)
    channel.onmessage=e=>receive(e.data)
  }catch{}
  host.addEventListener('storage',storage)
  host.addEventListener('pageshow',check)
  host.document?.addEventListener('visibilitychange',check)
  function arm(kind){
    if(closed)return
    check()
    const time=host.performance?.timeOrigin?host.performance.timeOrigin+host.performance.now():Date.now()
    const at=Math.max(Math.floor(time*1000),valid(latest)?latest.at+1:0,counter+1)
    counter=at
    pending.set(kind,{tab,at})
    if(kind==='audio')superseded=false
  }
  function claim(kind){
    if(closed)return false
    if(!pending.has(kind)&&current!==kind)arm(kind)
    check()
    const ticket=pending.get(kind)
    if(!ticket)return current===kind
    pending.delete(kind)
    if(!newer(ticket,latest)&&latest?.tab!==tab){onYield(kind);return false}
    if(current&&current!==kind){
      const last=current
      current=''
      onYield(last)
    }
    current=kind
    latest=ticket
    write(ticket)
    try{channel?.postMessage(ticket)}catch{}
    return true
  }
  function release(kind){
    pending.delete(kind)
    if(current===kind)current=''
  }
  function owns(kind){
    check()
    return !closed&&current===kind
  }
  function close(){
    closed=true;current='';pending.clear()
    channel?.close()
    host.removeEventListener('storage',storage)
    host.removeEventListener('pageshow',check)
    host.document?.removeEventListener('visibilitychange',check)
  }
  return {arm,claim,release,owns,close,get superseded(){return superseded}}
}

// Use the real media event to cover lock-screen controls and browser actions.
// A rejected play() promise, a paused player or opening a link stays silent.
export function followAudio(audio,focus){
  const started=()=>{if(!audio.paused&&!audio.ended)focus.claim('audio')}
  const paused=()=>{if(audio.paused&&!audio.ended&&focus.owns('audio'))focus.release('audio')}
  // A media element can emit "play" while still buffering. Wait for
  // "playing" so a failed request cannot interrupt a working tab.
  audio.addEventListener('playing',started)
  audio.addEventListener('pause',paused)
  audio.addEventListener('error',()=>focus.release('audio'))
}


// Keep the YouTube player in its cross-origin frame. Accept state events only
// from the frame we mounted, and send pause only to its exact origin.
export function followYouTube(frame,focus,host=window){
  const origin='https://www.youtube.com'
  let playing=false,ready=false,dead=false
  const send=command=>{
    if(!dead&&frame.isConnected)frame.contentWindow?.postMessage(JSON.stringify(command),origin)
  }
  const command=(func,args=[])=>send({event:'command',func,args})
  const hello=()=>{if(!ready){send({event:'listening',id:frame.id});command('addEventListener',['onStateChange'])}}
  function handle(e){
    if(dead||e.source!==frame.contentWindow||e.origin!==origin||!frame.isConnected)return
    const value=typeof e.data==='string'?decode(e.data):e.data
    if(value?.event==='onReady'){ready=true;command('addEventListener',['onStateChange'])}
    const state=value?.event==='onStateChange'?value.info:value?.event==='infoDelivery'||value?.event==='initialDelivery'?value.info?.playerState:null
    if(state===1&&!playing){playing=true;focus.claim('youtube')}
    if([0,2,5,-1].includes(state)&&playing){playing=false;focus.release('youtube')}
  }
  const timers=[250,900,2500,5000].map(ms=>host.setTimeout(hello,ms))
  host.addEventListener('message',handle)
  frame.addEventListener('load',hello)
  return {
    pause(){if(playing)command('pauseVideo')},
    close(){
      dead=true;playing=false
      focus.release('youtube')
      timers.forEach(t=>host.clearTimeout(t))
      host.removeEventListener('message',handle)
      frame.removeEventListener('load',hello)
    }
  }
}
