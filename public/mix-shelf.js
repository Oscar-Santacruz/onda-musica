import {icon} from './icons.js?v=24'
import {matchesText,searchWords} from './search.js?v=32'

export const safeText=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const h=safeText
const kind=type=>type==='artista'?'Artista':'Estilo'
const colour=id=>[...id].reduce((v,c)=>(v*31+c.charCodeAt(0))%7,0)
const duration=sec=>{
  const m=Math.round(sec/60)
  return m>=60?Math.floor(m/60)+' h'+(m%60?' '+m%60+' min':''):m?m+' min':''
}

export function mixShelf(){
  let groups=[],tab='estilo',term='',limit=0,layout='',scope='',pinned=[],art,active='',open=false
  const compact=()=>layout==='inline'
  const browser=()=>layout==='browser'
  function choices(){
    const words=searchWords(term)
    const found=groups.filter(g=>g.type===tab&&matchesText(g.name,words))
    if(!pinned.length)return found
    const first=new Set(pinned)
    return [...found.filter(g=>first.has(g.id)),...found.filter(g=>!first.has(g.id))]
  }
  function tile(g){
    const total=g.ids.length,time=duration(g.seconds)
    const covers=[]
    if(art&&!compact()){
      for(const t of g.songs){
        if(t.cover&&!covers.some(c=>c.cover===t.cover))covers.push(t)
        if(covers.length===4)break
      }
    }
    const face=covers.length?covers.slice(0,covers.length===4?4:1).map(t=>art(t)).join(''):icon(g.type==='estilo'?'wave':'user',26)
    return `<button type="button" class="am-item am-c${colour(g.id)}" data-am-play="${h(g.id)}" aria-label="Escuchar ${h(g.name)}, ${total} canciones"${active===g.id?' aria-current="true"':''}>
      <span class="am-art${covers.length===4?' am-collage':''}" aria-hidden="true">${face}</span>
      <span class="am-info"><b>${h(g.name)}</b><span>${total} canciones${time?' · '+time:''}</span></span>
      <span class="am-play">${icon('play',17,true)}</span>
    </button>`
  }
  function body(){
    const all=choices()
    if(!all.length)return '<p class="am-none" role="status">No hay coincidencias en esta categoría.</p>'
    return `<div class="am-grid">${all.slice(0,limit).map(tile).join('')}</div>
      ${layout!=='preview'&&all.length>limit?`<button type="button" class="am-more" data-am-more>Mostrar más (${all.length-limit})${icon('down',18)}</button>`:''}`
  }
  function buttons(){
    return ['estilo','artista'].map(t=>{
      const n=groups.filter(g=>g.type===t).length
      if(!n)return ''
      return `<button type="button" data-am-tab="${t}" aria-pressed="${tab===t}">Por ${t}<span>${n}</span></button>`
    }).join('')
  }
  function view(items,opts={}){
    groups=items
    const place=opts.layout||'preview',id=opts.scope||place
    if(scope!==id||layout!==place){
      tab=opts.tab||'estilo'
      term=''
      layout=place
      scope=id
      limit=browser()?36:6
      open=false
    }
    active=opts.active||''
    pinned=opts.pinned||[]
    art=opts.art
    if(!groups.length)return ''
    if(!groups.some(g=>g.type===tab))tab=groups[0].type
    const current=groups.find(g=>g.id===active)
    const finder=browser()||compact()&&groups.length>6
    const controls=`<div class="am-toolbar">
      <div role="group" aria-label="Agrupar playlists" class="am-tabs">${buttons()}</div>
      ${finder?`<label class="am-find">${icon('search',19)}<input type="search" aria-label="Buscar en playlists automáticas" placeholder="Buscar por ${tab}" value="${h(term)}" autocomplete="off" enterkeyhint="search"></label>`:''}
    </div><div class="am-body">${body()}</div>`
    if(compact())return `<details class="am am-inline"${open?' open':''}>
      <summary>${icon('wave',20)}<span>${current?h(kind(current.type)+' · '+current.name):'Playlists automáticas'}</span>${icon('down',18)}</summary>
      ${current?'':'<div class="am-help">Escuchá una selección de esta lista.</div>'}${controls}</details>`
    return `<section class="am am-${layout}" aria-label="Playlists automáticas">
      <div class="am-heading">${browser()?'<h1>Playlists automáticas</h1>':'<h2>Playlists automáticas</h2><button type="button" data-am-all>Ver todas'+icon('right',18)+'</button>'}</div>
      ${browser()?'<p class="am-help">Se actualizan con tu música. Las selecciones empiezan con dos canciones y excluyen los temas que marcaste en «No me gusta».</p>':''}
      ${controls}</section>`
  }
  function bind(root,choose,all){
    const host=root?.querySelector(compact()?'.am-inline':'.am-preview, .am-browser')
    if(!host)return
    const grid=host.querySelector('.am-body'),input=host.querySelector('.am-find input')
    if(compact())host.ontoggle=()=>{open=host.open}
    if(input)input.oninput=()=>{
      term=input.value
      limit=browser()?36:6
      grid.innerHTML=body()
    }
    host.onclick=e=>{
      const b=e.target.closest('button')
      if(!b||!host.contains(b))return
      if(b.hasAttribute('data-am-all'))return all?.(tab)
      if(b.hasAttribute('data-am-more')){
        const prev=limit
        limit+=browser()?36:12
        grid.innerHTML=body()
        grid.querySelectorAll('[data-am-play]')[prev]?.focus({preventScroll:true})
        return
      }
      if(b.dataset.amTab){
        tab=b.dataset.amTab
        limit=browser()?36:6
        for(const el of host.querySelectorAll('[data-am-tab]'))el.setAttribute('aria-pressed',String(el.dataset.amTab===tab))
        if(input)input.placeholder='Buscar por '+tab
        grid.innerHTML=body()
        return
      }
      const group=groups.find(g=>g.id===b.dataset.amPlay)
      if(!group)return
      if(compact()){
        open=host.open=false
        host.querySelector('summary')?.focus({preventScroll:true})
      }
      choose(group)
    }
  }
  return {view,bind}
}
