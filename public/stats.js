import {enabled,setEnabled} from './meter.js?v=19'
const fmt=new Intl.NumberFormat('es-PY')
const num=n=>fmt.format(n||0)
const pct=(n,d)=>d?Math.round(n*100/d)+' %':'—'
const duration=n=>n>=3600?num(Math.floor(n/3600))+' h '+Math.floor(n%3600/60)+' min':n>=60?num(Math.floor(n/60))+' min':num(n)+' s'
const size=n=>n>=1e9?(n/1e9).toFixed(1).replace('.',',')+' GB':num(Math.round(n/1e6))+' MB'
const names={phone:'Celular',tablet:'Pantalla táctil',computer:'Computadora',auto:'Modo auto',watch:'Modo reloj',
  stream:'En línea',local:'Copia guardada',radio:'Radio',dj:'DJ',jam:'Jam',taste:'Hecho para vos',search:'Búsqueda',playlist:'Playlist',
  home:'Inicio',community:'Comunidad',shared:'Enlace de playlist',catalog:'Catálogo',direct:'Enlace de canción',favorites:'Favoritos',
  library:'Biblioteca',other:'Otra vista',0:'Invitados',1:'Con cuenta'}
const day=s=>s.slice(8)+'/'+s.slice(5,7)
export function rowsCSV(data){
  const quote=v=>{
    let s=String(v??'').replace(/[\r\n\t]+/g,' ')
    if(/^\s*[=+@-]/.test(s))s="'"+s
    return '"'+s.replace(/"/g,'""')+'"'
  }
  return '\ufeff'+[['Desde','Hasta','Vista','Canción','Artista','Álbum','Género','Duración (s)','Bytes','Inicios','Reproducciones','Oyentes estimados','Segundos escuchados','Completas','Breves','Errores'],
    ...data.tracks.map(t=>[data.since,data.today,data.scope==='all'?'Sitio':data.scope==='others'?'Otros oyentes':'Mi cuenta',t.title,t.artist,t.album,t.genre,
      Math.round(t.duration||0),t.size,t.starts,t.plays,t.listeners,t.seconds,t.complete,t.short,t.errors])]
    .map(row=>row.map(quote).join(';')).join('\r\n')
}
export function series(data,hours){
  const rows=new Map(data[hours?'hour':'day'].map(t=>[t.label,t.plays]))
  return Array.from({length:hours?24:data.days},(_,i)=>{
    const key=hours?i:new Date(Date.parse(data.since+'T00:00:00Z')+86400000*i).toISOString().slice(0,10)
    return {label:hours?String(i).padStart(2,'0')+':00':day(key),plays:rows.get(key)||0}
  })
}
export function createStats({esc,request,guest,signInLink,icon,go,counter,owner,title}){
  let days=30,scope=owner?({otros:'others',yo:'me'}[new URLSearchParams(location.search).get('audiencia')]||'all'):'me',hours=false,focus='tracks',slice='context',root,track='',data,rev=0,shown=10
  const pill=(kind,value,name,on)=>`<button type="button" data-${kind}="${value}" aria-pressed="${on}">${name}</button>`
  const kpi=(label,value,note)=>`<div><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`
  const fact=(name,value)=>`<div><dt>${name}</dt><dd>${value}</dd></div>`
  const choice=()=>`<label class="st-choice"><input type="checkbox" data-meter ${enabled()?'checked':''}> Incluir mis escuchas desde este navegador</label>`
  const notes=()=>`<details class="st-notes"><summary>Cómo se cuentan las escuchas</summary>
    <p>Un inicio requiere 2 segundos o un error de audio. Una reproducción se registra a los 30 segundos efectivos o al escuchar el 90 % del tema, lo que ocurra primero. Un inicio breve termina antes de ese umbral, sin errores. Adelantar no suma tiempo.</p>
    <p>Los oyentes se estiman por cuenta o pase de invitado con al menos una reproducción. Una persona puede usar más de un pase. Las pantallas se clasifican por tamaño o por modo de uso. El origen es la vista al empezar el tema.</p>
    <p>Se miden los MP3 públicos del reproductor web, incluidos los enlaces compartidos. Quedan fuera YouTube, la mesa de mezclas, los temas de muestra, los archivos privados y la escucha sin conexión. Un cierre abrupto puede dejar un registro parcial.</p>
    <p>La medición empieza en la versión 19. El detalle usa identificadores seudónimos y se consolida progresivamente después de 90 días. El administrador ve resultados agrupados. Podés desactivar la medición en Ajustes. Se respetan las preferencias de privacidad del navegador.</p>
  </details>`
  function chart(){
    const list=series(data,hours)
    const peak=list.reduce((a,b)=>b.plays>a.plays?b:a)
    const label=peak.plays?'Pico · '+peak.label+' · '+num(peak.plays)+' repr.':'Sin reproducciones en este período'
    return `<section class="st-box st-evo"><div class="st-row"><h2>Actividad</h2>
      <div class="st-switch">${pill('axis','day','Días',!hours)}${pill('axis','hour','Horas',hours)}</div></div>
      <div class="st-readout" aria-live="polite">${label}</div>
      <div class="st-bars" style="--n:${list.length}" aria-label="Reproducciones por ${hours?'hora':'día'}">${list.map((d,i)=>{
        const tip=d.label+' · '+num(d.plays)+' repr.'
        return `<button type="button" data-bar="${i}" aria-label="${tip}" title="${tip}"><i style="height:${d.plays?Math.max(4,d.plays*100/peak.plays):0}%" class="${d.plays&&d.plays===peak.plays?'peak':''}"></i></button>`
      }).join('')}</div>
      <div class="st-axis"><span>${list[0].label}</span>${list.length>1?'<span>'+list[Math.floor(list.length/2)].label+'</span><span>'+list.at(-1).label+'</span>':''}</div>
    </section>`
  }
  function ranking(){
    const songs=focus==='tracks',items=data[focus].filter(t=>t.plays>0),max=items[0]?.plays||1
    return `<section class="st-box"><div class="st-row"><h2>Más escuchados</h2><select data-rank aria-label="Agrupar por">${[['tracks','Canciones'],['artist','Artistas'],['genre','Géneros'],['album','Álbumes']].map(([k,v])=>'<option value="'+k+'" '+(k===focus?'selected':'')+'>'+v+'</option>').join('')}</select></div>
      <div class="st-rank">${items.slice(0,shown).map((t,i)=>{
        const tag=songs&&t.code&&!track?'button':'div'
        return `<${tag} class="st-item" ${tag==='button'?'data-song="'+esc(t.code)+'"':''}><span class="st-index">${String(i+1).padStart(2,'0')}</span>
          <span class="st-track"><b>${esc(songs?t.title:t.label)}</b>
          <small>${songs?esc(t.artist||'Sin artista')+' · ':''}${duration(t.seconds)}</small><i style="width:${Math.max(1,t.plays*100/max)}%"></i></span>
          <b>${num(t.plays)}</b></${tag}>`
      }).join('')||'<p>El ranking aparecerá con la primera reproducción.</p>'}</div>
      ${items.length>shown?'<button type="button" class="text-btn" data-more-st>Mostrar más</button>':''}
      ${data.limited?'<p>Resultados agrupados a partir de los 10.000 temas más activos.</p>':''}
    </section>`
  }
  function breakdown(){
    const rows=data[slice].filter(t=>t.plays>0).sort((a,b)=>b.plays-a.plays)
    return `<section class="st-box"><div class="st-row"><h2>Reproducciones</h2><select data-slice aria-label="Desglosar por">${[['context','Origen'],['device','Pantalla'],['via','Audio'],['member','Acceso']].map(([k,v])=>'<option value="'+k+'" '+(k===slice?'selected':'')+'>'+v+'</option>').join('')}</select></div>
      ${rows.map(t=>`<div class="st-split"><span>${esc(names[t.label]||t.label)}</span><b>${num(t.plays)} · ${pct(t.plays,data.summary.plays)}</b><progress max="${data.summary.plays}" value="${t.plays}"></progress></div>`).join('')||'<p>Todavía no hay escuchas para desglosar.</p>'}
    </section>`
  }
  function draw(){
    const s=data.summary,c=data.catalog,all=scope==='all',others=scope==='others'
    const listeners=k=>data.member.find(row=>row.label===k)?.listeners||0
    const counts=(k,singular,plural)=>num(listeners(k))+' '+(listeners(k)===1?singular:plural)
    const audience=counts(1,'cuenta','cuentas')+' · '+counts(0,'pase de invitado','pases de invitado')
    const selected=track&&(title(track)||data.tracks[0]?.title||'Tema seleccionado')
    root.innerHTML=`<div class="st-row st-title"><div><span class="st-kicker">${all?'TODO MÚSICA':others?'OTROS OYENTES':'MI CUENTA'} · ASUNCIÓN</span>
       <h1>Estadísticas</h1></div><div class="st-tools">
       ${data.admin?'<div class="st-switch">'+pill('scope','all','Sitio',all)+pill('scope','others','Otros oyentes',others)+pill('scope','me','Mi cuenta',scope==='me')+'</div>':''}
       <button class="ico" title="Actualizar" aria-label="Actualizar estadísticas" data-load>${icon('refresh',19)}</button></div></div>
       ${track?`<button class="st-focus" data-song="">${esc(selected)} ${icon('close',18)}</button>`:''}
       <div class="st-row st-period"><div class="st-switch">${[1,7,30,90].map(x=>pill('days',x,x===1?'Hoy':x+' días',x===days)).join('')}</div>
       <span>${day(data.since)} – ${day(data.today)} · ${data.today.slice(0,4)}</span></div>
       ${others?'<p class="st-others">Se excluyen tus escuchas con sesión iniciada en todos tus dispositivos. Los pases de invitado se cuentan por separado.</p>':''}
       <div class="st-main">
       ${kpi('Reproducciones',num(s.plays),all?num(data.historical)+' desde la v19':num(s.songs)+' temas distintos')}
       ${kpi('Tiempo escuchado',duration(s.seconds),num(s.daysActive)+' días con escuchas')}
       ${all||others?kpi('Oyentes estimados',num(s.listeners),audience):kpi('Inicios',num(s.starts),num(s.short)+' breves')}
       ${kpi('Completas',pct(s.complete,s.plays),num(s.complete)+' con 90 % o más')}
       </div>
       ${!s.starts?'<div class="st-empty">'+icon('wave',24)+'<div><b>Todavía no hay escuchas en este período</b><p>La primera reproducción se suma a los 30 segundos o antes si ya escuchaste el 90 % del tema.</p></div></div>':''}
       ${chart()}
       <div class="st-grid"><div>${ranking()}${!track?`<section class="st-box"><h2>${all||others?'Catálogo público':'Mis MP3 públicos'}</h2><p>Estado actual, independiente del período.</p><dl>
         ${fact('Canciones',num(c.songs))}${fact('Artistas',num(c.artists))}${fact('Géneros',num(c.genres))}${fact('Duración total',duration(c.seconds))}
         ${fact('Tamaño de audio',size(c.bytes))}${fact('Bitrate estimado',c.seconds?num(Math.round(8*c.bytes/c.seconds/1000))+' kb/s':'—')}
         ${fact('Sin género',num(c.untagged))}${fact('Con año',num(c.dated))}${fact('Con BPM',num(c.tempo))}${fact('Con portada',num(c.covers))}</dl></section>`:''}</div>
       <div>${breakdown()}<section class="st-box"><h2>Hecho para vos</h2><p>Desde la versión 25. Solo cuentan las reproducciones que empezaron al tocar un tema recomendado.</p>
       <dl>${fact('Elegidas de la selección',num(s.picked))}${fact('Completas',num(s.pickedComplete))}
       ${fact('Porcentaje completado',pct(s.pickedComplete,s.picked))}${fact('Elecciones en toda la app',num(s.choices))}</dl></section><section class="st-box"><h2>Calidad y hábitos</h2><dl>
         ${fact('Inicios registrados',num(s.starts))}${fact('Escuchas breves',num(s.short))}
         ${fact('Tiempo medio por inicio',s.starts?duration(Math.round(s.seconds/s.starts)):'—')}
         ${fact('Pausas',num(s.pauses))}${fact('Saltos de posición',num(s.seeks))}
         ${fact('Esperas de audio',num(s.stalls))}${fact('Errores de audio',num(s.errors))}
         ${fact('Inicio medio',s.delay?num(s.delay)+' ms':'—')}</dl></section>
       <button class="btn st-export" data-csv ${data.tracks.length?'':'disabled'}>${icon('download',18)} CSV por canción · ${num(data.tracks.length)}</button>
       ${data.trackCount>100?'<p>El CSV incluye los 100 temas más activos.</p>':''}</div></div>
       ${choice()}${notes()}`
  }
  async function load(){
    const ticket=++rev
    root.setAttribute('aria-busy','true')
    root.innerHTML='<p role="status">Calculando estadísticas…</p>'
    try{
      await counter.snapshot()
      const result=await request('/api/stats?days='+days+'&scope='+scope+(track?'&track='+encodeURIComponent(track):''))
      if(ticket!==rev||!root.isConnected)return
      data=result;draw()
    }catch(e){
      if(ticket===rev&&root.isConnected)root.innerHTML='<h1>Estadísticas</h1><p role="alert">'+esc(e.message||'No se pudo cargar el panel.')+'</p><button class="btn" data-load>Volver a intentar</button>'
    }finally{if(ticket===rev)root.removeAttribute('aria-busy')}
  }
  function mount(el,key=''){
    root=el;track=key;shown=10
    el.onchange=e=>{
      const t=e.target
      if(t.matches('[data-meter]')){setEnabled(t.checked);t.checked=enabled()}
      if(t.matches('[data-rank]')){focus=t.value;shown=10;draw()}
      if(t.matches('[data-slice]')){slice=t.value;draw()}
    }
    if(guest){
      el.innerHTML=`<div class="st-guest"><span class="st-symbol">${icon('stats',36)}</span><h1>Estadísticas</h1>
        <p>Iniciá sesión para ver qué canciones escuchás más, cuánto tiempo les dedicás y en qué horarios suenan.</p>
        ${signInLink(false,'/?estadisticas=1')}${choice()}${notes()}</div>`
      return
    }
    el.onclick=e=>{
      const b=e.target.closest('button')
      if(!b)return
      const a=b.dataset
      if(a.load!==undefined)return load()
      if(a.days){days=+a.days;hours=days===1;shown=10;return load()}
      if(a.scope&&data.admin){
        scope=a.scope;shown=10
        const url=new URL(location.href)
        if(scope==='others')url.searchParams.set('audiencia','otros')
        else if(scope==='me')url.searchParams.set('audiencia','yo')
        else url.searchParams.delete('audiencia')
        history.replaceState(history.state,'',url)
        return load()
      }
      if(a.song!==undefined)return go('stats',a.song)
      if(a.axis){hours=a.axis==='hour';draw()}
      if(a.moreSt!==undefined){shown+=20;draw()}
      if(a.csv!==undefined&&data){
        const url=URL.createObjectURL(new Blob([rowsCSV(data)],{type:'text/csv;charset=utf-8'}))
        const link=document.createElement('a');link.href=url;link.download='Musica-'+scope+'-'+data.since+'-'+data.today+'.csv';link.click()
        setTimeout(()=>URL.revokeObjectURL(url),8000)
      }
    }
    const peek=e=>{
      const b=e.target.closest('[data-bar]')
      if(b)el.querySelector('.st-readout').textContent=b.title
    }
    el.onpointerover=peek;el.onfocusin=peek
    load()
  }
  return {mount,get audienceQuery(){return scope==='others'?'&audiencia=otros':scope==='me'?'&audiencia=yo':''}}
}
