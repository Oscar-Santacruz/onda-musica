import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readdirSync,readFileSync} from 'node:fs'
import {musicAPI} from '../worker/music.mjs'
import {musicMCP} from '../worker/agents.mjs'

const origin='https://musica.test'
const owner='a',other='b'
const track=n=>'m500-'+n.toString(16).padStart(64,'0')
const first=track(1),second=track(2),last=track(112),foreign=track(113)

test('El MCP agrega 111 temas a la playlist pública del dueño sin cambiar su enlace ni duplicarlos',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  for(const name of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+name,'utf8'))
  const DB={
    prepare(query){
      const s=db.prepare(query)
      return {bind(...args){
        const run=()=>s.columns().length?{results:s.all(...args)}:{meta:s.run(...args)}
        return {first:()=>s.get(...args),all:()=>({results:s.all(...args)}),run}
      }}
    },
    batch(statements){
      db.exec('BEGIN')
      try{const results=statements.map(s=>s.run());db.exec('COMMIT');return results}
      catch(e){db.exec('ROLLBACK');throw e}
    }
  }
  const insert=db.prepare('INSERT INTO music(owner,id,object_key,title,artist,album,duration,size,added,revision,catalog_code) VALUES(?,?,?, ?,\'Grupo\',\'Disco\',60,500,1,\'r\',?)')
  for(let n=1;n<=112;n++)insert.run(owner,track(n),'a/'+n,'Pista '+n,crypto.randomUUID())
  insert.run(other,foreign,'b/1','Ajena',crypto.randomUUID())
  const env={DB,BUCKET:{}}
  async function rpc(method,params={},who=owner){
    const response=await musicMCP(new Request(origin+'/mcp',{method:'POST',headers:{'oai-authenticated-user-id':who},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}),env)
    return response.json()
  }
  const call=(name,args,who)=>
    rpc('tools/call',{name,arguments:args},who)
  const value=reply=>{assert.ok(reply.result&&!reply.result.isError,JSON.stringify(reply.error??reply.result));return reply.result.structuredContent}
  const list=async()=> {
    const response=await musicAPI(new Request(origin+'/api/public-playlists',{headers:{'oai-authenticated-user-id':other}}),env)
    assert.equal(response.status,200)
    return (await response.json()).items.find(x=>x.name==='Mata Lunes')
  }
  const made=value(await call('crear_playlist',{nombre:'Mata Lunes',canciones:[first]}))
  const initial=await list()
  assert.equal(initial.count,1)
  const update={playlist_id:made.id,canciones:Array.from({length:111},(_,i)=>track(i+2))}
  assert.equal((await call('agregar_a_playlist',update,other)).result?.isError,true)
  assert.equal((await call('agregar_a_playlist',{...update,canciones:[second,foreign]})).result?.isError,true)
  assert.equal((await list()).count,1)
  const reply=value(await call('agregar_a_playlist',update))
  assert.equal(reply.id,made.id)
  assert.equal(reply.canciones,112)
  assert.equal(reply.enlace_privado,made.enlace_privado)
  assert.equal(value(await call('agregar_a_playlist',update)).canciones,112)
  const visible=await list()
  assert.equal(visible.code,initial.code)
  assert.equal(visible.count,112)
  const items=[]
  for(const desde of [0,50,100])items.push(...value(await call('mis_playlists',{playlist_id:made.id,desde,limite:50})).items)
  assert.equal(items[0].id,first)
  assert.equal(items[1].id,second)
  assert.equal(items.at(-1).id,last)
  assert.equal(items.length,new Set(items.map(x=>x.id)).size)
})
