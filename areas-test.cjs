'use strict'
// Named areas in one open room. Made-up rooms only, no account and no robot.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
const {splitRoom,splitAreas}=require('./model.cjs'),{book}=require('./floor-book.cjs'),{hostedPlan}=require('./zone.cjs')
const {envelopes}=require('./sleep.cjs')
const areaBox=new Function(fs.readFileSync(require.resolve('./web-zone.js'),'utf8')+';return areaBox')()
const box=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]
const line=(room,points)=>({room,closed:true,points})
const size=points=>Math.abs(points.slice(1).reduce((sum,p,i)=>sum+points[i][0]*p[1]-points[i][1]*p[0],0))/2
const cut=(part,axis,percent)=>({part,axis,percent})
const three={names:['Sofa corner','Dining','Hall'],cuts:[cut(0,'x',50),cut(1,'y',40)]}
function shelf(){
 const kept=new Map()
 return {kept,read:mid=>kept.has(mid)?JSON.parse(kept.get(mid)):null,write:(mid,v)=>kept.set(mid,JSON.stringify(v))}
}
function fresh(store=shelf(),rooms=[line('1',box(0,0,8000,5000)),line('2',box(8000,0,3000,3000))],at=100){
 const floor=book(store)
 floor.observe({mid:'5',at,lines:rooms})
 return floor
}
const save=(floor,edit,room='1')=>floor.edit({room,revision:floor.snapshot().revision,...edit})

