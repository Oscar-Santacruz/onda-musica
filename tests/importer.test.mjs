import {test} from 'node:test'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import {readFile, readdir} from 'node:fs/promises'
import {createInterface} from 'node:readline'
import {Miniflare} from 'miniflare'
import {createHash} from 'node:crypto'
import {fingerprint} from '../public/library.js'

// Run the real Python importer's file traversal, grouping and serialization.
// Routes are served by the isolated Worker. Nothing is sent to the live Site.
const bridge=String.raw`
import runpy, sys, json, io, base64, urllib.error
mod=runpy.run_path('public/importar-musica.py')
class Bridge:
    def open(self,req,timeout):
        payload={'action':req.full_url.split('/api/import')[-1],'kind':req.get_header('Content-type'),
            'key':req.get_header('X-music-upload'),'body':base64.b64encode(req.data).decode('ascii')}
        print(json.dumps(payload),file=sys.__stdout__,flush=True)
        response=json.loads(sys.stdin.readline())
        if response['status'] != 200:
            raise urllib.error.HTTPError(req.full_url,response['status'],'request',{},None)
        return io.BytesIO(json.dumps(response['data']).encode())
def authorize(self,manual):
    self.opener=Bridge()
    assert self.request('/check',{'ids':[]})=={'existing':[]}
mod['Importer'].authorize=authorize
sys.stdout=io.StringIO()
sys.argv=['importar-musica.py','--origen','https://test.invalid','public/audio','public/audio/1.mp3']
for _ in range(2):
    assert mod['main']()==0
    print(sys.stdout.getvalue().splitlines()[-1],file=sys.__stdout__,flush=True)
`
const python=process.env.PYTHON||'python3'
const hasMutagen=spawnSync(python,['-c','import mutagen.mp3']).status===0
test('La PC procesa 9 MP3, envía un lote, verifica duplicados al repetir y cierra ambos permisos',
  {skip:!existsSync('public/audio/8.mp3')?'Generá los audios de prueba':hasMutagen?false:'Instalar mutagen para la prueba del importador'},
  async t=>{
    const modules=[{type:'ESModule',path:'worker/test-entry.mjs',contents:"import {musicAPI} from './music.mjs'; export default {fetch:musicAPI}"},
      ...['music','playlist-links','import','devices','jam','community'].map(name=>({type:'ESModule',path:'worker/'+name+'.mjs'}))]
    const worker=new Miniflare({modules,compatibilityDate:'2026-05-15',d1Databases:['DB'],r2Buckets:['BUCKET'],cf:false})
    t.after(()=>worker.dispose())
    const db=await worker.getD1Database('DB')
    for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())
      for(const stmt of (await readFile('drizzle/'+file,'utf8')).split('--> statement-breakpoint'))await db.prepare(stmt).run()
    const origin='https://test.invalid',account={'oai-authenticated-user-id':'owner','X-Onda':'1','Content-Type':'application/json'}
    const imports=origin+'/api/import'
    const proc=spawn(python,['-B','-c',bridge],{stdio:['pipe','pipe','inherit']})
    const exited=new Promise(resolve=>proc.on('exit',resolve))
    t.after(()=>proc.kill())
    let uploads=0,grants=0,closed=0
    const results=[],known=new Set()
    for await(const line of createInterface({input:proc.stdout})){
      const m=JSON.parse(line)
      if(!m.key){results.push(m);continue}
      const headers={'X-Onda':'1','Content-Type':m.kind,'X-Music-Upload':m.key}
      if(!known.has(m.key)){
        const digest=createHash('sha256').update(m.key).digest('hex')
        const paired=await worker.dispatchFetch(imports+'/authorize',{method:'POST',headers:account,
          body:JSON.stringify({digest,allowPrivateUpload:true})})
        assert.equal(paired.status,200)
        known.add(m.key)
        grants++
      }
      if(!m.action)uploads++
      const response=await worker.dispatchFetch(imports+m.action,{method:'POST',headers,body:Buffer.from(m.body,'base64')})
      const data=await response.json()
      if(m.action==='/finish'){
        const denied=await worker.dispatchFetch(imports+'/check',{method:'POST',headers,body:'{"ids":[]}'})
        assert.equal(denied.status,401)
        closed++
      }
      proc.stdin.write(JSON.stringify({status:response.status,data})+'\n')
    }
    assert.equal(await exited,0)
    assert.deepEqual({grants,closed,uploads},{grants:2,closed:2,uploads:1})
    assert.equal(results[0].duplicados,1)
    assert.equal(results[0].subidos,9)
    assert.equal(results[0].verificados,9)
    assert.equal(results[1].subidos,0)
    assert.equal(results[1].duplicados,10)
    const lib=await (await worker.dispatchFetch(origin+'/api/library',{headers:account})).json()
    assert.equal(lib.tracks.length,9)
    for(let i=0;i<9;i++){
      const file=await readFile('public/audio/'+i+'.mp3')
      const id=await fingerprint(new Blob([file]))
      assert.ok(lib.tracks.some(t=>t.id===id&&!t.shareId))
      const response=await worker.dispatchFetch(origin+'/api/tracks/'+id+'/audio',{headers:account})
      assert.deepEqual(Buffer.from(await response.arrayBuffer()),file)
    }
  })
