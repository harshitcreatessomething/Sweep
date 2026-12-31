'use strict'
// Standalone expectations for the visit recorder. No transport or account is used.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {visit}=require('../visit.cjs')
const schedules=require('../cube-schedule.cjs')
const reply=data=>({resp:{body:{code:0,data}}})

test('ordinary private values and transport errors stay out of the record',()=>{
 const v=visit(()=>0)
 v.wire('getPos_V2')(reply({mid:'FloorLabel',deebotPos:{x:72831,y:-61237},ssid:'ExampleNetwork'}))
 v.wire('getMapSet_V2')(reply({subsets:[['73452','ExampleRoom',0,'',0,72831,-61237]]}))
 v.wire('clean_V2',{act:'stop'})(null,Error('host.example.invalid'))
 assert.match(v.text(),/clean_V2 no connection/)
 assert.doesNotMatch(v.text(),/FloorLabel|72831|61237|ExampleNetwork|73452|ExampleRoom|host\.example/)
})

test('valid schedule extensions remain private on both read and toggle',()=>{
 const v=visit(()=>0),map={mid:'7',rooms:[]},sid='18000000000001'
 const rows=[{sid,mid:'7',hour:8,minute:25,repeat:'0001000',enable:1,state:0,trigger:'app',
  content:{name:'clean',jsonStr:'{"router":"plan","content":{"type":"auto"}}'},
  extra:{owner:{type:'ExampleOwner'},rooms:{SampleDen:{code:43210}},network:{DemoSSID:true}}}]
 const {version,items}=schedules.list(rows,map)
 assert.ok(items[0].editable)
 const {name,data}=schedules.build(rows,map,{do:'toggle',confirm:true,sid,version,enabled:false})
 const before=structuredClone(data)
 v.wire('getSched_V2')(reply(rows))
 v.wire(name,data)(reply({}))
 assert.deepEqual(data,before)
 assert.match(v.text(),/READ +getSched_V2/)
 assert.match(v.text(),/SENT +setSched_V2/)
 assert.doesNotMatch(v.text(),/ExampleOwner|SampleDen|43210|DemoSSID/)
})

test('a map ID used as a key and a JSON-shaped room name stay private',async()=>{
 const v=visit(()=>0),mid='FloorID987',name='{"state":"StudioLabel"}'
 const responses={getMapInfo_V2:{},getCachedMapInfo:{info:{[mid]:{mid,using:1}}},
  getMapSet_V2:{subsets:[['1',name,0,'',0,0,0]]}}
 const map=await require('../planner.cjs').rooms(async op=>{
  v.wire(op)(reply(responses[op]))
  return responses[op]
 })
 assert.equal(map.mid,mid)
 assert.equal(map.rooms[0].name,name)
 assert.doesNotMatch(v.text(),/FloorID987|StudioLabel/)
})

test('Stop reports its action without copying unrelated page fields',()=>{
 const v=visit(()=>0)
 v.page({op:'control',action:'Stop',key:'Private Label'},200,{ack:true})
 assert.doesNotMatch(v.text(),/Private Label/)
 assert.match(v.text(),/Stop: ack true/)
})

test('the deadline applies to pending replies, fresh commands and page notes without a page read',()=>{
 let time=0
 const v=visit(()=>time)
 time=v.until-1
 const pending=v.wire('getBattery')
 time=v.until
 pending?.(reply({value:64}))
 v.wire('clean_V2',{act:'stop'})?.(reply({}))
 v.page({op:'control',action:'Stop'},200,{ack:true})
 assert.equal(v.text(),'')
})

test('a large flat reply can be summarized without a synchronous scan to the last element',()=>{
 // A counter measures work deterministically, independently of processor speed.
 const v=visit(()=>0),points=Array(100000).fill(0)
 let touched=0
 Object.defineProperty(points,points.length-1,{get(){touched++;return 0}})
 v.wire('getMapSet_V2')(reply({subsets:points}))
 assert.equal(touched,0)
})

test('a full recorder skips shaping even an answer already in flight',()=>{
 const v=visit(()=>0),pending=v.wire('getBattery')
 for(let i=0;i<400;i++)v.page({op:'control',action:'Stop'},200,{ack:true})
 assert.ok(v.full())
 let touched=0
 const data={get value(){touched++;return 64}}
 pending?.(reply(data))
 v.wire('clean_V2',{act:'stop'})?.(reply(data))
 assert.equal(touched,0)
})

test('a malformed reply cannot make recording throw or change the next Stop',()=>{
 const v=visit(()=>0),stop=Object.freeze({act:'stop'})
 // Numeric coercion of this JSON value throws. The recording hook must absorb it.
 assert.doesNotThrow(()=>v.wire('getBattery')({errno:{toString:null}}))
 v.wire('clean_V2',stop)(reply({}))
 assert.match(v.text(),/ANSWER +clean_V2 code 0/)
 assert.deepEqual(stop,{act:'stop'})
})

test('renewal: protocol field names inside opaque schedule metadata are not protocol values',()=>{
 const v=visit(()=>0),map={mid:'7',rooms:[]},sid='18000000000001'
 const rows=[{sid,mid:'7',hour:8,minute:25,repeat:'0001000',enable:1,state:0,trigger:'app',
  content:{name:'clean',jsonStr:'{"router":"plan","content":{"type":"auto"}}'},
  rooms:[{code:43210}],info:{router:'876'}}]
 const {version,items}=schedules.list(rows,map)
 assert.ok(items[0].editable)
 const {name,data}=schedules.build(rows,map,{do:'toggle',confirm:true,sid,version,enabled:false})
 v.wire('getSched_V2')(reply(rows))
 v.wire(name,data)(reply({}))
 assert.doesNotMatch(v.text(),/43210|876/)
})
