'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {envelopes}=require('./sleep.cjs')
const html=require('./web-page.cjs').page()
const source=html.slice(html.indexOf('function cloudText('),html.indexOf('function showCloud('))
const {mapExport,parseMapFile,cloudText}=new Function(source+';return {mapExport,parseMapFile,cloudText}')()
const scope='a'.repeat(64)
const boxes=envelopes(Buffer.alloc(32,9),'https://test.invalid')
const disk=new Map()
const cache=boxes.cache('cube-one',{read:id=>disk.get(id),write:(id,data)=>disk.set(id,data)})
cache.write('2',{at:123,edits:{room:'Office'}})
const backup=cache.export().value
test('backup file contains only the encrypted map packet and opaque scope',async()=>{
 const file=mapExport(scope,backup)
 assert.deepEqual(Object.keys(JSON.parse(file)).sort(),['backup','format','scope'])
 assert.doesNotMatch(file,/Office|password|binding|ticket/)
 const value=await parseMapFile(new Blob([file]),scope)
 assert.equal(value,backup)
 assert.equal(boxes.unpack('cube-one',value).floor.edits.room,'Office')
 assert.equal(boxes.unpack('cube-two',value),null)
})
test('file validation refuses other Cube scopes, damaged files and oversize inputs before upload',async()=>{
 assert.equal(await parseMapFile(new Blob([mapExport(scope,backup)]),'b'.repeat(64)),null)
 for(const invalid of ['','[]','{}','null','not JSON',JSON.stringify({format:'sweep-map-v1',scope,backup:backup+'!'})]){
  assert.equal(await parseMapFile(new Blob([invalid]),scope),null)
 }
 let read=false
 assert.equal(await parseMapFile({size:1900501,text(){read=true}},scope),null)
 assert.equal(read,false)
 assert.throws(()=>mapExport(scope,'X'.repeat(1900001)))
 assert.throws(()=>mapExport(null,backup))
})
test('cloud status labels distinguish local-only, pending, confirmed and blocked writes',()=>{
 for(const unknown of [undefined,null,'not configured','constructor'])assert.equal(cloudText(unknown),'')
 const labels=['saved','restored','pending','conflict','unavailable'].map(cloudText)
 assert.ok(labels.every(Boolean))
 assert.equal(new Set(labels).size,5)
})
