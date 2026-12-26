import {request} from './cloud.js?v=14'

const endpoint='/api/community/all'
const status=text=>'<p role="status">'+text+'</p>'

export async function reviewContribution(root,{esc,refresh,publisher=false}){
  root.innerHTML=status('Revisando tu biblioteca y la importación actual…')
  function retry(error){
    if(!root.isConnected)return
    root.innerHTML=`<p role="alert">${esc(error.message)}</p>
      <button id="all-retry" class="btn wide-btn">Volver a revisar</button>`
    root.querySelector('#all-retry').onclick=()=>reviewContribution(root,{esc,refresh,publisher})
  }
  function show(plan,feedback=''){
    if(!root.isConnected)return
    const {total,pending,shared,importCode,importExpires,includingImport}=plan
    const batch=importCode!==null
    if(![total,pending,shared].every(n=>Number.isSafeInteger(n)&&n>=0)||pending+shared!==total||
      typeof includingImport!=='boolean'||(batch?
        typeof importCode!=='string'||importCode.length!==8||!Number.isSafeInteger(importExpires):
        importExpires!==null||includingImport))return retry(Error('No se pudo verificar el alcance del aporte.'))
    const canShare=pending>0||batch&&!includingImport
    const expires=batch?new Date(importExpires).toLocaleString('es-PY',{dateStyle:'medium',timeStyle:'short'}):''
    root.innerHTML=`${feedback}
      <p class="correction-total"><strong>${total} MP3</strong> en tu cuenta</p>
      <p>${pending} sin aportar a Comunidad · ${shared} compartidos</p>
      <p>Los miembros de Comunidad podrán escuchar cada MP3 original y ver sus etiquetas y portada.</p>
      ${batch?`<div class="account-card"><b>Importación ${esc(importCode)}</b> · vence ${esc(expires)}
        <p>${includingImport?'Se comparten también los MP3 que sigan llegando de este lote.':'El aporte incluirá también los MP3 que lleguen de este lote hasta que termine o venza el permiso.'}</p></div>`:
        '<p>No hay una importación activa.</p>'}
      <p>No se incluyen otras importaciones ni futuras subidas manuales.</p>
      ${publisher?'<p>Los permisos del Catálogo público son independientes. Aportar o detener los aportes aquí no los cambia.</p>':''}
      ${includingImport?`<button id="all-stop" class="btn wide-btn">Dejar de compartir lo que llegue</button>
        <p class="minor">No se retiran los MP3 ya compartidos ni se frena la carga.</p>`:''}
      ${canShare?`<label class="rights"><input id="all-rights" type="checkbox" autocomplete="off" required>
        Soy autor o tengo permiso para compartir todos los MP3 de mi cuenta${batch?' y de esta importación':''}.</label>`:''}
      <div class="dialog-bottom"><button class="btn" data-action="close">${canShare?'Cancelar':'Cerrar'}</button>
      ${canShare?'<button id="all-submit" class="btn primary" disabled>Compartir todo</button>':''}</div>`

    let sent=false
    async function change(method){
      if(sent||!root.isConnected)return
      sent=true
      if(batch&&Date.now()>=importExpires)return retry(Error('Venció el permiso de la importación.'))
      const publish=method==='POST'
      root.innerHTML=status(publish?'Compartiendo tus MP3…':'Deteniendo los aportes de este lote…')
      const options=publish?{method,headers:{'Content-Type':'application/json'},body:JSON.stringify({
        rights:'own-or-authorized-v1',confirm:'all-and-current-import-v1',importCode,importExpires
      })}:{method}
      let result
      try{result=await request(endpoint,options,60000)}
      catch(error){return retry(error)}
      const note=publish?`Se compartieron ${esc(result.added)} MP3 en Comunidad.`:
        'Se detuvieron los aportes de este lote. Los MP3 ya compartidos siguen en Comunidad.'
      show(result,status(note))
      if(publish)try{await refresh()}catch{
        if(root.isConnected)root.insertAdjacentHTML('beforeend','<p>Actualizá la biblioteca para ver los cambios.</p>')
      }
    }
    if(includingImport)root.querySelector('#all-stop').onclick=()=>change('DELETE')
    if(canShare){
      const check=root.querySelector('#all-rights'),submit=root.querySelector('#all-submit')
      check.checked=false
      submit.disabled=true
      check.onchange=()=>{submit.disabled=!check.checked}
      submit.onclick=()=>{if(check.checked&&!submit.disabled)return change('POST')}
    }
  }
  try{show(await request(endpoint))}catch(error){retry(error)}
}
