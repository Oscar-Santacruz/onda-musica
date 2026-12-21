// Original, procedurally drawn animated stickers. Run with node tools/perritos.mjs.
import sharp from 'sharp'
const palettes=[
  ['#f19a3d','#fff2d6','#f3752c','#4fd6d2','#693429'],
  ['#fff6de','#fffdf5','#513835','#fb779a','#49322c'],
  ['#ad632e','#ffecd6','#693b29','#b48bff','#5b392d']
]
function frame(index,f){
  const [coat,cream,ear,band,mark]=palettes[index],p=f*Math.PI*2/32
  const tilt=Math.sin(p),bounce=Math.abs(Math.cos(p)),head=tilt*(index===1?14:10)
  const step=Math.cos(p),x=7*tilt,y=-6*bounce,tail=Math.sin(2*p)
  const ink='#301f2b'
  const oval=(x,y,a,b,c,stroke=ink,w=3.6)=>`<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${c}" stroke="${stroke}" stroke-width="${w}"/>`
  const path=(d,c,s=ink,w=3.8)=>`<path d="${d}" fill="${c}" stroke="${s}" stroke-width="${w}"/>`
  const earShape=index===0?'M-38 -3 Q-45 -48 -36 -44 Q-22 -43 -11 -21Z':'M-19 -22 Q-50 -46 -52 -10 Q-58 20 -39 16 L-28 1Z'
  const earTip=index===0?path('M-37 -13 L-35 -34 L-20 -20Z','#ffbaa4','none'):''
  const ears=[-1,1].map(side=>`<g transform="scale(${side} 1) rotate(${bounce*7*side} -25 -17)">${path(earShape,ear)}${earTip}</g>`).join('')
  const legs=[-1,1].map(side=>`<g transform="translate(${side*13} 0) rotate(${side*5-17*step} 0 116)">
    ${path('M-8 113 L-8 137 Q0 144 8 137 L9 115',coat)}
    ${oval(0,139,12.2,7.8,cream)}</g>`).join('')
  const arms=[-1,1].map(side=>`<g transform="translate(${side*16} 100) rotate(${side*(-91+66*tilt*side)} 0 0)">
    ${path('M-8 -1 Q-10 14 -7 24 L7 24 Q10 9 8 0',coat)}
    ${oval(0,24,9.6,10.3,cream)}${oval(0,26,4,3.4,'#ef9c92','none')}</g>`).join('')
  const face=index===2?path('M-31 -4 H-5 Q0 -1 5 -4 H31 Q29 17 17 13 Q7 13 3 0 H-3 Q-7 13 -17 13 Q-29 13 -31 -4',ink)+path('M-21 6 L-15 0 M13 7 L19 1','none','#fff',2.3):
  [-1,1].map(side=>f===2||f===3?path(`M${side*16-4} 3 q4 -6 9 0`,'none'):oval(side*16,2,4.1,6,ink,'none')+oval(side*16-1,0,1.8,2,'white','none')).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="160" height="160" stroke-linejoin="round" stroke-linecap="round">
    <g transform="translate(${16+5*step} ${33+7*tail}) rotate(-16)">${path('M0 0 V-14 L10 -16 V-10 L1 -8',band,'#fff4d7',2)}${oval(-4,0,6,5,band,'#fff4d7',2)}</g>
    <g transform="translate(${141-5*step} ${34-6*tail})">${path('M0 -12 Q1 0 10 0 Q1 2 0 12 Q-2 2 -10 0 Q-1 -1 0 -12','#ffcf48','#fff8ce',2.3)}</g>
    <g transform="translate(${80+x} ${2+y})">
    <g transform="rotate(${tail*17} 22 115)">${path('M11 120 Q24 104 34 108 C54 115 37 91 47 91 C65 85 66 135 21 133Z',cream)}${path('M27 112 Q44 122 50 109 Q47 129 25 128Z',coat,'none')}</g>
    ${legs}
    ${path('M-15 83 C-21 101 -35 128 1 130 C35 129 23 103 15 83Z',coat)}
    ${oval(0,111,15,16,cream,'none')}
    ${arms}
    ${path('M-19 80 L-15 94 L4 104 L21 87 L19 80Z',band)}
    <g transform="translate(${tilt*4} ${58+3*Math.cos(p*2)}) rotate(${head})">
      ${ears}
      ${path('M-37 1 C-31 -45 31 -44 37 1 Q52 35 1 35 Q-51 34 -37 1Z',coat)}
      ${index===1?oval(-17,-2,15,18,mark,'none'):''}
      ${path('M-33 11 Q-28 20 -11 10 Q0 0 11 10 Q28 20 33 11 Q32 31 0 32 Q-32 31 -33 11Z',cream,'none')}
      ${path('M-40 0 C-47 -46 43 -54 40 1','none',ink,9)}
      ${path('M-40 0 C-47 -46 43 -54 40 1','none',band,4)}
      ${oval(-39,4,9,16,band)}${oval(39,4,9,16,band)}
      ${face}
      ${oval(-24,12,5.5,2.7,'#f9908c','none')}${oval(24,12,5.5,2.7,'#f9908c','none')}
      ${path('M-6 17 Q0 16 7 17 Q7 30 0 30 Q-6 30 -6 17','#ff7581',ink,2.4)}
      ${path('M-10 14 Q-6 21 0 14 Q6 21 10 14','none',ink,2.8)}
      ${path('M-5 9 Q0 7 5 9 Q4 13 0 14 Q-5 13 -5 9',ink,ink,2)}
    </g></g></svg>`
}
for(const index of [0,1,2]){
  const pages=await Promise.all(Array.from({length:32},(_,i)=>sharp(Buffer.from(frame(index,i))).ensureAlpha().raw().toBuffer()))
  const name='public/img/perrito-'+index
  await sharp(pages[0],{raw:{width:160,height:160,channels:4}}).resize(72).png().toFile(name+'.png')
  await sharp(Buffer.concat(pages),{raw:{width:160,height:160*32,channels:4,pageHeight:160}}).gif({loop:0,delay:Array(32).fill(50),colours:64,dither:0,effort:5}).toFile(name+'.gif')
  if((await sharp(name+'.gif',{animated:true}).metadata()).pages!==32)throw Error('Invalid output')
}
