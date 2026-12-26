import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readdirSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {musicAPI} from '../worker/music.mjs'
import {guestPass} from '../worker/guest.mjs'

const path='/api/community/all'
const key='ab'.repeat(32)
const digest=createHash('sha256').update(key).digest('hex')
const approval=({importCode,importExpires})=>({importCode,importExpires,rights:'own-or-authorized-v1',confirm:'all-and-current-import-v1'})
const id=n=>'m500-'+n.toString(16).padStart(64,'0')
function setup(t,publisher){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  for(const name of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+name,'utf8'))
  const DB={
    prepare(sql){
      const s=db.prepare(sql)
      return {bind(...args){
        return {first:()=>s.get(...args),all:()=>({results:s.all(...args)}),run:()=>s.columns().length?{results:s.all(...args)}:{meta:s.run(...args)}}
      }}
    },
    batch(statements){
      db.exec('BEGIN')
      try{
        const result=statements.map(s=>s.run())
        db.exec('COMMIT')
        return result
      }catch(error){db.exec('ROLLBACK');throw error}
    }
  }
  const BUCKET={put:async(_,stream)=>({size:(await new Response(stream).arrayBuffer()).byteLength}),delete(){}}
  const call=(method='GET',body,owner='a',headers={},route=path)=>musicAPI(new Request('https://test.invalid'+route,{
    method,headers:{'oai-authenticated-user-id':owner,'X-Onda':'1','Content-Type':'application/json',...headers},
    body:body instanceof Buffer?body:JSON.stringify(body)
  }),{DB,BUCKET,MUSIC_PUBLIC_OWNER:publisher})
  const grant=()=>call('POST',{digest,allowPublicUpload:true},'a',{},'/api/import/authorize')
  const upload=(i,pc=true)=>{
    db.exec('UPDATE music_import SET lease_until=0')
    const manifest=Buffer.from(JSON.stringify({tracks:[{id:id(i),size:500,title:'Test',artist:'Grupo',album:'A',duration:60}]}))
    const size=Buffer.alloc(4)
    size.writeUInt32BE(manifest.length)
    const body=Buffer.concat([size,manifest,Buffer.from([73,68,51,3]),Buffer.alloc(496)])
    return call('POST',body,'a',{'Content-Type':'application/vnd.musica.batch',...(pc?{'X-Music-Upload':key}:{})},'/api/import')
  }
  const add=db.prepare("INSERT INTO music(owner,id,object_key,title,artist,album,duration,size,added,revision) VALUES(?,?,?,'Test','Grupo','A',60,500,1,'r')")
  for(let i=0;i<90;i++)add.run('a',id(i),'file'+i)
  add.run('b',id(1),'other')
  return {call,db,grant,upload}
}
test('El aporte masivo requiere propietario y confirmación, no acepta un permiso de PC',async t=>{
  const {call}=setup(t)
  assert.equal((await call('GET',undefined,'')).status,401)
  assert.equal((await call('POST',{},'a',{'X-Music-Upload':key})).status,403)
  assert.equal((await call('POST',{},'a',{'X-Onda':''})).status,403)
  assert.equal((await call('POST',{})).status,400)
  assert.equal((await call('POST',approval({}))).status,400)
  assert.equal((await call('DELETE',undefined,'a',{'X-Music-Upload':key})).status,403)
})
test('Solo publica los privados del dueño una vez, preserva UUID existentes y no exige una PC',async t=>{
  const {call,db}=setup(t)
  const prior=crypto.randomUUID()
  db.prepare("UPDATE music SET share_id=?, shared_at=1 WHERE id=? AND owner='a'").run(prior,id(1))
  const state=await (await call()).json()
  assert.deepEqual(state,{total:90,shared:1,pending:89,importCode:null,importExpires:null,includingImport:false})
  const result=await (await call('POST',approval(state))).json()
  assert.deepEqual(result,{...state,shared:90,pending:0,added:89})
  const tracks=db.prepare("SELECT share_id,shared_at FROM music WHERE owner='a'").all()
  assert.equal(new Set(tracks.map(r=>r.share_id)).size,90)
  for(const row of tracks)assert.match(row.share_id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
  assert.equal(tracks.find(r=>r.share_id===prior).shared_at,1)
  assert.equal(db.prepare("SELECT count(share_id) n FROM music WHERE owner='b'").get().n,0)
  const revision=()=>db.prepare("SELECT revision FROM collection WHERE owner='a'").get().revision
  const first=revision()
  assert.equal((await (await call('POST',approval(state))).json()).added,0)
  assert.equal(revision(),first)
})
test('Un cambio o vencimiento del permiso deja intacta la biblioteca',async t=>{
  const {call,grant,db}=setup(t)
  const prev=await (await call()).json()
  assert.equal((await grant()).status,200)
  assert.equal((await call('POST',approval(prev))).status,409)
  const next=await (await call()).json()
  assert.equal(next.importCode,digest.slice(0,8).toUpperCase())
  assert.equal((await call('POST',{...approval(next),importExpires:next.importExpires-1})).status,409)
  db.exec('UPDATE music_import SET expires=1')
  assert.equal((await call('POST',approval(next))).status,409)
  assert.equal(db.prepare('SELECT count(share_id) n FROM music').get().n,0)
})
test('Comunidad solo destaca la importación aprobada, el catálogo publica todas las subidas',async t=>{
  globalThis.FixedLengthStream=class extends TransformStream{constructor(){super()}}
  t.after(()=>{delete globalThis.FixedLengthStream})
  const {call,db,grant,upload}=setup(t)
  await grant()
  const prev=await (await call()).json()
  assert.equal((await (await call('POST',approval(prev))).json()).includingImport,true)
  const shared=i=>db.prepare("SELECT share_id FROM music WHERE id=? AND owner='a'").get(id(i)).share_id
  assert.equal((await upload(91)).status,200)
  assert.ok(shared(91))
  assert.equal((await upload(92,false)).status,200)
  assert.equal(shared(92),null)
  const publicTracks=await (await call('GET',undefined,'',{},'/api/catalog')).json()
  assert.equal(publicTracks.tracks.length,2)
  assert.ok(publicTracks.tracks.every(t=>t.code))
  assert.equal((await call('DELETE',undefined,'a',{},'/api/community/'+shared(91))).status,200)
  await upload(91)
  assert.equal(shared(91),null)
  const stopped=await (await call('DELETE')).json()
  assert.equal(stopped.includingImport,false)
  assert.equal(stopped.shared,90)
  await upload(93)
  assert.equal(shared(93),null)
})
test('Cerrar, revocar y volver a autorizar cancelan la publicación futura',async t=>{
  const {call,grant}=setup(t)
  const read=async()=>await (await call()).json()
  for(const action of ['renew','finish','revoke']){
    await grant()
    await call('POST',approval(await read()))
    assert.equal((await read()).includingImport,true)
    if(action==='renew')await grant()
    if(action==='finish')await call('POST',{},'a',{'X-Music-Upload':key},'/api/import/finish')
    if(action==='revoke')await call('DELETE',undefined,'a',{},'/api/import/authorize')
    assert.equal((await read()).includingImport,false)
  }
})

test('El catálogo público y su pase de invitado no conceden acceso a Comunidad',async t=>{
  const {call,db}=setup(t,'a')
  const secret=crypto.randomUUID()
  const pass=await guestPass(new Request('https://test.invalid/'),secret,true)
  const headers={Cookie:pass.setCookie.split(';')[0]}
  const body=approval({importCode:null,importExpires:null})
  db.prepare("UPDATE music SET catalog_code='' WHERE owner='a' AND id=?").run(id(0))
  const catalog=async()=>await (await call('GET',undefined,'',headers,'/api/catalog')).json()
  const before=await catalog()
  assert.equal(before.tracks.length,89)
  for(const method of ['GET','POST','DELETE']){
    const data=method==='POST'?body:undefined
    assert.equal((await call(method,data,'',headers)).status,401)
    assert.equal((await call(method,data,'',{'X-Music-Upload':key})).status,403)
  }
  assert.equal((await (await call()).json()).shared,0)
  assert.equal((await (await call('POST',body)).json()).added,90)
  assert.deepEqual(await catalog(),before)
  assert.equal(db.prepare("SELECT catalog_code FROM music WHERE owner='a' AND id=?").get(id(0)).catalog_code,'')
  assert.equal(db.prepare("SELECT catalog_code FROM music WHERE owner='b'").get().catalog_code,null)
})
