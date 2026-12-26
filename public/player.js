import {streamWatch} from './stream-watch.js?v=31'
import {bindTimeline,requestPlayback,listenKeys} from './audio-system.js?v=18'
import {nextAllowed} from './directory.js?v=17'
import {followAudio} from './playback-focus.js?v=14'
import {getAudio} from './library.js?v=25'
import {scoped} from './account.js?v=11'

function randomOrder(ids){
  const copy=[...ids]
  for(let i=copy.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1))
    ;[copy[i],copy[j]]=[copy[j],copy[i]]
  }
  return copy
}
export class Player{
  constructor(element,lookup,notify,focus,storageKey='onda-player'){
    this.storageKey=scoped(storageKey)
    this.focus=focus
    if(focus)followAudio(element,focus)
    this.audio=element
    this.lookup=lookup
    this.notify=notify
    this.queue=[]
    this.base=[]
    this.pos=0
    this.repeat=0
    this.shuffle=false
    this.volume=.76
    this.muted=false
    this.elapsed=0
    this.ticket=0
    this.finished=''
    this.lastSave=0
    this.wanted=false
    this.objectURL=null
    this.loaded=''
    const a=element
    this.status=''
    this.stream=streamWatch(a,{
      canRetry:()=>this.wanted&&!this.focus?.superseded&&!!(this.track?.url||this.track?.cloud),
      retry:()=>{
        if(a.readyState&&a.currentTime>0&&!a.ended)this.elapsed=a.currentTime
        this.loaded=''
        this.play(true)
      },
      failed:()=>this.fail('No se pudo cargar el audio. Reintentá o pasá a la siguiente canción.'),
      state:value=>{
        this.status=value
        notify('controls')
      }
    })
    bindTimeline(a)
    a.addEventListener('timeupdate',()=>{
      if(this.loaded!==this.id||a.readyState===0)return
      this.elapsed=a.currentTime||0
      notify('progress')
      if(Date.now()-this.lastSave>3000)this.save()
    })
    a.addEventListener('loadedmetadata',()=>{
      if(this.loaded!==this.id)return
      if(this.elapsed>0&&this.elapsed<this.duration-0.2)a.currentTime=this.elapsed
      notify('progress')
    })
    a.addEventListener('playing',()=>{
      if(a.paused||a.ended||this.loaded!==this.id)return
      this.status=''
      this.wanted=true
      this.finished=''
      this.sessionState('playing')
      notify('playing',this.id)
      this.save()
    })
    a.addEventListener('pause',()=>{
      if(a.paused&&!a.ended&&!a.error&&this.loaded===this.id&&this.status!=='blocked'&&this.status!=='error'){
        this.stream.stop()
        this.status=''
        this.wanted=false
        this.sessionState('paused')
        notify('controls')
        this.save()
      }
    })
    a.addEventListener('ended',()=>{
      if(this.focus&&!this.focus.owns('audio'))return
      this.focus?.release('audio')
      if(this.repeat===2){this.seek(0);this.play()}
      else this.next(true)
    })
    a.addEventListener('error',()=>{
      if(!this.loaded||!a.error||!this.wanted)return
      if(a.error.code===2)this.stream.fail()
      else this.fail('No se pudo reproducir este audio. Reintentá o elegí otra canción.')
    })
    addEventListener('pagehide',()=>{if(this.playing)this.save()})
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&this.playing)this.save()})
    const output=()=>this.external?.()||this
    listenKeys({play:()=>output().play(),pause:()=>output().pause(),
      stop:()=>{const p=output();p.pause();p.seek(0)},
      nexttrack:()=>{if(!this.nextOverride?.())output().next()},previoustrack:()=>output().previous(),
      seekto:d=>{if(Number.isFinite(d.seekTime))output().seek(d.seekTime)},
      seekbackward:d=>output().seek(output().elapsed-(d.seekOffset||10)),
      seekforward:d=>output().seek(output().elapsed+(d.seekOffset||10))})
  }
  get id(){return this.queue[this.pos]}
  get track(){return this.lookup(this.id)}
  get duration(){return (this.loaded===this.id&&isFinite(this.audio.duration)&&this.audio.duration)||this.track?.duration||0}
  get playing(){return this.wanted||(!this.audio.paused&&!this.audio.ended)}
  save(){
    if(this.focus?.superseded)return
    this.lastSave=Date.now()
    const {queue,base,pos,repeat,shuffle,volume,muted,elapsed}=this
    try{localStorage.setItem(this.storageKey,JSON.stringify({queue,base,pos,repeat,shuffle,volume,muted,elapsed}))}catch{}
  }
  restore(ids){
    try{
      const saved=JSON.parse(localStorage.getItem(this.storageKey))
      if(saved?.queue?.length&&Array.isArray(saved.base))Object.assign(this,saved)
    }catch{}
    this.volumeTo(this.volume,this.muted)
    this.reconcile(ids)
  }
  reconcile(ids){
    const id=this.id,was=this.playing,before=this.queue.slice(0,this.pos)
    const available=new Set(ids)
    this.queue=this.queue.filter(x=>available.has(x))
    this.base=this.base.filter(x=>available.has(x))
    if(!this.queue.length){
      this.queue=this.shuffle?randomOrder(ids):[...ids]
      this.base=[...ids]
    }
    this.pos=Math.min(before.filter(x=>available.has(x)).length,Math.max(0,this.queue.length-1))
    if(id!==this.id){
      this.clearSource()
      if(was&&this.id)this.play()
    }
    this.changed()
  }
  sessionState(value){try{navigator.mediaSession.playbackState=value}catch{}}
  changed(){
    this.save()
    this.notify('track')
    const t=this.track
    if('mediaSession' in navigator){
      try{
        navigator.mediaSession.metadata=t?new MediaMetadata({title:t.title,artist:t.artist,album:t.album,
          artwork:[{src:new URL(t.cover||'img/onda.png',document.baseURI).href}]}):null
      }catch{}
    }
  }
  clearSource(){
    this.stream.stop()
    this.status=''
    this.audio.dispatchEvent?.(new Event('musica-change'))
    this.ticket++
    this.wanted=false
    this.loaded=''
    this.elapsed=0
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
    if(this.objectURL)URL.revokeObjectURL(this.objectURL)
    this.objectURL=null
    this.sessionState('none')
  }
  fail(message){
    this.stream.stop()
    this.ticket++
    this.status='error'
    this.focus?.release('audio')
    this.wanted=false
    this.loaded=''
    this.audio.pause()
    this.notify('controls')
    this.sessionState('none')
    this.notify('error',message)
  }
  async play(retrying=false){
    const t=this.track
    if(!t)return this.notify('empty')
    requestPlayback()
    this.focus?.arm('audio')
    const ticket=++this.ticket
    this.wanted=true
    this.stream.begin(retrying===true)
    try{
      if(this.loaded!==t.id){
        let src=t.url
        const cloud=t.cloud&&/^m\d+-[a-f0-9]+$/.test(t.id)?'/api/tracks/'+t.id+'/audio':''
        if(!src&&retrying===true)src=cloud
        if(!src){
          const file=await getAudio(t.id).catch(()=>null)
          if(this.ticket!==ticket)return
          if(file?.size){
            if(this.objectURL)URL.revokeObjectURL(this.objectURL)
            this.objectURL=URL.createObjectURL(file)
            src=this.objectURL
          }else if(cloud)src=cloud
          else throw Error('missing')
        }
        this.loaded=t.id
        this.audio.src=src
      }
      await this.audio.play()
    }catch(e){
      if(ticket!==this.ticket)return
      if(e.name==='NetworkError'||this.audio.error?.code===2){this.stream.fail();return}
      this.stream.stop()
      this.focus?.release('audio')
      if(e.name==='NotAllowedError'){
        this.wanted=false
        this.status='blocked'
        this.notify('controls')
        this.notify('error','Tocá Reproducir para iniciar el audio.')
      }else if(e.name!=='AbortError')this.fail('No se pudo abrir la canción. Revisá el archivo.')
      else {this.wanted=false;this.status='';this.notify('controls')}
    }
  }
  pause(){
    this.stream.stop()
    this.status=''
    this.focus?.release('audio')
    if(this.loaded===this.id&&this.audio.readyState&&!this.audio.ended)this.elapsed=this.audio.currentTime||0
    this.ticket++
    this.wanted=false
    this.audio.pause()
    this.sessionState('paused')
    this.notify('controls')
    this.save()
  }
  toggle(){if(this.playing)this.pause();else this.play()}
  start(ids,first,shuffle=this.shuffle){
    if(!ids.length)return
    this.shuffle=shuffle
    this.base=[...ids]
    this.queue=shuffle?randomOrder(ids):[...ids]
    if(first&&shuffle)this.queue=[first,...this.queue.filter(x=>x!==first)]
    return this.jump(Math.max(0,this.queue.indexOf(first)))
  }
  jump(i,autoplay=true){
    if(!this.queue[i])return
    this.clearSource()
    this.pos=i
    this.changed()
    if(autoplay)return this.play()
  }
  next(auto=false){
    if(!this.queue.length)return
    const next=nextAllowed(this.queue,this.pos,this.dislikes?.()||[],!auto||this.repeat===1)
    if(next>=0)this.jump(next)
    else if(!auto)this.pause()
    else{
      this.jump(0,false)
      this.finished=crypto.randomUUID()
      this.notify('finished',this.finished)
    }
  }
  previous(){
    if(this.elapsed>3)this.seek(0)
    else if(this.queue.length)this.jump((this.pos+this.queue.length-1)%this.queue.length)
  }
  seek(t){
    if(!Number.isFinite(t))return
    this.elapsed=Math.max(0,Math.min(t,this.duration))
    if(this.loaded===this.id&&this.audio.readyState>0)this.audio.currentTime=this.elapsed
    this.notify('progress')
    this.save()
  }
  volumeTo(value,muted=false){
    this.volume=Math.max(0,Math.min(1,value))
    this.muted=muted||this.volume===0
    try{this.audio.volume=this.volume;this.audio.muted=this.muted}catch{}
    this.notify('volume')
  }
  toggleShuffle(){
    const current=this.id
    this.shuffle=!this.shuffle
    if(this.shuffle&&current){
      this.queue=[current,...randomOrder(this.queue.filter((_,i)=>i!==this.pos))]
      this.pos=0
    }else{
      this.queue=[...this.base]
      this.pos=Math.max(0,this.queue.indexOf(current))
    }
    this.changed()
  }
  enqueue(id,asNext){
    if(asNext){
      this.queue.splice(this.pos+1,0,id)
      this.base.splice(this.base.indexOf(this.id)+1,0,id)
    }else{this.queue.push(id);this.base.push(id)}
    this.changed()
  }
  remove(i){
    if(i<=this.pos||i>=this.queue.length)return
    const id=this.queue.splice(i,1)[0]
    const j=this.shuffle?this.base.lastIndexOf(id):i
    if(j>=0)this.base.splice(j,1)
    this.changed()
  }
  clearQueue(){
    this.queue=this.queue.slice(0,this.pos+1)
    this.base=[...this.queue]
    this.changed()
  }
}
