'use strict'
// Test only. One synthetic home for the schedule tests, on top of archive-fixture.cjs.
const assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto')
const fixture=require('./archive-fixture.cjs'),{cloud,square,d1,browser,hash,host,wait,key,boxes}=fixture
const {create}=require('./hosted.cjs')
const minute=60000,hour=60*minute,day=24*hour,zone='America/Toronto'
const due=Date.parse('2026-12-23T15:00Z') // Wednesday, 10:00 in Toronto.
const wakeToken='c'.repeat(64)
const rows=[['1','Kitchen',0,'2',0,0,0],['2','Den',0,'1',0,300,0]]
const planId=hash('schedule-v1'),credIds=Array.from({length:10},(_,n)=>hash('schedule-sign-in-v1',n))
// One synthetic home. Every process shares the clock, the archive and the one Cube.
async function home(t,{options={},rooms=rows}={}){
 cloud.reset()
 const net=await d1(t),world={net,sent:[],at:due-hour,starts:()=>world.sent.filter(x=>x.act==='start')}
 cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:structuredClone(rooms)}
 cloud.data.clean_V2=body=>{
  world.sent.push(body)
  const going=body.act==='start'
  cloud.data.getCleanInfo_V2=going?{state:'clean',cleanState:{content:body.content}}:{state:'idle'}
  cloud.data.getChargeState={isCharging:going?0:1}
  return {}
 }
 world.server=(extra={})=>fixture.boot(t,net.archive(),{now:()=>world.at,app:o=>create({...o,testEmail:'owner@example.invalid',guests:['guest@example.invalid'],
  enableRemote:true,roomRuns:true,schedules:true,wakeToken,scheduleTiming:{watch:[0,0],patience:5},...options,...extra})})
 world.open=async(proc,b=browser(),remember=false)=>{
  await b.open(proc,remember);proc.draw([square('1'),square('2',2000)]);
  for(let i=0;i<50&&!(await b.read(proc)).coverage?.rooms?.length;i++){b.since=undefined;await wait(10)}
  return b
 }
 world.ask=(b,proc,q)=>b.call(proc,{op:'schedule',zone,...q})
 world.add=async(b,proc,q={})=>{
  const r=await world.ask(b,proc,{do:'save',days:[0,1,2,3,4,5,6],time:'10:00',rooms:null,due:false,store:true,...q})
  assert.equal(r.status,200,JSON.stringify(r));return r
 }
 world.wake=(proc,token=wakeToken,name=host)=>new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port:proc.port,path:'/wake',method:'POST',agent:false,headers:{host:name,'x-forwarded-proto':'https',authorization:'Bearer '+token}},res=>{
   let text='';res.on('data',x=>text+=x);res.on('end',()=>resolve({status:res.statusCode,text}))
  });req.on('error',reject);req.end()
 })
 world.plan=()=>{const row=net.rows().find(r=>r.id===planId);return row&&boxes.open(planId,row.value)}
 // The part of the record that belongs to the one Cube.
 world.cube=()=>world.plan()?.cubes[hash('controls','fake')]
 world.creds=()=>net.rows().filter(r=>credIds.includes(r.id)).length
 world.alarm=()=>net.db.prepare('SELECT at FROM sweep_wake').all().map(r=>r.at)
 // Until the claim of every due time has a result.
 world.settled=async(n=0)=>{
  for(let i=0;i<400;i++){const item=world.plan()?.items[n];if(item&&!item.run&&item.last)return item.last;await wait(10)}
  assert.fail('No result '+JSON.stringify(world.plan()?.items))
 }
 // A home whose browser has gone and whose server has gone to sleep.
 world.asleep=async(q={})=>{
  const proc=await world.server(),b=await world.open(proc),r=await world.add(b,proc,q)
  await proc.stop();return {b,r}
 }
 t.after(()=>cloud.reset())
 return world
}
module.exports={home,due,zone,minute,hour,day,wakeToken,planId,credIds}
