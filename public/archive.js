// @zip.js/zip.js v2.28.0, BSD-3-Clause. See vendor/zip.LICENSE.txt.
import {BlobReader,ZipReader} from './vendor/zip.js'
const MiB=1024*1024
export async function openPack(file){
  if(!file.size||file.size>512*MiB)throw Error('El ZIP debe tener hasta 512 MB.')
  const reader=new ZipReader(new BlobReader(file),{useWebWorkers:false})
  const files=[]
  let sum=0,entries=0
  const close=()=>reader.close().catch(()=>{})
  try{
    for await(const entry of reader.getEntriesGenerator()){
      if(++entries>5000)throw Error('Demasiados archivos en el ZIP.')
      const path=entry.filename.replaceAll('\\','/').split('/'),name=path.at(-1)
      if(entry.directory||entry.encrypted||entry.executable||entry.symlink||!name||name.startsWith('.')||!/\.mp3$/i.test(name)||
        path.some(p=>!p||p==='..'||p==='.'||p.includes(':')||/^(covers|__macosx)$/i.test(p)))continue
      const size=entry.uncompressedSize
      if(!Number.isSafeInteger(size)||size<128||size>80*MiB)continue
      sum+=size
      if(sum>800*MiB||files.length>=500)throw Error('Máximo de 500 MP3 y 800 MB descomprimidos por ZIP.')
      // Materialize a single file only when its upload batch needs it.
      files.push({name,size,async extract(){
        let n=0
        const pieces=[]
        await entry.getData(new WritableStream({write(chunk){
          n+=chunk.byteLength
          if(n>size)throw Error('Tamaño de archivo incorrecto.')
          pieces.push(chunk)
        }}),{checkSignature:true,useWebWorkers:false})
        if(n!==size)throw Error('Archivo incompleto.')
        return new File(pieces,name,{type:'audio/mpeg'})
      }})
    }
    if(!files.length)throw Error('Este ZIP no tiene MP3 compatibles sin contraseña.')
    return {files,sum,close}
  }catch(e){await close();if(e.message==='Unsafe filename')throw Error('El ZIP contiene una ruta insegura.');throw e}
}
