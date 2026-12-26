import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openPlan} from '../worker/empty-plan.mjs'

const otherLibrary=Array.from({length:440},(_,i)=>({
  id:'m512-'+i.toString(16).padStart(64,'0'),size:512
}))

test('Sin la colección completa no se obtiene ningún cambio',async()=>{
  assert.equal(await openPlan([]),null)
  assert.equal(await openPlan(otherLibrary.slice(1)),null)
  assert.equal(await openPlan(otherLibrary),null)
  assert.equal(await openPlan([...otherLibrary,{id:'m1024-1',size:1024}]),null)
})

test('Las pistas repetidas y los tamaños inconsistentes no completan el lote',async()=>{
  assert.equal(await openPlan(Array(440).fill(otherLibrary[0])),null)
  assert.equal(await openPlan(otherLibrary.map(t=>({...t,size:513}))),null)
})

test('Los alias también requieren la colección completa, no solo 14 canciones',async()=>{
  assert.equal(await openPlan(otherLibrary.slice(0,14),true),null)
  assert.equal(await openPlan(otherLibrary.slice(1),true),null)
  assert.equal(await openPlan(otherLibrary,true),null)
  assert.equal(await openPlan([...otherLibrary,{id:'m1024-1',size:1024}],true),null)
})
