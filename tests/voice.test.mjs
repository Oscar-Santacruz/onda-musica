import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {djVoice,voiceMode} from '../worker/voice.mjs'
import {djNarrator} from '../public/dj-voice.js'
import {curate} from '../public/curator.js'

const origin='https://test.example',owner='owner',key='fake-worker-secret',voice='voice123456789012345'
const id='m170-abc',code=crypto.randomUUID(),other='m220-bcd'
const line={action:'track',voice,id},preview={action:'preview',voice},list={action:'voices'}
const req=(body=line,who=owner,extra={})=>new Request(origin+'/api/radio/voice',{method:'POST',
  headers:{Origin:origin,'X-Onda':'1','oai-authenticated-user-id':who,'Content-Type':'application/json',...extra},
  body:JSON.stringify(body)})
const now=Date.parse('2026-12-21T16:00:00Z')
const mp3=()=>new Response('audio',{headers:{'Content-Type':'audio/mpeg','X-Voice-Remaining':'39','set-cookie':'never'}})
function setup(t){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  for(const f of readdirSync('drizzle').filter(s=>s.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+f,'utf8'))
  const add=db.prepare("INSERT INTO music(owner,id,object_key,title,artist,album,duration,size,added,revision,catalog_code) VALUES (?,?,'key',?,?,'album',120,125,1,'revision',?)")
  add.run(owner,id,'Bandoleros','Don Omar/Tego Calderón',null)
  add.run('another',other,'Confidencial','Privado',null)
  add.run('another','m220-bee','Tema público','Músico',code)
  return {db,MUSIC_PUBLIC_OWNER:owner,ELEVENLABS_API_KEY:key,DB:{prepare(sql){
    const stmt=db.prepare(sql)
    return {bind(...args){return {first:()=>stmt.get(...args)}}}
  }}}
}
test('La API de voz es solo del titular y no admite URL, texto libre, pistas privadas de terceros ni peticiones cruzadas',async t=>{
  const env=setup(t)
  let calls=0
  const send=()=>{calls++;return mp3()}
  assert.equal(voiceMode(req(),env),'ready')
  assert.equal(voiceMode(req(),{MUSIC_PUBLIC_OWNER:owner,OPENAI_API_KEY:key}),'setup')
  assert.equal(voiceMode(req(line,'other'),env),'local')
  for(const r of [req(line,''),req(line,'other'),req(line,owner,{Origin:'https://another.test'}),req(line,owner,{'X-Music-Upload':'1'}),req(line,owner,{'X-Onda':'0'})]){
    assert.equal((await djVoice(r,env,send,now)).status,403)
  }
  for(const body of [{...line,text:'x'},{...line,voice:'../../track'},{...preview,id},{action:'url'},{...line,id:other},
    {action:'voices',next:'x'.repeat(3000)},{...list,url:'https://example.org'}]){
    assert.ok([400,409].includes((await djVoice(req(body),env,send,now)).status))
  }
  assert.equal((await djVoice(req(),{...env,ELEVENLABS_API_KEY:''},send,now)).status,503)
  assert.equal(calls,0)
})
test('El servidor arma la frase en español con metadatos de la base y solo devuelve el MP3',async t=>{
  const env=setup(t)
  for(const [n,payload,pattern] of [[0,line,/Bandoleros de Don Omar y Tego Calderón/],[1,{...line,id:'a-'+code},/Tema público/],[2,preview,/Soy tu DJ/]]){
    const r=await djVoice(req(payload),env,(url,options)=>{
      assert.equal(url,'https://api.elevenlabs.io/v1/text-to-speech/'+voice+'?output_format=mp3_44100_128')
      assert.equal(options.redirect,'manual')
      assert.equal(options.headers['xi-api-key'],key)
      const out=JSON.parse(options.body)
      assert.deepEqual(Object.keys(out).sort(),['language_code','model_id','text'])
      assert.equal(out.language_code,'es')
      assert.match(out.text,pattern)
      assert.doesNotMatch(out.text,/m170|fake-worker|owner|revision|cookie/)
      return mp3()
    },now+n*2100)
    assert.equal(r.status,200)
    assert.equal(r.headers.get('set-cookie'),null)
    assert.equal(r.headers.get('X-Voice-Remaining'),String(39-n))
    assert.equal(await r.text(),'audio')
  }
})
test('ElevenLabs muestra solo los datos mínimos de las voces y prioriza el español',async t=>{
  const env=setup(t)
  const r=await djVoice(req(list),env,()=>Response.json({voices:[
    {voice_id:voice,name:'Alan',email:'hidden'},{voice_id:voice+'2',name:'Sol',verified_languages:[{language:'es'}]},
    {voice_id:'../unsafe',name:'No'}],next_page_token:'abc',has_more:true}),now)
  assert.deepEqual(await r.json(),{voices:[{id:voice+'2',name:'Sol',spanish:true},{id:voice,name:'Alan',spanish:false}],next:'abc'})
  assert.equal((await djVoice(req(),env,mp3,now)).status,200)
})
test('Bloquea redirecciones, cuota y audio inválido sin revelar respuestas del proveedor',async t=>{
  const env=setup(t)
  let stamp=now
  for(const [status,detail,pattern] of [[302,'',/redirección/],[401,'',/clave/],[401,'quota_exceeded',/créditos/],[403,'missing_permissions',/permiso/],[200,'',/MP3/]]){
    const r=await djVoice(req(),env,()=>Response.json({detail:{status:detail,message:key}},{status}),stamp+=2100)
    assert.equal(r.status,502)
    const msg=(await r.json()).error
    assert.match(msg,pattern);assert.equal(msg.includes(key),false)
  }
})
test('Cupo de voz diario independiente y atómico, con horario de Paraguay',async t=>{
  const env=setup(t)
  const run=stamp=>djVoice(req(preview),env,mp3,stamp)
  assert.equal((await run(now)).status,200)
  assert.equal((await run(now+1000)).status,429)
  for(let i=1;i<40;i++)assert.equal((await run(now+2100*i)).status,200)
  assert.equal((await run(Date.parse('2026-12-22T02:59:57Z'))).status,429)
  assert.equal((await run(Date.parse('2026-12-22T03:00:00Z'))).status,200)
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM radio_usage').get().n,0)
})
test('Reguetón 2000 entiende la variante regeaton y prioriza clásicos sobre ediciones nuevas',()=>{
  const tracks=[['otro','Remix 2023','DJ'],['classic','Bandoleros','Don Omar/Tego Calderón'],['modern','Perreo urbano','Grupo']]
    .map(([id,title,artist])=>({id,title,artist,duration:240,category:'Urbano latino'}))
  for(const q of ['reguetón 2000','dame regeaton 2000','reggaeton 2000']){
    const result=curate(tracks,{prompt:q,random:()=>0,limit:1})
    assert.equal(result.tracks[0].id,'classic')
  }
})
test('La época corresponde al tema original. No completar con temas actuales del mismo artista ni agregar remixes cuando se excluyen',()=>{
  const library=[['a','POKITO','Daddy Yankee'],['b','Bandoleros','Don Omar/Tego Calderón'],
    ['c','No Me Dejes Solo - Seeing Double Remix','Daddy Yankee Ft. Wisin & Yandel'],
    ['d','Lo Que Pasó, Pasó - Olix Afro Remix','Daddy Yankee'],['e','Salió El Sol - Remix','Don Omar'],
    ['f','Reggaeton Latino - Afro House Remix','Don Omar'],['g','Conteo - remix','Don Omar'],
    ['h','El tema de otro artista','Grupo'],['i','Otro artista 2008','Un músico']].map(([id,title,artist])=>({id,title,artist,duration:170,genre:'Urbano latino'}))
  const select=prompt=>curate(library,{prompt,random:()=>0}).tracks.map(t=>t.id).sort()
  assert.deepEqual(select('Reguetón de 2000 a 2009. Incluí remixes de clásicos y alterná artistas. Sin afro house.'),['b','c','d','e','g','i'])
  assert.deepEqual(select('dame regeaton 2000 sin remixes modernos'),['b','i'])
  assert.deepEqual(select('reggaeton 2000 solo originales'),['b','i'])
})
function rig(t){
  const p={volume:.8,audio:{volume:.8},playing:true,id},calls=[],played=[],spoken=[]
  const track={id,cloud:true,title:'Canción',artist:'Banda'}
  const globals={fetch:async(url,opts)=>{
    const body=JSON.parse(opts.body)
    calls.push(body)
    if(body.action==='voices')return Response.json({voices:[{id:voice,name:'Ana',spanish:true}],next:''})
    return mp3()
  },AudioContext:class{
    state='running'
    createBufferSource(){return {start(){played.push(this)},stop(){this.stopped=true},connect(){},disconnect(){}}}
    createGain(){return {gain:{value:0},connect(){},disconnect(){}}}
    async decodeAudioData(){return {}}
  },speechSynthesis:{getVoices:()=>[{lang:'es-PY',localService:true}],speak:l=>spoken.push(l),cancel(){}},
  SpeechSynthesisUtterance:class{constructor(text){this.text=text}}}
  for(const [k,v] of Object.entries(globals)){const old=globalThis[k];globalThis[k]=v;t.after(()=>{globalThis[k]=old})}
  const opts={output:()=>p,root:()=>null,toast:()=>{},icon:()=>'',esc:String}
  const dj=djNarrator({...opts,access:'ready'})
  t.after(()=>dj.silence())
  return {p,dj,calls,track,played,spoken,opts}
}
test('Inicio voluntario y vista previa. Reutiliza audio, ignora repetición de playing y restaura el volumen al pausar',async t=>{
  const {dj,calls,p,track,played,opts}=rig(t)
  assert.doesNotMatch(djNarrator({...opts,access:'local'}).html(),/ElevenLabs/)
  const setup=djNarrator({...opts,access:'setup'})
  setup.action('voice-setup')
  assert.match(setup.html(),/ELEVENLABS_API_KEY/)
  await dj.play(track)
  assert.equal(calls.length,0)
  await dj.action('voice-mode','eleven')
  await dj.action('voice-test')
  assert.deepEqual(calls,[{action:'voices',next:''},preview])
  assert.equal(p.audio.volume,.15)
  played[0].onended()
  assert.equal(p.audio.volume,.8)
  await dj.action('voice-test')
  assert.equal(calls.length,2)
  await dj.play(track)
  await dj.play(track)
  assert.equal(played[1].stopped,true)
  assert.equal(calls.length,3)
  assert.deepEqual(calls[2],line)
  p.playing=false;dj.update('controls')
  assert.equal(played[2].stopped,true)
  assert.equal(p.audio.volume,.8)
  p.playing=true;p.remote=true
  await dj.play({...track,id:'m125-bbb'})
  assert.equal(calls.length,3)
})
test('Cancelar una generación pendiente evita que el audio aparezca después de saltar de tema',async t=>{
  const {dj,played,p,track}=rig(t)
  await dj.action('voice-mode','eleven')
  let resolve
  globalThis.fetch=()=>new Promise(r=>{resolve=r})
  const promise=dj.play(track)
  p.id='another';dj.update('track')
  resolve(mp3());await promise
  assert.equal(played.length,0)
  assert.equal(p.audio.volume,.8)
})
test('Un error de ElevenLabs permite seguir en el dispositivo sin reintentos de pago y respeta el volumen manual',async t=>{
  const {dj,spoken,p,track}=rig(t)
  await dj.action('voice-mode','eleven')
  let tries=0
  globalThis.fetch=async()=>{tries++;return Response.json({error:'Sin cuota'},{status:502})}
  await dj.play(track)
  assert.equal(spoken.length,1)
  p.audio.volume=p.volume=.65;dj.update('volume')
  assert.equal(p.audio.volume,.65)
  p.id='m225-aaa'
  await dj.play({...track,id:p.id})
  assert.equal(tries,1)
  assert.equal(spoken.length,2)
})
