"""Render the nine original Onda instrumentals. Python, NumPy, SciPy and ffmpeg."""
from pathlib import Path
from functools import lru_cache
from subprocess import run
import numpy as np
from scipy.signal import butter,sosfilt,fftconvolve
import json
import sys
dest=Path(__file__).resolve().parent.parent/'public'
(dest/'audio').mkdir(exist_ok=True)
songs=[
 ('Luz de neón','Norte Sur','Kilómetros',106,56,2,0,'drive'),
 ('Fuego lento','Vera Sol','Ocre',92,48,4,1,'latin'),
 ('Mar abierto','Costa Azul','Marea alta',82,40,0,2,'soul'),
 ('Órbita','Aster','Satélites',121,64,-2,3,'house'),
 ('Fuera de hora','Leo Sanz','Monocromo',78,40,5,4,'soul'),
 ('Verano eterno','Club Palma','Postales',112,56,3,5,'latin'),
 ('Entre pinos','Silvestre','La bruma',76,32,-3,6,'air'),
 ('Magnetismo','Fase Dos','Abisal',118,56,1,7,'house'),
 ('Cielo de papel','Alba Río','Nubes',86,40,-1,8,'air')]
# pitch offsets from C, bass followed by four keyboard voices
h=[(0,4,7,11,14),(2,5,9,12,16),(4,7,11,14,17),(5,9,12,16,19),(-5,5,9,11,14),(-3,4,7,11,12),(-1,5,8,11,14),(4,8,11,14,17)]
prog=[[5,3,0,4,5,3,2,4],[1,4,0,5,3,2,1,7],[3,3,0,0,1,4,0,0],[5,2,3,1,5,4,3,3],[1,4,2,5,1,4,0,7],[0,2,3,4,5,2,1,4],[3,3,5,5,2,2,1,1],[5,5,3,4,5,0,1,7],[0,0,3,3,2,5,1,4]]
S=32000
tau=2*np.pi
def ts(d): return np.arange(int(S*d))/S
def env(t,attack,release): return np.minimum(1,t/attack)*np.clip((t[-1]-t)/release,0,1)
def filt(x,hz,typ='lowpass'):return sosfilt(butter(2,hz,typ,fs=S,output='sos'),x)
def drums():
    t=ts(.57)
    k=np.sin(tau*(49*t - 2.83*np.exp(-t*41) - .15*np.exp(-t*255))) *np.exp(-t*8.7)*env(t,.001,.09)
    n=rand.normal(0,1,len(t))
    sn=filt(filt(n,1600,'highpass'),7900)*np.exp(-t*16)*.6+np.sin(tau*(178*t-.52*np.exp(-32*t)))*np.exp(-t*28)*.42
    clap=np.roll(sn,401)*.48+np.roll(sn,747)*.29+sn
    hh=filt(n,8500,'highpass')
    ch=hh*np.exp(-t*58);op=hh*np.exp(-t*14)
    return k,clap*env(t,.001,.08),ch*env(t,.0003,.05),op*env(t,.001,.1)
@lru_cache(maxsize=160)
def tone(m,kind,d):
    t=ts(d); f=440*2**((m-69)/12); p=f*t*tau
    if kind=='bass':
        y=np.sin(p)+.21*np.sin(2*p)+np.exp(-9*t)*(.16*np.sin(p*3)+.075*np.sin(p*4))
        y*=np.exp(-t*.9)*env(t,.009,.065)
    elif kind=='pad':
        y=(np.sin(p*.995)+np.sin(p*1.003)+.32*np.cos(p*1.999)+.12*np.cos(p*3.001))*.46*env(t,.45,.74)
    elif kind=='key':
        y=(np.sin(p+.39*np.sin(2.003*p)*np.exp(-4*t))+.26*np.sin(2*p+.1)*np.exp(-t*4)+.14*np.cos(3.99*p)*np.exp(-t*10))
        y*=np.exp(-1.3*t)*env(t,.006,.28)
    else:
        vib=.09*np.sin(t*31)
        y=(np.sin(p+vib)+.45*np.sin(p*1.002+vib)+.28*np.sin(p*1.998)+.16*np.sin(p*3.002)*np.exp(-t*3))*.63
        y*=np.exp(-t*(1.7 if airy else 3.1))*env(t,.019 if airy else .006,.18)
    return y.astype('f')
