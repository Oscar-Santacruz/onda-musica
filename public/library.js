import {preflight} from './metadata.js?v=10'
import {scoped} from './account.js?v=11'
let db
const inMemory = new Map()
export async function openLibrary(){
  return new Promise(resolve=>{
    try {
      const req=indexedDB.open(scoped('onda-local'),1)
      req.onupgradeneeded=()=>{
        req.result.createObjectStore('tracks',{keyPath:'id'})
        req.result.createObjectStore('audio')
      }
      req.onsuccess=()=>{
        db=req.result
        db.onversionchange=()=>db.close()
        resolve(true)
      }
      req.onerror=req.onblocked=()=>resolve(false)
    }catch{resolve(false)}
  })
}
function transaction(stores,write,exec){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(stores,write?'readwrite':'readonly')
    tx.onabort=()=>reject(tx.error)
    tx.onerror=()=>reject(tx.error)
    const result=exec(...stores.map(n=>tx.objectStore(n)))
    tx.oncomplete=()=>resolve(result?.result)
  })
}
export const getTracks=async()=>db?transaction(['tracks'],false,s=>s.getAll()):[]
export const getAudio=async id=>inMemory.get(id)|| (db?transaction(['audio'],false,s=>s.get(id)):null)
export async function insertTrack(track,file){
  const data=file.slice(0,file.size,'audio/mpeg')
  try{
    if(!db)throw Error('Sin almacenamiento')
    await transaction(['tracks','audio'],true,(meta,audio)=>{
      meta.put(track)
      audio.put(data,track.id)
    })
  }catch{
    inMemory.set(track.id,data)
    track.temporary=true
  }
}
export async function updateTrack(track){
  if(db&&!track.temporary)await transaction(['tracks'],true,s=>s.put(track))
}
export async function deleteTrack(track){
  if(track.temporary)inMemory.delete(track.id)
  else if(db)await transaction(['tracks','audio'],true,(s,a)=>{s.delete(track.id);a.delete(track.id)})
}

