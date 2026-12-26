// Anonymous pages only. Recheck with the server on expiry, including BFCache.
;(()=>{
  const budget=Number(document.currentScript.dataset.trial)
  const since=performance.now(),wall=Date.now()
  let timer,leaving=false
  function check(){
    clearTimeout(timer)
    if(leaving)return
    const left=budget-Math.max(performance.now()-since,Date.now()-wall)
    if(left<=0){
      leaving=true
      document.querySelectorAll('audio,video').forEach(a=>a.pause())
      document.querySelectorAll('iframe').forEach(f=>f.remove())
      window.speechSynthesis?.cancel()
      window.dispatchEvent(new Event('musica-trial-expired'))
      location.reload()
      return
    }
    const minutes=Math.ceil(left/60000)
    const label='Invitado · '+Math.floor(minutes/60)+' h '+minutes%60+' min restantes'
    document.querySelectorAll('[data-trial-clock]').forEach(e=>e.textContent=label)
    const login=document.querySelector('#enter-chatgpt')
    if(login)login.title=label
    timer=setTimeout(check,Math.min(60000,left))
  }
  document.addEventListener('visibilitychange',check)
  window.addEventListener('pageshow',check)
  window.addEventListener('focus',check)
  window.addEventListener('musica-trial-status',check)
  check()
})()
