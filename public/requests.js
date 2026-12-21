import {request} from './cloud.js?v=11'
const path='/api/community/requests'
const write=(action,title,artist)=>request(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,title,artist})})
export function requestBoard({guest,signInLink,btn,ib,esc,toast,go,top,dialog,openModal,submitBar,viewing,render,visit,contribute}){
  let items=[],mine=false,more=false,offset=0,term='',serial=0,error='',pending=false
  function page(){
    const title=`<div class="page-head"><button class="text-btn" data-action="community">‹ Comunidad</button>
      <div class="head-row"><h1>Pedidos</h1>${guest?'':btn('request-new','Pedir canción','plus','','primary')}</div>
      <p>Pedí un tema o sumá tu voto. Los más pedidos aparecen primero.</p></div>`
    if(guest)return title+signInLink(false,'requests')
    return title+`<div class="feed-tools">
     <div class="tabs">${btn('request-all','Todos','','',mine?'':'active')}${btn('request-mine','Mis pedidos','','',mine?'active':'')}</div>
     <form id="request-search"><input type="search" maxlength="120" class="field" placeholder="Buscar pedidos" aria-label="Buscar pedidos" name="q" value="${esc(term)}"><button type="submit" class="text-btn">Buscar</button></form>
     ${ib('request-refresh','Actualizar pedidos','refresh','','circle')}</div>
     <div class="requests">${items.map((t,i)=>`<article>
       <div class="votes"><b>${t.votes}</b>${t.votes===1?'voto':'votos'}</div>
       <div class="req-info"><b>${esc(t.title)}</b><span>${esc(t.artist||'Sin artista indicado')}</span>
       <small class="${t.available?'on':''}">${t.available?'Disponible en Comunidad':'Pendiente'}</small></div>
       <div class="actions">${t.available?btn('request-listen','Escuchar','play',i,'primary'):btn('request-give','Aportar','upload',i)}
       ${t.mine?btn('request-remove','Retirar voto','check',i):!t.available?btn('request-vote','La quiero','plus',i,'primary'):''}</div>
       </article>`).join('')}</div>
       ${error?`<p role="alert">${esc(error)}</p>`:pending?'<p role="status">Actualizando…</p>':!items.length?'<p class="feed-notice">Sin pedidos para mostrar.</p>':''}
       <div class="actions page-controls">${offset?btn('request-prev','Anterior','left'):''}${more?btn('request-next','Siguiente','right'):''}</div>`
  }
  async function load(){
    if(guest)return
    const n=++serial
    pending=true;error=''
    if(viewing())render(true)
    try{
      const data=await request(path+'?'+new URLSearchParams({mine:mine?'1':'0',offset,q:term}))
      if(n!==serial)return
      if(offset&&!data.items.length){offset=Math.max(0,offset-40);return load()}
      items=data.items;more=data.more
    }catch(e){if(n===serial)error=e.message}
    finally{if(n===serial){pending=false;if(viewing())render(true)}}
  }
  function show(replace=false){
    mine=false;offset=0;term='';go('requests','','',replace);load()
  }
  function create(title=''){
    if(guest){openModal('join',top('Pedir canción')+'<p>Iniciá sesión para pedir música a la comunidad.</p>'+signInLink(false,'requests'));return}
    openModal('ask-song',top('Pedir canción')+`<form id="song-request">
      <label>Canción<input class="field" name="track" required maxlength="120" value="${esc(title.trim().slice(0,120))}"></label>
      <label>Artista · opcional<input class="field" name="artist" maxlength="90"></label>
      <p>La comunidad verá el título y el artista. Si el pedido ya existe, sumás un voto. Tu identidad queda privada.</p>
      <p role="alert" class="network-error"></p>${submitBar('Publicar pedido')}</form>`)
    const form=dialog.querySelector('form')
    form.onsubmit=async e=>{
      e.preventDefault();e.stopPropagation()
      const b=form.querySelector('[type=submit]')
      if(b.disabled)return
      b.disabled=true
      try{
        const result=await write('request',form.elements.track.value,form.elements.artist.value)
        if(form.isConnected){dialog.close();mine=true;offset=0;term='';go('requests');load()}
        toast(result.already?'Ya habías pedido esta canción.':'Pedido registrado.')
      }catch(err){form.querySelector('[role=alert]').textContent=err.message;b.disabled=false}
    }
  }
  async function act(action,id,b){
    if(action==='new')return create(id||'')
    if(action==='all'||action==='mine'){mine=action==='mine';offset=0;term=''}
    if(action==='find'){term=id.trim();offset=0}
    if(action==='next'||action==='prev')offset=Math.max(0,offset+(action==='next'?40:-40))
    if(['vote','remove','listen','give'].includes(action)){
      const t=items[id]
      if(!t)return
      if(action==='listen')return visit(t)
      if(action==='give')return contribute(t.title)
      b.disabled=true
      try{await write(action==='vote'?'request':'remove',t.title,t.artist)}
      catch(err){b.disabled=false;toast(err.message);return}
    }
    await load()
  }
  return {show,page,act}
}