test('cuts divide one area at a time, left first and top first, and keep the whole room',()=>{
 const room=box(0,0,8000,5000),parts=splitAreas(room,three.cuts)
 assert.deepEqual(parts.map(size),[20e6,12e6,8e6])
 assert.ok(Math.min(...parts[1].map(p=>p[1]))===2000,'the top area comes before the bottom area')
 const six=splitAreas(room,[cut(0,'x',50),cut(0,'y',50),cut(2,'y',50),cut(0,'x',50),cut(4,'x',30)])
 assert.equal(six.length,6)
 assert.equal(six.map(size).reduce((a,b)=>a+b),40e6)
})
test('bad, unbounded or impossible cuts are refused without a change',()=>{
 const floor=fresh(),before=JSON.stringify(floor.snapshot())
 const names=n=>Array.from({length:n},(_,i)=>'Area '+(i+1))
 const bad=[
  {names:names(2),cuts:[cut(0,'x',50)]},{names:['A'],cuts:[]},{names:names(3),cuts:{length:2}},{names:names(3),cuts:null},
  {names:names(7),cuts:Array(6).fill(cut(0,'x',50))},{names:names(3),cuts:[cut(0,'x',50),cut(2,'x',50)]},
  {names:names(3),cuts:[cut(0,'x',50),cut(-1,'x',50)]},{names:names(3),cuts:[cut(0,'x',50),cut('1','x',50)]},
  {names:names(3),cuts:[cut(0,'x',50),cut(0,'z',50)]},{names:names(3),cuts:[cut(0,'x',50),cut(0,'x',9)]},
  {names:names(3),cuts:[cut(0,'x',50),cut(0,'x',50.5)]},{names:names(3),cuts:[cut(0,'x',50),null]},
  {...three,axis:'x',percent:50},{...three,names:['A','B']},{...three,names:['A','B',' ']},{...three,names:['A','B','C\n']},
  {...three,names:['A','B','C'.repeat(33)]},{...three,names:['A','B',3]},{...three,names:'ABC'}
 ]
 for(const edit of bad)assert.throws(()=>save(floor,edit),undefined,JSON.stringify(edit))
 assert.throws(()=>floor.edit({room:'1',revision:0,...three}))
 assert.equal(JSON.stringify(floor.snapshot()),before)
 const u=[[0,0],[4000,0],[4000,4000],[2800,4000],[2800,1200],[1200,1200],[1200,4000],[0,4000],[0,0]]
 assert.equal(splitAreas(u,[cut(0,'y',80)]),null,'an area must stay in one piece')
})
test('several areas are saved with known fields only, reload, and can be reset',()=>{
 const store=shelf(),floor=fresh(store)
 save(floor,{names:[' Sofa corner ','Dining','Hall'],cuts:three.cuts.map(c=>({...c,extra:'x'}))})
 assert.deepEqual(floor.snapshot().edits['1'],three)
 const again=book(store);again.load('5')
 assert.deepEqual(again.snapshot().edits['1'],three)
 again.observe({mid:'5',at:200,lines:[line('1',box(0,0,8000,5100))]})
 assert.deepEqual(again.snapshot().edits['1'],three,'a small change of the outline keeps the areas')
 save(again,{reset:true})
 assert.equal(again.snapshot().edits['1'],undefined)
})
test('older names and one-cut edits load, save, merge and restore byte for byte',()=>{
 const old={rooms:[line('1',box(0,0,8000,5000)),line('2',box(8000,0,3000,3000))],walls:[],runs:3,at:99,
  edits:{'1':{names:['West','East'],axis:'x',percent:30},'2':{names:['Hall']}},editTimes:{'1':20,'2':21}}
 const store=shelf();store.write('5',old)
 const floor=book(store);floor.load('5')
 assert.deepEqual(floor.snapshot().edits,old.edits)
 assert.equal(floor.reconcile(structuredClone(old)),true)
 assert.equal(store.kept.get('5'),JSON.stringify(old))
 const blank=fresh()
 assert.equal(blank.reconcile(structuredClone(old)),true)
 assert.equal(JSON.stringify(blank.snapshot().edits),JSON.stringify(old.edits))
 save(blank,{names:['Left','Right'],axis:'x',percent:40})
 assert.equal(JSON.stringify(blank.snapshot().edits['1']),'{"names":["Left","Right"],"axis":"x","percent":40}')
 // The encrypted backup of the hosted service is the same round trip.
 const backups=envelopes(Buffer.alloc(32,7),'https://sweep.test'),sealed=backups.pack('cube','5',old,null)
 const restored=book(backups.cache('cube',shelf(),sealed));restored.load('5')
 assert.deepEqual(restored.snapshot().edits,old.edits)
})
test('two devices merge: the newer edit of each room wins in both directions',()=>{
 const one=fresh(),two=fresh()
 save(one,{names:['West','East'],axis:'x',percent:50})
 save(one,{names:['Office']},'2')
 const first=structuredClone(one.snapshot())
 assert.equal(two.reconcile(structuredClone(first)),true)
 save(two,three)
 const second=structuredClone(two.snapshot())
 assert.equal(one.reconcile(structuredClone(second)),true)
 assert.equal(two.reconcile(first),true,'an older copy does not undo the areas')
 for(const floor of [one,two]){
  assert.deepEqual(floor.snapshot().edits['1'],three)
  assert.deepEqual(floor.snapshot().edits['2'].names,['Office'])
 }
 save(one,{names:['Lounge']})
 assert.equal(two.reconcile(structuredClone(one.snapshot())),true)
 assert.deepEqual(two.snapshot().edits['1'].names,['Lounge'])
})
test('areas of a moved room are set aside and return with their outline',()=>{
 const floor=fresh();save(floor,three)
 floor.observe({mid:'5',at:200,lines:[line('1',box(40000,0,8000,5000))]})
 assert.equal(floor.snapshot().edits['1'],undefined)
 floor.observe({mid:'5',at:300,lines:[line('1',box(0,0,8000,5000))]})
 assert.deepEqual(floor.snapshot().edits['1'],three)
})
test('a saved division that cannot be drawn is set aside and never affects other rooms',()=>{
 const good={names:['Hall']}
 for(const edit of [{...three,names:['A']},{...three,names:null},{names:['A','B'],cuts:'x'},{names:['A','B','C'],cuts:[cut(0,'x',50),cut(9,'x',50)]},
  {names:Array(9).fill('A'),cuts:Array(8).fill(cut(0,'x',50))}]){
  const saved={rooms:[line('1',box(0,0,8000,5000)),line('2',box(8000,0,3000,3000))],walls:[],runs:1,at:99,edits:{'1':edit,'2':good},editTimes:{'1':20,'2':20}}
  const store=shelf();store.write('5',saved)
  const loaded=book(store);loaded.load('5')
  const merged=fresh();assert.equal(merged.reconcile(structuredClone(saved)),true)
  for(const floor of [loaded,merged]){
   assert.equal(floor.snapshot().edits['1'],undefined)
   assert.deepEqual(floor.snapshot().parked['1'].edit,edit)
   assert.deepEqual(floor.snapshot().edits['2'],good)
   save(floor,{names:['Usable']})
  }
 }
})
test('the rectangle for an area stays inside it and passes the server check',()=>{
 const room=box(0,0,8000,5000),floor={rooms:[line('1',room)],walls:[]}
 for(const part of splitAreas(room,three.cuts)){
  const rect=areaBox(part,floor)
  assert.deepEqual(hostedPlan(rect,floor).box,rect)
  assert.ok((rect[2]-rect[0])*(rect[3]-rect[1])/size(part)>.95)
  for(const k of [0,1]){
   const own=part.map(p=>p[k])
   assert.ok(rect[k]>=Math.min(...own)&&rect[k+2]<=Math.max(...own))
  }
 }
 const walled={...floor,walls:[{room:null,points:[[2000,0],[2000,5000]]}]},rect=areaBox(splitRoom(room,'x',50)[0],walled)
 assert.ok(hostedPlan(rect,walled));assert.ok(rect[0]>2000||rect[2]<2000)
})
test('an area rectangle goes around no-go zones and may cover a no-mop zone',()=>{
 const marks=require('./zone-marks.cjs'),room=box(0,0,8000,5000)
 const at=(go,mop=[])=>({rooms:[line('1',room)],walls:[],zones:{go:{at:1,list:go},mop:{at:1,list:mop}}})
 const free=areaBox(room,at([]))
 for(const go of [[[[3000,1000],[4200,1000],[4200,2200],[3000,2200]]],[[[2500,0],[2500,5000]]],[[[0,2400],[8000,2600]]]]){
  const floor=at(go),rect=areaBox(room,floor),hit=marks.spot(floor,rect)
  assert.deepEqual(hostedPlan(rect,floor).box,rect)
  assert.equal(hit.noGo||hit.line,false)
  assert.ok((rect[2]-rect[0])*(rect[3]-rect[1])<(free[2]-free[0])*(free[3]-free[1]))
 }
 // Nothing is left when the whole area is closed off.
 assert.equal(areaBox(room,at([[[-100,-100],[8100,-100],[8100,5100],[-100,5100]]])),null)
 const wet=at([],[[[3000,1000],[4200,1000],[4200,2200],[3000,2200]]])
 assert.deepEqual(areaBox(room,wet),free);assert.equal(marks.spot(wet,free).noMop,true)
})
test('narrow areas give no rectangle and long ones stop at ten metres',()=>{
 const hall=box(0,0,8000,1059)
 assert.equal(areaBox(hall,{rooms:[line('1',hall)],walls:[]}),null)
 const wide=box(0,0,8000,1060)
 assert.equal(areaBox(wide,{rooms:[line('1',wide)],walls:[]})[3]-30,1000)
 const long=box(-9000,-6000,18000,12000),floor={rooms:[line('1',long)],walls:[]},rect=areaBox(long,floor)
 assert.deepEqual([rect[2]-rect[0],rect[3]-rect[1]],[10000,10000])
 assert.ok(hostedPlan(rect,floor))
})
test('300 seeded rooms with corners, slants and walls: every rectangle is valid and inside its area',()=>{
 const {inside}=require('./map-engine.cjs')
 let seed=91,found=0
 const n=max=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>8)%max}
 for(let i=0;i<300;i++){
  const w=3000+n(9000),h=3000+n(9000),a=500+n(w-1000),b=500+n(h-1000)
  const room=n(2)?[[0,0],[w,0],[w,b],[a,b],[a,h],[0,h],[0,0]]:[[0,0],[w,n(400)],[w,b],[a,h],[0,h],[0,0]]
  const x=n(w),y=n(h),floor={rooms:[line('1',room),line('2',box(w,0,2000,2000))],walls:n(2)?[{room:null,points:[[x,y],[x+n(900),y+n(900)]]}]:[]}
  const cuts=[];let parts=[room]
  for(let k=0;k<5;k++){
   const next=[...cuts,cut(n(parts.length),n(2)?'x':'y',10+n(81))],made=splitAreas(room,next)
   if(made){cuts.push(next.at(-1));parts=made}
  }
  for(const part of parts){
   const rect=areaBox(part,floor)
   if(!rect)continue
   found++
   assert.deepEqual(hostedPlan(rect,floor).box,rect)
   const [l,t,r,u]=rect
   for(let p=1;p<10;p++)for(let q=1;q<10;q++)assert.ok(inside([l+(r-l)*p/10,t+(u-t)*q/10],part),JSON.stringify({rect,part}))
  }
 }
 assert.ok(found>300,String(found))
})

