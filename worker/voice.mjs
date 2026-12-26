import {boundedBody} from './radio.mjs'

// Fixed destinations and scripts. No client-supplied text, credentials or audio URLs.
const service='https://api.elevenlabs.io'
const common={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const json=(body,status=200)=>Response.json(body,{status,headers:common})
const fail=(error,status=502)=>json({error},status)
const voiceID=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{10,64}$/.test(v)
const label=(s,n)=>String(s||'').replace(/[\x00-\x1f\x7f<>[\]{}]/g,' ').replace(/\s+/g,' ').trim().slice(0,n)
const example='Estás escuchando Música. Soy tu DJ. Subí el volumen, que empieza la sesión.'
const LIMIT=40
export function voiceMode(req,env){
  const owner=env.MUSIC_PUBLIC_OWNER
  if(!owner||owner!==req.headers.get('oai-authenticated-user-id'))return 'local'
  return env.ELEVENLABS_API_KEY?.trim()?'ready':'setup'
}
async function problem(response,listing){
  const status=response.status
  if(status>=300&&status<400)return fail('Se bloqueó una redirección de ElevenLabs.')
  const detail=(await response.json().catch(()=>null))?.detail
  if(detail?.status==='quota_exceeded'||status===402)return fail('Se agotaron los créditos de ElevenLabs.')
  if(detail?.status==='missing_permissions'||status===403)return fail(listing?'La clave necesita permiso de lectura de voces.':'La clave necesita permiso de síntesis de voz.')
  if(status===401)return fail('ElevenLabs rechazó la clave del sitio.')
  if(status===429)return fail('ElevenLabs está limitando los pedidos. Probá más tarde.')
  if([400,404,422].includes(status)&&!listing)return fail('Esa voz no está disponible para este modelo. Elegí otra.')
  return fail('ElevenLabs no pudo completar el pedido.')
}
async function script(db,owner,id){
  if(typeof id!=='string')return
  const song=/^m\d{1,10}-[0-9a-f]{1,64}$/.test(id)
    ?await db.prepare('SELECT title,artist FROM music WHERE owner=? AND id=?').bind(owner,id).first()
    :/^a-[a-f0-9-]{36}$/.test(id)
      ?await db.prepare("SELECT title,artist FROM music WHERE catalog_code=? AND catalog_code<>''").bind(id.slice(2)).first()
      :null
  const title=label(song?.title,62),artist=label(song?.artist,42).replace(/\s*\/\s*/g,' y ')
  if(!title)return
  const credit=artist?' de '+artist.slice(0,48):''
  const intros=['Ahora suena ','Seguimos con ','En Música, escuchás ','Subimos el volumen con ']
  return intros[parseInt(id.slice(-1),16)%intros.length]+title+credit+'.'
}
async function reserve(db,owner,listing,now){
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Asuncion'}).format(now)
  return db.prepare(`INSERT INTO voice_usage(owner,action,day,attempts,last_request) VALUES(?,?,?,1,?)
    ON CONFLICT(owner,action) DO UPDATE SET attempts=CASE WHEN voice_usage.day=excluded.day THEN voice_usage.attempts+1 ELSE 1 END,
    day=excluded.day,last_request=excluded.last_request
    WHERE voice_usage.last_request<=? AND (voice_usage.day<>excluded.day OR voice_usage.attempts<?)
    RETURNING attempts`).bind(owner,listing?'voices':'speech',day,now,now-2000,listing?80:LIMIT).first()
}
export async function djVoice(req,env,send=fetch,now=Date.now()){
  const mode=voiceMode(req,env)
  if(mode==='local')return fail('Solo el titular puede usar esta voz.',403)
  if(req.method!=='POST')return fail('Método no admitido.',405)
  if(req.headers.get('X-Onda')!=='1'||req.headers.has('X-Music-Upload')||req.headers.get('Sec-Fetch-Site')==='cross-site'||
    req.headers.get('Origin')!==new URL(req.url).origin)return fail('Solicitud no admitida.',403)
  if(mode!=='ready')return fail('Falta configurar ELEVENLABS_API_KEY en Música.',503)
  const input=await boundedBody(req,2048).catch(()=>null)
  const action=input?.action,listing=action==='voices'
  const keys=listing?['action','next']:action==='preview'?['action','voice']:['action','voice','id']
  if(!['voices','preview','track'].includes(action)||Object.keys(input).some(k=>!keys.includes(k))||
    (!listing&&!voiceID(input.voice))||(listing&&input.next!=null&&(typeof input.next!=='string'||input.next.length>1000)))
    return fail('Revisá la voz elegida.',400)
  try{
    const owner=env.MUSIC_PUBLIC_OWNER
    const text=listing?'':action==='preview'?example:await script(env.DB,owner,input.id)
    if(!listing&&!text)return fail('La canción no figura en tu cuenta ni en el catálogo.',409)
    const quota=await reserve(env.DB,owner,listing,now)
    if(!quota)return fail(listing?'Esperá antes de volver a cargar las voces.':'Esperá dos segundos entre pedidos. El límite de voz es de 40 por día.',429)
    const opts={redirect:'manual',signal:AbortSignal.timeout(10000),headers:{'xi-api-key':env.ELEVENLABS_API_KEY.trim()}}
    if(listing){
      const url=new URL(service+'/v2/voices')
      url.searchParams.set('page_size','100')
      url.searchParams.set('include_total_count','false')
      if(input.next)url.searchParams.set('next_page_token',input.next)
      const r=await send(url.toString(),opts)
      if(!r.ok)return await problem(r,true)
      const out=await r.json()
      if(!Array.isArray(out.voices))return fail('ElevenLabs no devolvió la lista de voces.')
      const voices=out.voices.filter(v=>voiceID(v?.voice_id)).map(v=>({
        id:v.voice_id,name:label(v.name,58)||'Voz de ElevenLabs',
        spanish:/^(es\b|spanish|español)/i.test(v.labels?.language)||!!v.verified_languages?.some(l=>l.language==='es')
      })).sort((a,b)=>Number(b.spanish)-Number(a.spanish)||a.name.localeCompare(b.name,'es'))
      return json({voices,next:out.has_more&&typeof out.next_page_token==='string'?out.next_page_token:''})
    }
    const r=await send(service+'/v1/text-to-speech/'+input.voice+'?output_format=mp3_44100_128',{
      ...opts,method:'POST',headers:{...opts.headers,'Content-Type':'application/json',Accept:'audio/mpeg'},
      body:JSON.stringify({text,model_id:'eleven_flash_v2_5',language_code:'es'})
    })
    if(!r.ok)return await problem(r,false)
    if(!r.body||!/^audio\/(mpeg|mp3)\b/i.test(r.headers.get('Content-Type')||''))return fail('ElevenLabs no devolvió audio MP3.')
    return new Response(r.body,{headers:{...common,'Content-Type':'audio/mpeg','X-Voice-Remaining':String(LIMIT-quota.attempts)}})
  }catch(e){
    if(['TimeoutError','AbortError'].includes(e?.name))return fail('ElevenLabs tardó más de diez segundos.',504)
    return fail('No se pudo conectar con ElevenLabs.')
  }
}
