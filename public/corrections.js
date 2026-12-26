import {request} from './cloud.js?v=11'

const songs=n=>n===1?'1 canción':n+' canciones'
const close='<button class="btn wide-btn" data-action="close">Cerrar</button>'
const status=text=>'<p role="status">'+text+'</p>'

export async function reviewCorrections(root,{esc,refresh,aliases=false}){
  const endpoint=aliases?'/api/corrections?grupo=14':'/api/corrections'
  root.innerHTML=status('Buscando coincidencias en tu biblioteca…')
  const retry=error=>{
    if(!root.isConnected)return
    root.innerHTML=`<p role="alert">${esc(error.message)}</p>
      <button class="btn wide-btn">Volver a revisar</button>`
    root.querySelector('button').onclick=()=>reviewCorrections(root,{esc,refresh,aliases})
  }
  let plan
  try{plan=await request(endpoint)}
  catch(error){return retry(error)}
  if(!root.isConnected)return
  const {total,pending,complete,review,skipped,changes,preview}=plan
  if(aliases&&(total!==14||pending>14||pending!==changes?.length))
    return retry(Error('No se pudo verificar el grupo de 14 canciones.'))
  const unchanged=review||skipped?`<p>Sin cambios: ${review} por identificar${skipped?', '+skipped+' compartidas o editadas':''}.</p>`:''
  if(!pending){
    root.innerHTML=status(`No hay cambios pendientes. Nombres verificados: ${complete} de ${total}.`)+unchanged+close
    return
  }
  const partial=changes.filter(c=>c.onlyTitle).length
  const details=aliases?'<p>Son títulos creativos, no los originales. Solo se actualiza este grupo, con «Artista desconocido».</p>':
    `<p>${pending-partial} con título y artista${partial?' · '+partial+' solo con título («Artista desconocido»)':''}.</p>
    <p>En lugar de «${esc(changes[0].previousTitle)}» vas a ver los nombres recuperados de los archivos y carpetas.</p>`
  root.innerHTML=`<p class="correction-total"><strong>${pending} de ${total}</strong> para corregir</p>
    ${details}${unchanged}
    <ol class="correction-list" aria-label="Nombres propuestos" tabindex="0">${changes.map(c=>
      `<li><b>${esc(c.title)}</b><span>${aliases?'Antes: '+esc(c.previousTitle):esc(c.artist)}</span></li>`).join('')}</ol>
    <p>El álbum figurará como «Sin álbum». Se conservan los MP3 y las portadas. Nada se publica en Comunidad.</p>
    <div class="dialog-bottom"><button class="btn" data-action="close">Cancelar</button>
    <button class="btn primary">Autorizar y corregir</button></div>`
  const apply=root.querySelector('.primary')
  apply.onclick=async()=>{
    if(apply.disabled||!root.isConnected)return
    apply.disabled=true
    root.innerHTML=status('Corrigiendo y verificando los nombres…')
    let result
    try{
      result=await request(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({confirm:true,preview})},60000)
    }catch(error){return retry(error)}
    let warning=''
    try{await refresh()}catch{warning='<p>Volvé a abrir Música para ver los cambios.</p>'}
    if(!root.isConnected)return
    root.innerHTML=status(`Corrección verificada para ${songs(result.applied)}. Nombres actualizados: ${result.complete} de ${total}.`)+warning+close
  }
}
