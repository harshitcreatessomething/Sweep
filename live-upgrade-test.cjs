'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {coverage}=require('./travel.cjs')
const settle=()=>new Promise(done=>setImmediate(done))

// Manually advance the recorder, with no timeouts or external transport.
function fixture(){
 let now=10000,readings=0,point={x:123,y:-50,private:'never'},mid='5',job='clean'
 const queued=[],saved=[]
 const c=coverage(async name=>{
  assert.match(name,/^get/)
  if(name==='getCleanInfo_V2')return {state:job}
  if(name!=='getPos_V2')throw Error('No other reports')
  readings++
  return {mid,deebotPos:[await point]}
 },{write:(key,data)=>saved.push(structuredClone(data))},{
  now:()=>now,wait:()=>new Promise(done=>queued.push(done))
 })
 return {c,saved,setJob:s=>job=s,reads:()=>readings,advance:ms=>now+=ms,point:p=>point=p,
  async step(x,floor='5'){
   point=typeof x==='number'?{x,y:-50}:x
   mid=floor;now+=3000;assert.ok(queued.length);queued.shift()();await settle()
  }}
}
test('a new tab receives five minutes of observed points without extra requests or durable tracks',async()=>{
 const {c,saved,step,reads,advance}=fixture()
 c.activate('5','clean')
 await settle()
 await step(456);await step(456);await step(600,'7');await step({x:900,y:300,invalid:1})
 const before=reads()
 const sequence=[{x:123,y:-50,age:12000},{x:456,y:-50,age:6000}]
 assert.deepEqual(c.trail('5'),sequence)
 assert.deepEqual(c.trail('5'),sequence)
 assert.equal(reads(),before)
 assert.deepEqual(c.trail('7'),[])
 assert.ok(saved.length)
 assert.doesNotMatch(JSON.stringify(saved),/"x":123|never|trail/)
 for(let n=0;n<105;n++)await step(n*25)
 assert.equal(c.trail('5').length,100)
 assert.deepEqual(c.trail('5').at(-1),{x:2600,y:-50,age:0})
 advance(300000)
 assert.deepEqual(c.trail('5'),[])
 c.close()
})
test('pause, floor changes, survey setup, shutdown and recorder stop clear the trail',async()=>{
 const {c,step}=fixture()
 c.activate('5','clean');await settle()
 assert.equal(c.trail('5').length,1)
 c.state('paused');assert.deepEqual(c.trail('5'),[])
 await step(900)
 c.state('clean');await settle()
 assert.deepEqual(c.trail('5'),[{x:900,y:-50,age:0}])
 c.beginSurvey(13000);assert.deepEqual(c.trail('5'),[])
 c.activate('6','clean')
 await settle()
 assert.deepEqual(c.trail('6'),[])
 await step(600,'6')
 await step(700,'6')
 assert.deepEqual(c.trail('6'),[{x:700,y:-50,age:0}])
 c.close()
 assert.deepEqual(c.trail('6'),[])
 const other=fixture()
 other.c.activate('5','clean');await settle()
 other.setJob('idle')
 for(let i=0;i<4;i++)await other.step(i)
 assert.deepEqual(other.c.trail('5'),[])
 other.c.close()
})
test('a slow read or a late read from a prior cleaning never enters the new trail',async()=>{
 for(const stop of [false,true]){
  const {c,point,advance}=fixture(),p=Promise.withResolvers()
  point(p.promise)
  c.activate('5','clean');await settle()
  if(stop){c.state('idle');c.state('clean')}
  else advance(15000)
  p.resolve({x:555,y:123})
  await settle()
  assert.deepEqual(c.trail('5'),[])
  c.close()
 }
})
