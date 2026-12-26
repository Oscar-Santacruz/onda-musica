// Desarrollo local sin credenciales de servicios externos.
import {randomUUID} from 'node:crypto'
import {existsSync, writeFileSync, mkdirSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {projectRoot} from './sites-env.mjs'
import {demoLists} from '../public/demo-lists.js'

if (!existsSync('node_modules/wrangler/bin/wrangler.js')) {
  console.error('Primero ejecutá npm ci en esta carpeta.')
  process.exit(1)
}
const cfg = resolve(projectRoot, '.sites-runtime/musica-d1.json')
const state = resolve(projectRoot, '.wrangler/state')
mkdirSync('.sites-runtime',{recursive:true})
writeFileSync(cfg,JSON.stringify({
  name:'musica-local',compatibility_date:'2026-05-15',
  d1_databases:[{
    binding:'DB', database_name:'site-creator-d1',
    database_id:'00000000-0000-4000-8000-000000000000',migrations_dir:'../drizzle'
  }]
}))
const cli = resolve('node_modules/wrangler/bin/wrangler.js')
function local(...args) {
  const p=spawnSync(process.execPath,[cli,'d1',...args,'--config',cfg,'--local','--persist-to',state],
    {cwd:projectRoot,stdio:['ignore','pipe','pipe'],encoding:'utf8',env:{...process.env,CI:'true',WRANGLER_SEND_METRICS:'false'}})
  if (p.error) throw p.error
  if (p.status!==0) {
    console.error(p.stderr,p.stdout)
    throw Error('Falló el paso local de D1.')
  }
  return p.stdout
}
await import("./ensure-demos.mjs")
local('migrations','apply','DB')
const lists=demoLists.map(({name,ids},i)=>({name,ids,id:'p'+(1780000000000+i)}))
const quote=v=>"'"+v.replaceAll("'","''")+"'"
const owner="'musica-demo-local'"
const data=quote(JSON.stringify({favs:[],dislikes:[],lists}))
const seed=[
  'INSERT OR IGNORE INTO collection(owner,revision,data,playlists_indexed) VALUES ('+owner+",'demo-1',"+data+',1)',
  ...lists.map(({id})=>'INSERT OR IGNORE INTO playlist_links(owner,list_id,code,listed) VALUES ('+owner+','+quote(id)+','+quote(randomUUID())+',1)')
]
local('execute','DB','--command',seed.join(';')+';')
const check=JSON.parse(local('execute','DB','--json','--command','SELECT count(*) AS total FROM playlist_links WHERE owner='+owner+' AND listed=1'))
if (check[0].results[0].total < lists.length) throw Error('No se pudieron preparar las playlists de ejemplo.')
if (!existsSync('.dev.vars')) writeFileSync('.dev.vars','MUSIC_GUEST_SECRET='+randomUUID()+'\n',{flag:'wx',mode:0o600})
console.log('Listas locales preparadas · '+lists.map(l=>l.name).join(' / '))
if (!process.argv.includes('--preparar')) {
  process.argv=[process.execPath,resolve('scripts/run-framework.mjs'),'dev','--hostname','localhost']
  await import('./run-framework.mjs')
}
