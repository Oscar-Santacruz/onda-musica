import {readFile} from 'node:fs/promises'
import {build,transform} from 'esbuild'

// Keep the JS entry points next to the existing public assets. This preserves
// relative URLs, the separate offline player and the on-demand ZIP reader.
export async function playerAssets(){
  const shell=await readFile('shell.html','utf8')
  const styles=Array.from(shell.matchAll(/<link rel="stylesheet" href="([a-z-]+\.css)\?/g),m=>m[1])
  if(!styles.length)throw Error('Sin estilos para Música')
  const css=await Promise.all(styles.map(file=>readFile('public/'+file,'utf8')))
  const result={'music-app.css':(await transform(css.join('\n'),{loader:'css',minify:true,target:'es2020'})).code}
  for(const name of ['app','listen']){
    const bundle=await build({
      entryPoints:['public/'+name+'.js'],platform:'browser',format:'esm',target:'es2020',
      bundle:true,write:false,minify:true,charset:'utf8',legalComments:'eof',
      // The sound scanner uses the same in-memory library as the main player.
      // Only the standalone importer has to remain external.
      plugins:[{name:'music-archive',setup(b){
        b.onResolve({filter:/^\.\/archive\.js\?/},args=>({path:args.path,external:true}))
      }}]
    })
    result['music-'+name+'.js']=bundle.outputFiles[0].contents
  }
  return result
}

export function musicAssets(){
  return {
    name:'music-assets',apply:'build',
    applyToEnvironment:env=>env.name==='client',
    async generateBundle(){
      for(const [fileName,source] of Object.entries(await playerAssets()))
        this.emitFile({type:'asset',fileName,source})
    }
  }
}