manifest=[]
for i,(name,artist,album,bpm,bars,trans,art,style) in enumerate(songs):
    if '--missing' in sys.argv and (dest/f'audio/{i}.mp3').exists():
        continue
    print(i,name,flush=True)
    beat=60/bpm; rand=np.random.default_rng(403+i);airy=style=='air';dance=style in ('house','drive')
    n=int((bars*4*beat+2.0)*S)
    keys=np.zeros((2,n),dtype='f'); rhythm=np.zeros((2,n),dtype='f')
    k,cl,ch,op=drums();tone.cache_clear()
    def add(x,offset,v,pan=0,to=keys):
        a=round(max(offset*beat,0)*S); b=min(n,a+len(x))
        if b<=a: return
        to[0,a:b]+=x[:b-a]*(1-pan)*v;to[1,a:b]+=x[:b-a]*(1+pan)*v
    for bar in range(bars):
        start=bar*4; part=bar%8; progression=prog[i][(bar+(4 if bars/2<=bar<bars/2+8 else 0))%8]
        root,*voicing=h[progression]
        quiet=(bars//2<=bar<bars//2+4) or bar>=bars-4
        full=bar>=4 and not quiet
        swing=.015 if dance else .054
        for j,pitch in enumerate(voicing):
            add(tone(48+pitch+trans,'pad',4*beat+.81),start,.054,.26*(-1)**j)
            patt=[(0,1), (1.5+swing,.53),(2.78,.39)] if style=='latin' else [(0,1),(2.52,.42)] if i%2==0 else [(0,1),(1.76,.49),(3.51,.3)]
            for at,gain in patt[:1 if quiet or airy else None]:
                add(tone(48+pitch+trans,'key',2.2*beat),start+at+j*.012,.089*gain,(j-1.5)*.13)
        low=36+root+trans
        if low<30: low+=12
        if style=='house': pattern=[(.48,.36), (1.47,.33),(2.49,.34),(3.5,.32)]
        elif style=='drive': pattern=[(0,.72), (1,.38),(1.5,.34),(2,.71),(3.48,.4)]
        else: pattern=[(0,1.28),(1.5+swing,.27),(2.26,.85),(3.5+swing,.29)]
        if quiet or bar<2 or airy: pattern=[(0,3.45)]
        for seq,(at,d) in enumerate(pattern):
            pitch=low+(12 if seq>0 and seq%3==1 and not airy else 0)
            add(tone(pitch,'bass',d*beat+.05),start+at,.24 if full else .145,0,rhythm)
        if (full or bar in (2,3)) and not (airy and bar<8):
            kicks=([0,1,2,3] if dance else [0,1.5+swing,2.78] if part%2==0 else [0,2,2.5+swing])
            if airy: kicks=[0,2.52]
            for at in kicks: add(k,start+at,.55 if dance else .39,0,rhythm)
            for at in [1.014,3.014]:add(cl,start+at,.32 if dance else .23,.03,rhythm)
            for j in range(8):
                if airy and j%2==0: continue
                add(op if j%4==3 and part%2 else ch,start+j/2+(swing if j%2 else 0),(.105 if j%2 else .053)*rand.uniform(.7,1.2),.19*(-1)**j,rhythm)
            if part in (3,7):
                for at in [3.25,3.75]:add(ch,start+at,.068,-.28,rhythm)
        # Interlocking hook and soft counterpoint
        if i in (0,3,7) and (full or bar<2):
            for j,u in enumerate(([0,1,2,1,3,2,1,0],[1,0,1,2,1,2,3,2],[0,3,1,2,0,3,1,2])[i%3]):
                add(tone(60+voicing[u]+trans,'key',beat*.57),start+j*.5,.072 if j%2 else .052,.34*(-1)**j)
        if (part!=7 or bar<8) and bar<bars-2:
            line=[[2,3,1,2],[3,2,1,0],[0,2,1,3],[1,0,2,1],[2,2,3,1],[3,1,0,1]][(part+i+bar//16)%6]
            times=([.52,1.25,2,3.51],[0,.75,1.5,2.75],[0,1.5,2.52,3.0])[i%3]
            for j,u in enumerate(line[:(2 if airy or quiet else 4) if part%2==0 else 2]):
                add(tone(60+trans+voicing[u],'lead',1.85 if airy else .93),start+times[j],.108 if airy else .105,.08)
    for c in range(2):
        space=ts(1.8)
        ir=filt(rand.normal(0,1,len(space)),4800)*np.exp(-space*4)*env(space,.03,.25)
        ir/=np.linalg.norm(ir)
        wet=fftconvolve(keys[c],ir.astype('f'))[:n]
        keys[c]+=.19*wet
        for delay,g in [(.75,.2),(1.5,.092)]:
            index=int(beat*delay*S)+c*187
            keys[c,index:]+=g*keys[1-c,:-index]
    if dance:
        duck=(1-.31*np.exp(-np.mod(np.arange(n)/S,beat)*11)).astype('f')
        keys*=duck
    audio=keys+rhythm
    audio=np.tanh(audio*1.42)*.89
    audio[:,:S//10]*=np.linspace(0,1,S//10)
    audio[:,-4*S:]*=np.linspace(1,0,4*S)
    path=dest/f'audio/{i}.mp3'
    run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ar',str(S),'-ac','2','-i','pipe:0','-c:a','libmp3lame','-b:a','96k','-id3v2_version','3','-metadata','title='+name,'-metadata','artist='+artist,'-metadata','album='+album,str(path)],input=audio.T.astype('<f').tobytes(),check=True)
    manifest.append(dict(id='o'+str(i),title=name,artist=artist,album=album,duration=n/S,cover=f'img/art{art}.webp',url=f'audio/{i}.mp3',demo=True))
if '--missing' not in sys.argv:
    (dest/'samples.js').write_text('export const samples = '+json.dumps(manifest,indent=2,ensure_ascii=False)+';\n',encoding='utf-8')
