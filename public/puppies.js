// Silent image loops do not compete with the active music or media controls.
const clips={
  sunset:['/img/baile-atardecer.webp'],
  disco:['/img/baile-disco.gif'],
  brazil:['/img/baile-brasil.webp'],
  store:['/img/cachorro.gif'],
  cartoon:[0,1,2].map(i=>'/img/perrito-'+i+'.gif')
}
clips.rotate=[...clips.sunset,...clips.disco,...clips.brazil]
export const dances=[['rotate','Alternar los tres'],['sunset','Atardecer'],['disco','Disco'],['brazil','Brasil'],['store','Kiosco'],['cartoon','Dibujos']]
export const danceStyle=value=>Object.hasOwn(clips,value)?value:'rotate'
export const dancePreview=style=>clips[danceStyle(style)]
export function danceClip(index,style='rotate',frequency='always'){
  if(!Number.isInteger(index)||index<0||frequency==='off')return ''
  if(frequency==='sometimes'){
    if(index%3)return ''
    index/=3
  }
  const pool=dancePreview(style)
  return pool[index%pool.length]
}
