'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {storage}=require('./cloud-store.cjs')
const {randomUUID}=require('node:crypto')
const token='f'.repeat(64),id='a'.repeat(64),value='W'.repeat(80)
const env={SWEEP_ARCHIVE_URL:'https://mock.example.workers.dev',SWEEP_ARCHIVE_TOKEN:token}
async function fixture(t){
 const worker=(await import('./cloud/worker.mjs')).default
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 db.exec(require('node:fs').readFileSync('./cloud/schema.sql','utf8'))
 const DB={prepare:sql=>({bind:(...args)=>({
  first:()=>db.prepare(sql).get(...args)||null,
  run:()=>({success:true,meta:db.prepare(sql).run(...args)})
 })})}
 const send=(url,options)=>worker.fetch(new Request(url,options),{ARCHIVE_TOKEN:token,DB})
 return {db,send,store:storage(env,send)}
}
test('D1 conditional insert, concurrent update, daily recovery row and 1.9MB ciphertext',async t=>{
 const {db,store}=await fixture(t)
 const v=randomUUID(),next=randomUUID(),big='x'.repeat(1900000)
 assert.equal(await store.get(id),null)
 assert.equal(await store.put(id,value,null,v),true)
 assert.equal(await store.put(id,big,null,next),false)
 assert.deepEqual(await store.get(id),{value,version:v})
 db.exec('UPDATE sweep_floors SET updated=0')
 assert.equal(await store.put(id,big,v,next),true)
 assert.equal(await store.put(id,value,v,randomUUID()),false)
 assert.deepEqual(await store.get(id),{value:big,version:next})
 assert.equal(db.prepare('SELECT value FROM sweep_previous').get().value,value)
 assert.equal(await store.get('b'.repeat(64)),null)
})
test('archive rejects incorrect auth, malformed records, redirects and unacknowledged saves',async t=>{
 const {send,store}=await fixture(t)
 assert.equal(storage({}),null)
 assert.throws(()=>storage({...env,SWEEP_ARCHIVE_URL:'https://example.net'}))
 await assert.rejects(storage({...env,SWEEP_ARCHIVE_TOKEN:id},send).get(id))
 await assert.rejects(store.put(id,'plain text',null,randomUUID()))
 await assert.rejects(store.put(id,'x'.repeat(1900001),null,randomUUID()))
 await assert.rejects(store.get('../'))
 const empty=storage(env,async(url,opt)=>{
  assert.equal(opt.redirect,'error')
  assert.ok(opt.signal)
  return Response.json({})
 })
 await assert.rejects(empty.get(id),/Invalid/)
 await assert.rejects(empty.put(id,value,null,randomUUID()),/not confirmed/)
})