test('an older open tab cannot flatten a room with several areas, the current page and a reset can',async t=>{
 const {cloud,square,d1,boot,browser}=require('./archive-fixture.cjs')
 cloud.reset()
 const net=await d1(t),proc=await boot(t,net.archive()),b=browser()
 await b.open(proc);proc.draw([square('1')]);await b.read(proc)
 const names=['Sofa','Table','Door'],cuts=[{part:0,axis:'x',percent:50},{part:1,axis:'y',percent:50}]
 assert.equal((await b.name(proc,'1',names,{cuts})).status,200)
 // What the page of 2ad3b6f sends when its owner renames the room it shows as one.
 const old=browser(undefined,b.backup);await old.open(proc);await old.read(proc)
 assert.equal((await old.name(proc,'1',['Sofa'],{axis:'',percent:50})).status,409)
 await b.read(proc);assert.deepEqual(b.floor.edits['1'],{names,cuts})
 assert.equal((await b.name(proc,'1',['Lounge'],{axis:'',percent:50,areas:true})).status,200)
 assert.deepEqual(b.names(),{1:'Lounge'})
 assert.equal((await b.name(proc,'1',names,{cuts})).status,200)
 assert.equal((await old.read(proc)).status,200)
 assert.equal((await old.call(proc,{op:'edit',room:'1',revision:old.floor.revision,reset:true})).status,200)
 assert.deepEqual(old.floor.edits,{})
 // The page says that it knows areas.
 assert.match(require('./web-page.cjs').page(),/op:'edit',room,revision:floor\.revision,areas:true/)
})
