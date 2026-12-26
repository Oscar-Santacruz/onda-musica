// An anonymous browser gets one fixed, signed interval, shared across all tabs
// and listener links. Retain the expired marker rather than renewing it at 24h.
export const DAY=86_400_000
const cookie='__Host-musica_prueba'
const utf8=new TextEncoder()
const b64=buf=>btoa(String.fromCharCode(...new Uint8Array(buf))).replaceAll('/','_').replaceAll('+','-').replace(/=+$/,'')
const bytes=text=>Uint8Array.from(atob(text.replaceAll('_','/').replaceAll('-','+')+'='),c=>c.charCodeAt(0))
const blank={allowed:false}
const keyFor=secret=>crypto.subtle.importKey('raw',utf8.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
export async function guestPass(request,secret,issue=false,now=Date.now()){
  if(request.headers.get('oai-authenticated-user-id'))return {allowed:true}
  if(!secret||secret.length<32)return blank
  const value=(request.headers.get('Cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookie+'='))
  if(!value&&!issue)return blank
  const key=await keyFor(secret)
  const message=ts=>utf8.encode('musica-guest-1.'+ts)
  if(value){
    const pair=/^(\d{13})\.([a-zA-Z0-9_-]{43})$/.exec(value.slice(cookie.length+1))
    if(!pair)return blank
    const till=Number(pair[1])+DAY
    if(now>=till||now<Number(pair[1])||!await crypto.subtle.verify('HMAC',key,bytes(pair[2]),message(pair[1])))return blank
    return {allowed:true,remaining:till-now}
  }
  const tag=b64(await crypto.subtle.sign('HMAC',key,message(now)))
  return {allowed:true,remaining:DAY,setCookie:cookie+'='+now+'.'+tag+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=34560000'}
}
export function requiresPass(path){
  return path==='/api/plays'||path==='/api/catalog'||path==='/api/public-playlists'||path.startsWith('/api/listen/')||path.startsWith('/api/listas/')||path==='/api/jam'
}
export function expired(login){
  const safe=login.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
  return new Response(`<!doctype html><html lang="es"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="theme-color" content="#111113"><title>Iniciar sesión — Música</title>
  <link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/guest.css?v=15"></head>
  <body><main><header><img src="/icon.svg" width="40" height="40" alt="">Música</header>
  <h1>Seguí escuchando</h1><p>Terminó tu acceso de invitado de 24 horas. Iniciá sesión para volver a tu música.</p>
  <a href="${safe}" target="_top">Iniciar sesión con ChatGPT</a></main></body></html>`,{headers:{
    'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
    'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex','Content-Security-Policy':"default-src 'self'; base-uri 'none'; form-action 'self'"
  }})
}
export function gatedHTML(response,pass){
  if(!pass.remaining||response.status!==200||!response.body)return response
  return response.text().then(html=>{
    const headers=new Headers(response.headers)
    headers.delete('Content-Length')
    if(pass.setCookie)headers.append('Set-Cookie',pass.setCookie)
    const script='<script src="/guest.js?v=15" data-trial="'+pass.remaining+'" defer></script>'
    return new Response(html.replace('</head>',script+'</head>'),{headers})
  })
}
