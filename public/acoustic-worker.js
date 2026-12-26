import {extractSound} from './acoustic-engine.js?v=26'
self.onmessage=({data})=>{
  try{self.postMessage({sound:extractSound(data.parts,data.hz)})}
  catch{self.postMessage({error:'Sin señal suficiente'})}
}
