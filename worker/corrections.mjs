import {openPlan} from './empty-plan.mjs'

const same=(a,b)=>a.title===b.title&&a.artist===b.artist&&a.album===b.album

// Keep songs reachable through playlist links out of bulk edits as well.
const sharedListIds=`SELECT entry.value FROM collection c
  CROSS JOIN json_each(c.data,'$.lists') l
  JOIN playlist_links g ON g.owner=c.owner AND g.list_id=json_extract(l.value,'$.id')
  CROSS JOIN json_each(l.value,'$.ids') entry WHERE c.owner=? AND entry.value IS NOT NULL`
async function inspect(db,owner,extra){
  const {results}=await db.prepare(`SELECT id,size,title,artist,album,revision,share_id,listen_code,
    id IN (${sharedListIds}) AS linked_list FROM music WHERE owner=? ORDER BY id`)
    .bind(owner,owner).all()
  const plan=await openPlan(results,extra)
  if(!plan)return null
  const tracks=new Map(results.map(t=>[t.id,t]))
  const pending=[],changes=[]
  let complete=0,review=0,skipped=0
  for(const item of plan){
    const {id,size,before,after,status}=item
    const t=tracks.get(id)
    if(!t||t.size!==size)return null
    if(status==='revisar'){review++;continue}
    if(t.share_id!==null||t.listen_code!==null||t.linked_list){skipped++;continue}
    if(same(t,after)){complete++;continue}
    if(!same(t,before)){skipped++;continue}
    pending.push({id,size,before,after,revision:t.revision})
    changes.push({title:after.title,artist:after.artist,album:after.album,previousTitle:before.title,onlyTitle:status==='titulo'})
  }
  const bytes=new TextEncoder().encode(JSON.stringify([owner,extra,pending]))
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  // A scope byte also distinguishes idempotent retries once pending is empty.
  const preview=(extra?'14':'00')+Array.from(new Uint8Array(digest,1),b=>b.toString(16).padStart(2,'0')).join('')
  return {plan,pending,view:{total:plan.length,pending:pending.length,complete,review,skipped,changes,preview}}
}

// All edits are derived on the server. Guard the whole set in one SQL snapshot
// so a simultaneous change cannot leave half a correction applied. CROSS JOIN
// keeps JSON on the outer loop for one (owner,id) index lookup per entry.
async function write(db,owner,{plan,pending}){
  const edits=pending.map(p=>({...p,next:crypto.randomUUID()}))
  const scope=plan.map(({id,size})=>[id,size])
  const update=db.prepare(`WITH eligible AS MATERIALIZED (
      SELECT t.id, patch.value AS data FROM json_each(?) patch
      CROSS JOIN music t ON t.owner=? AND t.id=json_extract(patch.value,'$.id')
      WHERE t.share_id IS NULL AND t.listen_code IS NULL AND t.id NOT IN (${sharedListIds})
        AND t.revision=json_extract(patch.value,'$.revision')
        AND t.title=json_extract(patch.value,'$.before.title')
        AND t.artist=json_extract(patch.value,'$.before.artist')
        AND t.album=json_extract(patch.value,'$.before.album')
    )
    UPDATE music SET title=json_extract(e.data,'$.after.title'), artist=json_extract(e.data,'$.after.artist'),
      album=json_extract(e.data,'$.after.album'), revision=json_extract(e.data,'$.next')
    FROM eligible e WHERE music.owner=? AND music.id=e.id
      AND (SELECT count(*) FROM eligible)=?
      AND (SELECT count(*) FROM json_each(?) p CROSS JOIN music m
        ON m.owner=? AND m.id=json_extract(p.value,'$[0]') AND m.size=json_extract(p.value,'$[1]'))=?`)
    .bind(JSON.stringify(edits),owner,owner,owner,edits.length,JSON.stringify(scope),owner,scope.length)
  const bump=db.prepare(`INSERT INTO collection(owner,revision) SELECT ?,?
    WHERE EXISTS(SELECT 1 FROM music WHERE owner=? AND id=? AND revision=?)
    ON CONFLICT(owner) DO UPDATE SET revision=excluded.revision`)
    .bind(owner,crypto.randomUUID(),owner,edits[0].id,edits[0].next)
  const [result]=await db.batch([update,bump])
  return result.meta.changes
}

export async function corrections(req,db,owner,{json,problem,invalid,conflict,readBody}){
  if(!['GET','POST'].includes(req.method))return problem(405,'Método no admitido.')
  const query=new URL(req.url).search
  const extra=query==='?grupo=14'
  if(query&&!extra)return invalid()
  const apply=req.method==='POST'
  const body=apply?await readBody(req):null
  if(apply&&(body?.confirm!==true||typeof body.preview!=='string'||!/^[a-f0-9]{64}$/.test(body.preview)||
    Object.keys(body).length!==2))return invalid()
  const current=await inspect(db,owner,extra)
  if(!current)return problem(404,'Esta corrección no coincide con tu biblioteca. Verificá la cuenta de Música.')
  if(!apply)return json(current.view)
  if(body.preview.slice(0,2)!==current.view.preview.slice(0,2))return conflict()
  if(!current.pending.length)return json({...current.view,applied:0})
  if(body.preview!==current.view.preview)return conflict()
  const applied=await write(db,owner,current)
  if(applied!==current.pending.length)return conflict()
  const final=await inspect(db,owner,extra)
  if(!final||final.view.complete!==current.view.complete+applied)return conflict()
  return json({...final.view,applied})
}
