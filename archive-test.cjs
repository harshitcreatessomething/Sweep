'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {cloud}=require('./map-mock.cjs')
const {create}=require('./hosted.cjs')

function memory(){
 const rows=new Map()
 return {
  rows,puts:0,gets:0,
  async get(id){
   this.gets++
   if(this.offline)throw Error()
   return rows.get(id)??null
  },
  async put(id,value,expected,version){
   this.puts++
   if(this.offline)throw Error()
   if(this.conflict||(rows.get(id)?.version??null)!==expected)return false
   rows.set(id,{value,version})
   return true
  }
 }
}
async function launch(t,archive,{mid='1',drawing=true,country='ca',now=Date.now}={}){
 const origin='https://example.invalid',dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-archive-'))
 let cookie='',binding
 cloud.reset()
 cloud.data.getMapInfo_V2={mid,using:1}
 const server=create({origin,dir,archive,key:Buffer.alloc(32,15),now,listen(session,active,options){
  if(drawing)options.onDrawing({mid,at:100,lines:[{room:'1',closed:true,points:[[0,0],[2000,0],[2000,2000],[0,2000],[0,0]]}]})
  else void active()
  return {snapshot:()=>({}),close(){}}
 }})
 await new Promise(done=>server.listen(0,'127.0.0.1',done))
 t.after(async()=>{
  await new Promise(done=>server.close(done))
  fs.rmSync(dir,{recursive:true,force:true})
  assert.deepEqual(cloud.writes(),[])
 })
 const call=q=>new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port:server.address().port,path:'/floor',method:'POST',
   headers:{host:'example.invalid',origin,cookie,'x-forwarded-proto':'https','content-type':'application/json'}},res=>{
   let text='';res.on('data',b=>text+=b);res.on('end',()=>{
    if(res.statusCode!==200)return reject(Error('Request failed '+res.statusCode))
    const data=JSON.parse(text)
    if(res.headers['set-cookie'])cookie=res.headers['set-cookie'][0].split(';')[0]
    if(data.binding)binding=data.binding
    resolve(data)
   })
  })
  req.on('error',reject);req.end(JSON.stringify({...q,binding}))
 })
 await call({op:'login',country,email:'owner@example.invalid',password:'dummy'})
 await call({op:'select',index:0})
 return call
}
const read={op:'read'}
// One extra row per Cube names its saved floors, so that a deletion finds them all.
const hash=(...f)=>require('node:crypto').createHmac('sha256',Buffer.alloc(32,15)).update(JSON.stringify(f)).digest('hex')
const index=(country='ca')=>hash('archive-index-v1',hash('map',country,'fake','fake'))
const maps=store=>[...store.rows].filter(([id])=>![index(),index('us')].includes(id))
const edit=floor=>({op:'edit',revision:floor.revision,room:'1',names:['Private room name']})
test('cloud map restores on a fresh disk without browser data, repeated reads do not write',async t=>{
 const store=memory(),a=await launch(t,store)
 const first=await a(read)
 assert.equal(first.cloud,'saved')
 const changed=await a(edit(first.floor))
 assert.equal(changed.cloud,'saved')
 assert.equal(store.puts,3)
 assert.equal(store.rows.size,2);assert.ok(store.rows.has(index()))
 const [[id,row]]=maps(store)
 assert.match(id,/^[a-f0-9]{64}$/)
 assert.equal(row.value,changed.backup.value)
 assert.doesNotMatch(JSON.stringify(row),/Private room name|dummy|owner@/)
 const b=await launch(t,store,{drawing:false})
 const restored=await b(read)
 assert.equal(restored.cloud,'saved')
 assert.equal(restored.floor.edits['1'].names[0],'Private room name')
 await b(read);await a(read)
 assert.equal(store.puts,3)
 // First server: deletion time, map, index, and the deletion time again after its first
 // save. Second server: deletion time and map. Later reads and edits ask nothing.
 assert.equal(store.gets,6)
})
test('map keys isolate countries and floors, mismatched archives cannot overwrite saved data',async t=>{
 const store=memory(),a=await launch(t,store)
 const saved=await a(edit((await a(read)).floor))
 for(const opts of [{mid:'2'},{country:'us'}]){
  const b=await launch(t,store,opts)
  assert.equal((await b({op:'restoreMap',file:true,backup:saved.backup.value})).accepted,false)
  const own=await b(read)
  assert.deepEqual(own.floor.edits,{})
  assert.equal(own.cloud,'saved')
 }
 assert.equal(store.rows.size,5);assert.equal(maps(store).length,3)
 const [[key]]=maps(store)
 store.rows.set(key,{value:'corrupt',version:'old'})
 const b=await launch(t,store)
 assert.equal((await b(read)).cloud,'conflict')
 assert.equal(store.rows.get(key).value,'corrupt')
})
test('offline and conflicting writes preserve the other copy and recover on a later read',async t=>{
 let now=100
 const store=memory(),a=await launch(t,store,{now:()=>now})
 store.offline=true
 const offline=await a(read)
 assert.equal(offline.cloud,'unavailable')
 assert.ok(offline.backup.value)
 assert.equal(store.puts,0)
 now+=31000;store.offline=false
 const recovered=await a(read)
 assert.equal(recovered.cloud,'saved')
 const before=maps(store)[0][1]
 store.conflict=true
 const editResult=await a(edit(recovered.floor))
 assert.equal(editResult.cloud,'conflict')
 assert.deepEqual(maps(store)[0][1],before)
 store.conflict=false
 now+=61000
 assert.equal((await a(read)).cloud,'saved')
 const b=await launch(t,store,{drawing:false})
 assert.equal((await b(read)).floor.edits['1'].names[0],'Private room name')
})
test('broken file import leaves editor available, a valid import commits immediately',async t=>{
 const a=await launch(t,memory())
 const saved=await a(edit((await a(read)).floor))
 const store=memory(),b=await launch(t,store)
 assert.equal((await b({op:'restoreMap',file:true,backup:'invalid'})).accepted,false)
 assert.equal((await b(read)).backup.held,undefined)
 const response=await b({op:'restoreMap',file:true,backup:saved.backup.value})
 assert.equal(response.accepted,true)
 assert.equal(response.cloud,'saved')
 assert.equal((await b(read)).floor.edits['1'].names[0],'Private room name')
})
test('an older browser cannot roll back the newer cloud outline or walls',()=>{
 const {book}=require('./floor-book.cjs')
 const create=()=>book({read:()=>null,write(){}})
 const draw=(at,x)=>({mid:'5',at,lines:[
  {room:'1',closed:true,points:[[0,0],[x,0],[x,2000],[0,2000],[0,0]]},
  {room:null,closed:false,points:[[0,0],[x,0]]}
 ]})
 const local=create(),cloud=create()
 local.observe(draw(100,2000))
 cloud.observe(draw(200,2400))
 local.edit(edit(local.snapshot()))
 assert.ok(local.reconcile(cloud.snapshot()))
 const restored=local.snapshot()
 assert.deepEqual(restored.rooms,cloud.snapshot().rooms)
 assert.deepEqual(restored.walls,cloud.snapshot().walls)
 assert.deepEqual(restored.edits['1'].names,['Private room name'])
 const moved=create(),newer=draw(300,4800)
 newer.lines[0].points=newer.lines[0].points.map(([x,y])=>[x+8000,y])
 moved.observe(newer)
 assert.equal(local.reconcile(moved.snapshot()),true)
 assert.deepEqual(local.snapshot().edits,{})
 assert.deepEqual(local.snapshot().parked['1'].edit.names,['Private room name'])
})
