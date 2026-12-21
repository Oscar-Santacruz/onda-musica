// All cue points and automation use the same audio clock.
export function barLength(bpm,beats){
  if(!Number.isFinite(bpm)||bpm<40||bpm>240||![3,4].includes(beats))throw Error('Revisá los BPM y el compás.')
  return beats*60/bpm
}
export function arrangement(decks,mode,overlap=4){
  if(decks.length<2||decks.length>3)throw Error('Elegí dos o tres pistas.')
  const bar=barLength(decks[0].bpm,decks[0].beats)
  let end=0
  const items=decks.map((t,i)=>{
    const natural=barLength(t.bpm,t.beats),rate=natural/bar
    if(!Number.isFinite(t.cue)||t.cue<0||!Number.isFinite(t.seconds)||t.cue>=t.seconds)throw Error('El primer golpe debe quedar dentro del audio.')
    const bars=Math.floor((t.seconds-t.cue)/natural+.000001)
    if(bars<2)throw Error('Quedan menos de dos compases. Adelantá el primer golpe.')
    const item={rate,offset:t.cue,bars,start:0,fadeIn:0,fadeOut:0}
    return item
  })
  const fade=[2,4,8,16].includes(overlap)?overlap:4
  for(const [i,t] of items.entries()){
    if(mode==='chain'){
      const prev=items[i-1]
      if(prev){
        t.fadeIn=prev.fadeOut=Math.min(fade,Math.floor(prev.bars/2),Math.floor(t.bars/2))
        t.start=end-t.fadeIn
      }
    }else if(mode==='layers'){
      const spacing=Math.min(fade,Math.floor(Math.min(...items.map(t=>t.bars))/(items.length+1)))
      t.start=spacing*i
      t.fadeIn=i?spacing:0
      t.fadeOut=spacing
    }
    end=Math.max(end,t.start+t.bars)
  }
  return {bar,items,duration:end*bar}
}
// Estimate a regular pulse on a short window. A strong attack is a cue
// candidate, not necessarily the first beat of a measure.
export function analyse(samples,hz,beats=4){
  const step=Math.max(1,Math.round(hz/200)),fps=hz/step,n=Math.floor(Math.min(samples.length,hz*45)/step)
  if(n<fps*4)return null
  // Use both transient and bass envelopes so a swung hi-hat is not
  // mistaken for a full beat. Compare one, two and four periods.
  const flux=new Float32Array(n),bass=new Float32Array(n)
  let low=0,last=0,peak=0,smooth=0,treble=0
  for(let i=0;i<n;i++){
    let lo=0,hi=0
    for(let j=i*step;j<(i+1)*step;j++){
      const x=samples[j]
      low+=.04*(x-low)
      lo+=low*low;hi+=Math.abs(x-last);last=x
    }
    lo=Math.sqrt(lo/step)
    hi/=step
    bass[i]=Math.max(0,lo-smooth)
    flux[i]=bass[i]+Math.max(0,hi-treble)*3
    smooth=smooth*.84+lo*.16
    treble=treble*.8+hi*.2
    peak=Math.max(peak,flux[i])
  }
  if(peak<.0001)return null
  let max=0,bpm=0
  const corr=new Float32Array(Math.min(n-1,Math.ceil(8*fps*60/68)+3))
  for(let lag=Math.floor(fps*60/186)-1;lag<corr.length;lag++){
    let sum=0
    for(let i=lag;i<n;i++)sum+=flux[i]*flux[i-lag]
    corr[lag]=sum/(n-lag*.5)
  }
  const scoreAt=x=>{
    const i=Math.floor(x)
    return i+1>=corr.length?0:corr[i]+(corr[i+1]-corr[i])*(x-i)
  }
  for(let tempo=68;tempo<=185;tempo+=.25){
    const gap=fps*60/tempo
    const score=scoreAt(gap)+.84*scoreAt(2*gap)+.45*scoreAt(3*gap)+.95*scoreAt(4*gap)+.47*scoreAt(8*gap)
    if(score>max){max=score;bpm=tempo}
  }
  if(!bpm)return null
  const stride=60*fps/bpm
  let best=0,cue=0
  for(let i=0;i<stride*beats;i+=.25){
    let score=0,first=-1
    for(let j=i,b=0;j<n-2;j+=stride,b++){
      const k=Math.round(j),down=b%beats===0
      score+=flux[k]+.5*(flux[k+1]+(flux[k-1]||0))+(down?bass[k]*1.8:0)
      if(down&&first<0&&flux[k]>peak*.09)first=k
    }
    if(first>=0&&score>best*1.004){best=score;cue=Math.max(0,first-1)/fps}
  }
  return best?{bpm,cue:Math.round(cue*1000)/1000}:null
}
export const demo=[
  {id:'mix-synth',title:'Prisma · Synthpop',bpm:128,beats:4},
  {id:'mix-house',title:'Sol · French house',bpm:128,beats:4},
  {id:'mix-waltz',title:'Giro de luna · Vals',bpm:96,beats:3}
]
// Three original parts, in A minor. Each chord changes on the common downbeat.
export function synth(id,hz=24000){
  const bar=1.875,total=32,pcm=new Float32Array(hz*bar*total)
  const tau=Math.PI*2,f=m=>440*2**((m-69)/12)
  let seed=1231
  function note(s,d,m,amp,kind){
    const start=Math.round(s*hz),length=Math.min(pcm.length-start,Math.round(d*hz))
    const freq=f(m),decay=kind==='pad'?1:kind==='bell'?4:kind==='chord'?5:7
    for(let i=0;i<length;i++){
      const t=i/hz,p=tau*t*freq
      const env=Math.min(1,t*(kind==='pad'?8:350))*Math.min(1,(length-i)/hz*45)*Math.exp(-decay*t/d)
      let y
      if(kind==='kick')y=Math.sin(tau*(50*t-2.7*Math.exp(-47*t)))
      else if(kind==='hat'){seed=(1664525*seed+1013904223)>>>0;y=seed/2147483648-1}
      else if(kind==='bell')y=Math.sin(p+.45*Math.sin(p*2.002))+.26*Math.sin(3.001*p)+.13*Math.sin(5*p)
      else if(kind==='pad')y=(Math.sin(p)+Math.sin(p*1.004)+Math.sin(p*.995))*.48+.21*Math.cos(2*p)
      else if(kind==='chord')y=Math.sin(p+.75*Math.sin(p))+.38*Math.sin(2*p)+.25*Math.sin(3*p)
      else y=Math.sin(p)+.34*Math.sin(2*p)+.11*Math.sin(3*p)
      pcm[start+i]+=amp*env*y
    }
  }
  const chords=[[57,60,64,67],[53,57,60,64],[48,55,59,64],[55,59,62,69]]
  for(let i=0;i<total;i++){
    const s=i*bar,c=chords[i%4]
    if(id==='mix-synth'){
      for(const m of c)note(s,bar,m,.104,'pad')
      for(let j=0;j<8;j++)note(s+bar*j/8,.22,c[[0,1,2,3,2,1,3,2][j]]+12,.15,'bell')
    }else if(id==='mix-house'){
      const beat=bar/4
      for(let j=0;j<4;j++){
        const t=s+beat*j
        note(t,.45,36,.75,'kick')
        note(t+beat*.5,.16,72,.21,'hat')
        if(j%2)note(t,.21,68,.29,'hat')
        note(t+beat*.48,.4,c[0]-12,.5,'bass')
        if(j===0||j===2)for(const m of c)note(t+beat*.72,.26,m,.104,'chord')
      }
    }else{
      const beat=bar/3
      note(s,.65,c[0]-12,.46,'bell')
      for(const j of [1,2])for(const m of c.slice(1))note(s+beat*j,.47,m,.13,'bell')
      const motif=i%2?[2,1,0,1]:[0,1,3,2]
      for(let j=0;j<4;j++)note(s+[0,1,1.5,2][j]*beat,.55,c[motif[j]]+12,.21,'bell')
    }
  }
  return pcm
}
export function schedule(ctx,parts,plan,levels,at){
  const limiter=ctx.createDynamicsCompressor()
  limiter.threshold.value=-9;limiter.ratio.value=7;limiter.attack.value=.004
  limiter.connect(ctx.destination)
  const nodes=plan.items.map((item,i)=>{
    const src=ctx.createBufferSource(),fade=ctx.createGain(),level=ctx.createGain()
    const from=at+item.start*plan.bar,until=from+item.bars*plan.bar
    src.buffer=parts[i];src.playbackRate.value=item.rate
    level.gain.value=levels[i]
    fade.gain.setValueAtTime(0,from)
    fade.gain.linearRampToValueAtTime(1,from+Math.max(.026,item.fadeIn*plan.bar))
    fade.gain.setValueAtTime(1,until-Math.max(.085,item.fadeOut*plan.bar))
    fade.gain.linearRampToValueAtTime(0,until)
    src.connect(fade);fade.connect(level);level.connect(limiter)
    src.start(from,item.offset);src.stop(until)
    return {src,level}
  })
  return {nodes,stop(){for(const {src,level} of nodes){try{src.stop()}catch{}src.disconnect();level.disconnect()}limiter.disconnect()}}
}
