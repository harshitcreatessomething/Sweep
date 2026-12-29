'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {book,privateStore}=require('./floor-book.cjs')
const {splitRoom}=require('./model.cjs')
const {studio,page}=require('./studio.cjs')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const square=[[0,0],[100,0],[100,100],[0,100],[0,0]]
const record=(id,n=1)=>({mid:'one',at:n,lines:[{room:id,points:square,closed:true}]})
test('two observed cleaning runs add rooms and keep local edits isolated',()=>{
 const stash=new Map()
 const store={read:k=>stash.get(k),write:(k,v)=>stash.set(k,structuredClone(v))}
 const b=book(store)
 b.observe(record('1'));b.state('clean');b.state('cleaning');b.state('paused');b.state('clean')
 const edit={revision:b.snapshot().revision,room:'1',axis:'x',percent:30,names:['Desk','Lounge']}
 b.edit(edit);assert.throws(()=>b.edit(edit))
 b.state('idle');b.state('clean');b.observe(record('2',2))
 b.observe({mid:'one',at:3,lines:[{room:'1',closed:false,points:square.slice(0,3)}]})
 assert.equal(b.snapshot().rooms.length,2);assert.equal(b.snapshot().runs,2)
 assert.ok(b.snapshot().rooms.find(r=>r.room==='1').closed)
 b.load('another');assert.equal(b.snapshot(),null)
 const reloaded=book(store);reloaded.load('one')
 assert.deepEqual(reloaded.snapshot().edits['1'].names,['Desk','Lounge'])
 const shifted=record('1',5);shifted.lines[0].points=square.map(([x,y])=>[x+300,y])
 reloaded.observe(shifted);assert.equal(reloaded.snapshot().edits['1'],undefined)
})
test('reject disconnected cuts, accept both directions and conserve area',()=>{
 const u=[[0,0],[100,0],[100,100],[70,100],[70,30],[30,30],[30,100],[0,100],[0,0]]
 assert.equal(splitRoom(u,'y',50),null)
 const area=p=>Math.abs(p.slice(1).reduce((sum,[x,y],i)=>sum+p[i][0]*y-p[i][1]*x,0))/2
 for(const axis of ['x','y'])for(let i=10;i<=90;i++){
  const [a,b]=splitRoom(square,axis,i)
  assert.equal(area(a)+area(b),10000)
  assert.equal(area(a),100*i)
 }
})
test('encrypted private storage rejects tampering and a different robot',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-floor-test-'))
 try{
  const a=privateStore('first',dir);a.write('one',{name:'Test room'})
  assert.deepEqual(a.read('one'),{name:'Test room'})
  assert.equal(privateStore('other',dir).read('one'),null)
  const file=path.join(dir,fs.readdirSync(dir).find(x=>x.endsWith('.floor')))
  const bytes=fs.readFileSync(file)
  assert.ok(!bytes.includes('Test room'));bytes[30]^=1;fs.writeFileSync(file,bytes)
  assert.throws(()=>a.read('one'))
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})
test('one-use code pairs only the map. Stale edits, robot commands and revoked tickets fail',async()=>{
 const b=book();b.observe(record('1'))
 const app=studio(()=>b,0,'https://sweep.example.ts.net')
 try{
  await new Promise(resolve=>setImmediate(resolve))
  const {url,code}=app.issue()
  const post=(body,ticket='',source=url)=>fetch(url+'/floor',{method:'POST',headers:{origin:source,'content-type':'application/json','x-sweep-map':ticket},body:JSON.stringify(body)})
  assert.equal((await fetch(url+'/api')).status,403)
  assert.equal((await post({op:'pair',code},'','https://example.org')).status,403)
  const {ticket}=await (await post({op:'pair',code})).json()
  assert.ok(ticket)
  assert.equal((await post({op:'pair',code})).status,403)
  const {floor}=await (await post({op:'read'},ticket)).json()
  const edit={op:'edit',room:'1',revision:floor.revision,names:['Kitchen']}
  assert.equal((await post(edit,ticket)).status,200)
  assert.equal((await post(edit,ticket)).status,409)
  assert.equal((await post({op:'act',action:'Start'},ticket)).status,400)
  const remote=app.issue(true)
  const second=await (await post({op:'pair',code:remote.code},'',remote.url)).json()
  assert.ok(second.ticket)
  assert.equal((await post({op:'read'},second.ticket)).status,403)
  app.revoke();assert.equal((await post({op:'read'},ticket)).status,403)
  assert.match(page(true),/const DEMO=true/)
 }finally{app.close()}
})
test('three observations close a room only when every segment was measured',()=>{
 const b=book()
 for(const [index,points] of [square.slice(0,2),square.slice(1,3),square.slice(2)].entries()){
  b.observe({mid:'one',at:index+1,lines:[{room:'1',points,closed:false}]})
  assert.equal(b.snapshot().rooms[0].closed,index===2)
 }
 assert.equal(b.snapshot().rooms[0].points.length,5)
 assert.doesNotMatch(page(true),/fetch\(|sessionStorage|x-sweep-map/i)
})
