// Guest imports from previous versions stay in the browser's original, local library.
// A signed-in account never adopts another profile's queue, metadata, uploads or pending writes.
export const profile=globalThis.document?.body?.dataset?.profile||'guest'
export const scoped=k=>profile==='guest'?k:k+'@'+profile
export const profileHeader=()=>globalThis.document?.body?.dataset?.profile?{'X-Music-Profile':profile}:{}
export function accountLink(path,returnTo){
  const login=new URL(path,location.origin)
  login.searchParams.set('return_to',returnTo)
  return login.pathname+login.search
}
export function watchSession(){
  const key='music-current-session'
  try{
    if(localStorage.getItem(key)!==profile)localStorage.setItem(key,profile)
    const check=()=>{const p=localStorage.getItem(key);if(p&&p!==profile)location.reload()}
    addEventListener('storage',e=>{if(e.key===key)check()})
    addEventListener('pageshow',e=>{if(e.persisted)check()})
  }catch{}
}
