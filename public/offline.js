// No catalogue or account requests here. The only audio source is IndexedDB.
const main=document.querySelector('main'),audio=document.querySelector('audio')
const locked=msg=>{
  audio.pause();audio.removeAttribute('src');audio.load()
  main.className='offline-empty'
  main.innerHTML='<h1>Música</h1><p></p><a href="/">Volver a intentar</a>'
  main.querySelector('p').textContent=msg
}
async function boot(){
  const profile=localStorage.getItem('music-current-session')
  const valid=()=>/^[a-f0-9]{32}$/.test(profile)&&profile===localStorage.getItem('music-current-session')&&profile===localStorage.getItem('musica-offline-ready')
  if(!valid())return locked('Conectate e iniciá sesión para preparar tus MP3 en este dispositivo.')
  document.body.dataset.profile=profile
  const check=()=>{if(!valid())location.replace('/')}
  for(const event of ['storage','pageshow','focus'])addEventListener(event,check)
  const [library,{Player},{playbackFocus},{openPortable},{scoped}]=await Promise.all([
    import('./library.js?v=25'),import('./player.js?v=31'),import('./playback-focus.js?v=14'),
    import('./portable.js?v=18'),import('./account.js?v=11')])
  if(!await library.openLibrary())throw Error()
  const tracks=(await library.getTracks()).filter(t=>!t.temporary&&/^m\d+-[a-f0-9]+$/.test(t.id))
    .sort((a,b)=>b.added-a.added).map(t=>({...t,url:undefined,cover:t.cover?.startsWith('data:image/jpeg;')?t.cover:''}))
  if(!valid()||!tracks.length)return locked('Todavía no hay MP3 guardados aquí. Conectate para descargar canciones propias.')
  const songs=new Map(tracks.map(t=>[t.id,t])),ids=[...songs.keys()]
  let prefs={},ui
  try{prefs=JSON.parse(localStorage.getItem(scoped('onda-library')))||{}}catch{}
  const focus=playbackFocus(()=>p.pause())
  const p=new Player(audio,id=>songs.get(id),(type,value)=>{
    if(type==='error')ui?.message(value)
    else ui?.refresh(type==='progress')
  },focus,'onda-offline-player')
  p.dislikes=()=>prefs.dislikes||[]
  p.restore(ids)
  const choices=()=>[{title:'Guardadas',glyph:'download',ids},{title:'Favoritos',glyph:'heart',ids:prefs.favs||[]},
    ...(prefs.lists||[]).map(l=>({title:l.name,ids:l.ids}))].map(l=>({...l,ids:l.ids.filter(id=>songs.has(id)&&!p.dislikes().includes(id))}))
  ui=openPortable(main,{mode:new URL(location.href).searchParams.get('reloj')==='1'?'reloj':'auto',
    offline:true,current:()=>p,exit:()=>location.assign('/'),next:()=>p.next(),choices})
}
boot().catch(()=>locked('No se pudo abrir el almacenamiento local. Revisá el espacio del dispositivo.'))
