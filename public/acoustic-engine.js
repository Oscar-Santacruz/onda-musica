import {analyse} from './mix-engine.js?v=9'

// DSP in a dedicated worker. Real PCM, never the file name or the genre tag.
const N=2048,TAU=Math.PI*2
const clip=x=>Math.max(0,Math.min(1,x))
const pct=x=>Math.round(100*clip(x))
const windowing=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(TAU*i/(N-1)))
const cos=windowing.map((_,i)=>Math.cos(-TAU*i/N)),sin=windowing.map((_,i)=>Math.sin(-TAU*i/N))
const rev=Uint16Array.from(windowing,(_,i)=>{let b=0;for(let j=1;j<N;j*=2){b=b*2+(i&1);i>>=1}return b})
function fft(x,pos,re,im){
  im.fill(0)
  for(let i=0;i<N;i++)re[rev[i]]=x[i+pos]*windowing[i]
  for(let h=1;h<N;h*=2){
    const stride=N/(h*2)
    for(let i=0;i<N;i+=h*2)for(let j=i,k=0;j<i+h;j++,k+=stride){
      const a=re[j+h]*cos[k]-im[j+h]*sin[k],b=re[j+h]*sin[k]+im[j+h]*cos[k]
      re[j+h]=re[j]-a;im[j+h]=im[j]-b;re[j]+=a;im[j]+=b
    }
  }
}
// Major/minor templates, indexed by relative pitch class. Abstain on flat
// or ambiguous chroma, common with spoken word and unpitched drums.
function detectKey(p){
  const mean=p.reduce((x,y)=>x+y,0)/12
  const mag=Math.sqrt(p.reduce((v,n)=>v+(n-mean)**2,0))
  if(!mag||p.filter(n=>n>mean*.55).length<3)return 0
  const scores=[]
  for(const shape of [[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],
                       [6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17]]){
    const mu=shape.reduce((x,y)=>x+y,0)/12
    const norm=Math.sqrt(shape.reduce((v,x)=>v+(x-mu)**2,0))
    for(let i=0;i<12;i++){
      let score=0
      for(let n=0;n<12;n++)score+=(p[(i+n)%12]-mean)*(shape[n]-mu)
      scores.push(score/(norm*mag))
    }
  }
  const peak=Math.max(...scores),k=scores.indexOf(peak)
  scores[k]=-1
  return peak>.46&&peak-Math.max(...scores)>.035?k+1:0
}
function pulse(x,hz){
  const found=analyse(x,hz,4)
  if(!found)return 0
  // Reject a steady tone and weak periodicity instead of inventing a BPM.
  const hop=Math.round(hz/100)
  const onset=new Float32Array(Math.floor(x.length/hop))
  let prev=0
  for(let i=0;i<onset.length;i++){
    let ss=0
    for(let j=i*hop;j<(i+1)*hop;j++)ss+=x[j]*x[j]
    const val=Math.sqrt(ss/hop)
    onset[i]=Math.max(0,val-prev);prev=prev*.65+val*.35
  }
  let best=0
  for(let n=1;n<=2;n++){
    const lag=Math.round(hz/hop*60*n/found.bpm)
    for(let k=lag-1;k<=lag+1;k++){
      let cross=0,a=0,b=0
      for(let i=k;i<onset.length;i++){
        const v=onset[i],w=onset[i-k]
        cross+=v*w;a+=v*v;b+=w*w
      }
      if(a>1e-7&&b>1e-7)best=Math.max(best,cross/Math.sqrt(a*b))
    }
  }
  return {tempo:found.bpm,periodic:best>.21}
}
export function extractSound(windows,hz=16000){
  if(hz<12000||hz>96000||!windows?.length)throw Error('Audio incompatible')
  const re=new Float64Array(N),im=new Float64Array(N),pitches=new Float64Array(12)
  const bands=new Float64Array(8),cuts=[80,160,320,640,1280,2560,5120,8001]
  const bpms=[],weak=[]
  let frames=0,power=0,change=0,centroid=0,total=0
  for(const x of windows){
    if(x.length<N)continue
    let last=0
    for(let i=0;i+N<=x.length;i+=Math.max(256,Math.round(hz*.032))){
      let ss=0
      for(let j=i;j<i+N;j++)ss+=x[j]**2
      const rms=Math.sqrt(ss/N)
      if(!(rms>.0007))continue
      const attack=last?Math.max(0,(rms-last)/rms):0
      last=rms;frames++;power+=ss/N;change+=attack
      fft(x,i,re,im)
      let band=0
      for(let k=1;k<N/2;k++){
        const f=k*hz/N
        if(f<32)continue
        if(f>=8000)break
        while(f>=cuts[band])band++
        const value=re[k]**2+im[k]**2
        bands[band]+=value;centroid+=value*f;total+=value
        if(f>=74&&f<=1600){
          const midi=69+12*Math.log2(f/440)
          pitches[Math.round(midi)%12]+=Math.pow(value,.60)*(1-Math.abs(midi-Math.round(midi)))
        }
      }
    }
    const beat=pulse(x,hz)
    if(beat)(beat.periodic?bpms:weak).push(beat.tempo)
  }
  if(frames<12||!(total>0)||!Number.isFinite(total))throw Error('Sin señal suficiente')
  // Soft arrangements may have periodic high frequencies but little movement in RMS.
  // Require separate windows to agree before keeping those estimates.
  if(change/frames>.008)for(const t of weak){
    if([...weak,...bpms].filter(n=>Math.abs(n-t)<1.1).length>=2)bpms.push(t)
  }
  const votes=n=>bpms.filter(v=>Math.abs(v-n)<2.5).length
  bpms.sort((a,b)=>votes(b)-votes(a))
  const tempo=bpms[0]||0,agree=tempo?votes(tempo):0
  const confidence=agree>1?agree/windows.length:(tempo ? .42 : 0)
  const bass=clip((bands[0]+bands[1])/total)
  const bright=clip(Math.sqrt(centroid/total/4200))
  const attack=clip(change/frames*4.2)
  const energy=.32*clip((20*Math.log10(Math.sqrt(power/frames))+36)/26)+.26*attack+
    .19*bright+.23*(tempo?clip((tempo-65)/115):.45)
  const shape=Array.from(bands,v=>pct(Math.sqrt(v/total)))
  return [1,Math.round(tempo*4),pct(energy),pct(bass),pct(bright),pct(attack),detectKey(pitches),pct(confidence),...shape]
}
export function passages(samples,hz){
  const len=Math.min(samples.length,Math.round(hz*16))
  const spare=samples.length-len
  const points=spare>2*len?[.12,.5,.88]:spare>hz*5?[0,1]:[0]
  return points.map(p=>{const i=Math.round(p*spare);return samples.slice(i,i+len)})
}
