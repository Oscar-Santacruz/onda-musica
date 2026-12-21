import {getAudio} from './library.js?v=11'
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
  constructor(element,lookup,notify){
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
      this.wanted=true
      this.finished=''
      this.sessionState('playing')
      notify('playing',this.id)
      this.save()
    })
    a.addEventListener('pause',()=>{
      if(a.paused&&!a.ended&&this.loaded===this.id){
        this.wanted=false
        this.sessionState('paused')
        notify('controls')
        this.save()
      }
    })
    a.addEventListener('ended',()=>{
      if(this.repeat===2){this.seek(0);this.play()}
      else this.next(true)
    })
    a.addEventListener('error',()=>{if(this.loaded)this.fail('No se pudo reproducir este audio.')})
    addEventListener('pagehide',()=>{if(this.playing)this.save()})
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&this.playing)this.save()})
    if('mediaSession' in navigator){
      const actions={play:()=>this.play(),pause:()=>this.pause(),nexttrack:()=>{if(!this.nextOverride?.())this.next()},previoustrack:()=>this.previous(),
        seekto:d=>this.seek(d.seekTime),seekbackward:d=>this.seek(this.elapsed-(d.seekOffset||10)),seekforward:d=>this.seek(this.elapsed+(d.seekOffset||10))}
      for(const [key,action] of Object.entries(actions)){
        try{navigator.mediaSession.setActionHandler(key,action)}catch{}
      }
    }
  }
  get id(){return this.queue[this.pos]}
  get track(){return this.lookup(this.id)}
  get duration(){return (this.loaded===this.id&&isFinite(this.audio.duration)&&this.audio.duration)||this.track?.duration||0}
  get playing(){return this.wanted||(!this.audio.paused&&!this.audio.ended)}
  save(){
    this.lastSave=Date.now()
    const {queue,base,pos,repeat,shuffle,volume,muted,elapsed}=this
    try{localStorage.setItem(scoped('onda-player'),JSON.stringify({queue,base,pos,repeat,shuffle,volume,muted,elapsed}))}catch{}
  }
  restore(ids){
    try{
      const saved=JSON.parse(localStorage.getItem(scoped('onda-player')))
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
    this.wanted=false
    this.loaded=''
    this.notify('controls')
    this.notify('error',message)
  }
  async play(){
    const t=this.track
    if(!t)return this.notify('empty')
    const ticket=++this.ticket
    this.wanted=true
    this.notify('controls')
    try{
      if(this.loaded!==t.id){
        let src=t.url
        if(!src){
          const file=await getAudio(t.id)
          if(this.ticket!==ticket)return
          if(!file)throw Error('missing')
          if(this.objectURL)URL.revokeObjectURL(this.objectURL)
          this.objectURL=URL.createObjectURL(file)
          src=this.objectURL
        }
        this.loaded=t.id
        this.audio.src=src
      }
      await this.audio.play()
    }catch(e){
      if(ticket!==this.ticket)return
      if(e.name==='NotAllowedError'){
        this.wanted=false
        this.notify('controls')
        this.notify('error','Tocá Reproducir para iniciar el audio.')
      }else if(e.name!=='AbortError')this.fail('No se pudo abrir la canción. Revisá el archivo.')
      else {this.wanted=false;this.notify('controls')}
    }
  }
  pause(){
    this.ticket++
    this.wanted=false
    this.audio.pause()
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
    if(this.pos+1<this.queue.length)this.jump(this.pos+1)
    else if(!auto||this.repeat===1)this.jump(0)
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
