import template from '../shell.html?raw'
import {chatGPTSignInPath,chatGPTSignOutPath} from './chatgpt-auth'

// A stable site-specific browser namespace. Authorization always uses the trusted header.
export async function profileKey(request: Request){
  const id=request.headers.get('oai-authenticated-user-id')
  if(!id)return 'guest'
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('musica/v1/'+id))
  return Array.from(new Uint8Array(hash).slice(0,16),n=>n.toString(16).padStart(2,'0')).join('')
}
function firstName(request: Request){
  const h=request.headers
  if(!h.get('oai-authenticated-user-id')||h.get('oai-authenticated-user-full-name-encoding')!=='percent-encoded-utf-8')return ''
  try{
    const name=decodeURIComponent(h.get('oai-authenticated-user-full-name')||'').trim().split(/\s+/)[0]
    return /^[\p{L}\p{M}.-]{1,35}$/u.test(name)?name:''
  }catch{return ''}
}
export async function renderShell(request: Request){
  return template
    .replace('__ACCOUNT_NAME__',firstName(request))
    .replace('__PROFILE_KEY__',await profileKey(request))
    .replace('__SIGN_OUT__',chatGPTSignOutPath('/'))
    .replace('__ONDA_SESSION__',request.headers.get('oai-authenticated-user-id')?'member':'guest')
    .replace('__ONDA_LOGIN__',chatGPTSignInPath('/'))
    .replace('__DEVICES_LOGIN__',chatGPTSignInPath('/?dispositivos=1'))
    .replace('__ZIP_LOGIN__',chatGPTSignInPath('/?importar=zip'))
    .replace('__REQUESTS_LOGIN__',chatGPTSignInPath('/?pedidos=1'))
    .replace('__PC_LOGIN__',chatGPTSignInPath('/?importar=pc'))
    .replace('__FEED_LOGIN__',chatGPTSignInPath('/?comunidad=1'))
    .replace('__BULK_LOGIN__',chatGPTSignInPath('/?importar=lote'))
    .replace('__ONDA_YOUTUBE_LOGIN__',chatGPTSignInPath('/?playlist=youtube'))
}