const str=(b,a,n)=>String.fromCharCode(...b.subarray(a,a+n))
const int=(b,i,n,safe=false)=>{let v=0;while(n--)v=v*(safe?128:256)+(b[i++]&(safe?127:255));return v}
const bytes=async blob=>new Uint8Array(await blob.arrayBuffer())
function decode(b,e=0){
  const utf16=e===1||e===2
  let end=0
  while(end<b.length&&(b[end]||utf16&&b[end+1]))end+=utf16?2:1
  const charset=e===3?'utf-8':!utf16?'windows-1252':e===2||b[0]===254&&b[1]===255?'utf-16be':'utf-16le'
  return new TextDecoder(charset).decode(b.subarray(0,Math.min(end,1200))).replace(/\u0000/g,'').trim().slice(0,240)
}
function picture(b,old){
  let k=old?4:b.indexOf(0,1)+1
  if(k<=0||k>=b.length)return
  const kind=b[k++],wide=b[0]===1||b[0]===2
  while(k<b.length&&(b[k]||wide&&b[k+1]))k+=wide?2:1
  k+=wide?2:1
  const type=b[k]===255&&b[k+1]===216?'jpeg':str(b,k,4)==='\x89PNG'?'png':str(b,k,3)==='GIF'?'gif':str(b,k+8,4)==='WEBP'?'webp':null
  if(type&&b.length-k<12000000)return {kind,blob:new Blob([b.subarray(k)],{type:'image/'+type})}
}
const unsync=b=>b.filter((v,i)=>v||!i||b[i-1]!==255)
export function parseTag(data){
  const out={},ver=data[3],old=ver===2,flags=data[5]
  if(str(data,0,3)!=='ID3'||![2,3,4].includes(ver))return out
  let b=data.subarray(10,10+int(data,6,4,true))
  if(flags&128&&ver<4)b=unsync(b)
  let pos=flags&64&&!old?int(b,0,4,ver===4)+(ver===3?4:0):0
  const names={TIT2:'title',TT2:'title',TPE1:'artist',TP1:'artist',TALB:'album',TAL:'album',TCON:'genre',TCO:'genre',TDRC:'year',TYER:'year',TYE:'year',TBPM:'bpm',TBP:'bpm'}
  for(let count=0;count<1000&&pos+(old?6:10)<b.length;count++){
    const key=str(b,pos,old?3:4)
    if(!/^[A-Z0-9]{3,4}$/.test(key))break
    const size=int(b,pos+(old?3:4),old?3:4,ver===4)
    const format=old?0:b[pos+9]
    pos+=old?6:10
    if(!size||pos+size>b.length)break
    let body=b.subarray(pos,pos+size)
    pos+=size
    if(format&(ver===4?12:192))continue
    if(ver===4&&(format&2||flags&128))body=unsync(body)
    if(ver===4&&format&1)body=body.subarray(4)
    if(names[key])out[names[key]]=decode(body.subarray(1),body[0])
    if(key==='APIC'||key==='PIC'){
      const img=picture(body,old)
      if(img&&(!out.image||img.kind===3))out.image=img
    }
  }
  const year=Number(/^(\d{4})(?:$|[-T /])/.exec(out.year)?.[1])
  const bpm=Math.round(Number(out.bpm))
  if(year>=1000&&year<=new Date().getFullYear()+1)out.year=year
  else delete out.year
  if(bpm>=20&&bpm<=400)out.bpm=bpm
  else delete out.bpm
  return out
}
export async function tags(file){
  const h=await bytes(file.slice(0,10))
  let info={}
  if(str(h,0,3)==='ID3'){
    const len=Math.min(10+int(h,6,4,true),file.size,16*1024*1024)
    try{info=parseTag(await bytes(file.slice(0,len)))}catch{}
  }
  if(!info.title||!info.artist||!info.album||!info.year){
    const tail=await bytes(file.slice(-128))
    if(str(tail,0,3)==='TAG'){
      info.title||=decode(tail.subarray(3,33))
      info.artist||=decode(tail.subarray(33,63))
      info.album||=decode(tail.subarray(63,93))
      const year=Number(decode(tail.subarray(93,97)))
      if(year>=1000&&year<=new Date().getFullYear()+1)info.year||=year
    }
  }
  return preflight(info,file.name)
}
export async function thumbnail(image){
  if(!image)return ''
  const url=URL.createObjectURL(image.blob)
  try{
    const img=new Image()
    img.src=url
    await img.decode()
    const c=document.createElement('canvas'),size=Math.min(img.naturalWidth,img.naturalHeight)
    c.width=c.height=Math.min(size,460)
    c.getContext('2d').drawImage(img,(img.naturalWidth-size)/2,(img.naturalHeight-size)/2,size,size,0,0,c.width,c.height)
    return c.toDataURL('image/jpeg',.86)
  }catch{return ''}finally{URL.revokeObjectURL(url)}
}
export async function fingerprint(file){
  const step=192*1024
  const source=file.size<32*1024*1024?file:new Blob([file.slice(0,step),file.slice(file.size/2,file.size/2+step),file.slice(-step)])
  const buffer=await source.arrayBuffer()
  if(globalThis.crypto?.subtle){
    const hash=await crypto.subtle.digest('SHA-256',buffer)
    return 'm'+file.size+'-'+Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
  }
  let h=2166136261
  for(const b of new Uint8Array(buffer))h=Math.imul(h^b,16777619)
  return 'm'+file.size+'-'+(h>>>0)
}
function lengthOf(file){
  return new Promise((resolve,reject)=>{
    const a=new Audio(),url=URL.createObjectURL(file.slice(0,file.size,'audio/mpeg'))
    const finish=()=>{
      const d=a.duration
      clearTimeout(timer)
      a.onloadedmetadata=a.onerror=null
      a.removeAttribute('src')
      a.load()
      URL.revokeObjectURL(url)
      if(isFinite(d)&&d>0)resolve(d)
      else reject(Error('Audio no compatible'))
    }
    const timer=setTimeout(finish,12000)
    a.onloadedmetadata=a.onerror=finish
    a.preload='metadata'
    a.src=url
  })
}
export async function inspect(file,id){
  const [{title,artist,album,genre='',year,bpm,image},duration]=await Promise.all([tags(file),lengthOf(file)])
  return {id,title,artist,album,genre:genre.slice(0,60),...(year?{year}:{}),...(bpm?{bpm}:{}),duration,cover:await thumbnail(image),size:file.size,added:Date.now()}
}
