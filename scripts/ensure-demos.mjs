import {existsSync, statSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {samples} from '../public/samples.js'

const root=fileURLToPath(new URL('../',import.meta.url))
const ready=()=>samples.length===9 && samples.every(({url})=>{
  const f=new URL('../public/'+url,import.meta.url)
  return existsSync(f)&&statSync(f).size>1000000
})
if(!ready()){
  const python=process.env.PYTHON||(process.platform==='win32'?'python':'python3')
  const result=spawnSync(python,['-B','tools/music.py','--missing'],{cwd:root,stdio:'inherit'})
  if(result.status!==0||!ready()){
    throw Error('Faltan las pistas de prueba. Revisá Python 3, NumPy, SciPy y FFmpeg y volvé a ejecutar npm run demo.')
  }
}
