'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {cloud,pack}=require('./map-mock.cjs')
const {subscribe}=require('./map-feed.cjs')
const {decode}=require('./geometry.cjs')
const {controller}=require('./server.cjs')
const {outlines}=require('./readings.cjs')
const pause=ms=>new Promise(r=>setTimeout(r,ms))
const ready=async test=>{for(let i=0;i<150;i++){if(test())return;await pause(20)}assert.fail('Feed timeout')}
const square='1;0,0;2000,0;2000,2000;0,2000;0,0'
const layers=[['1','0;0,0,1;50,0,1;80,0,3-1-0;100,0,1'],['2',square]]
const session={serverAddress:'mq-na.ecouser.net',serverPort:8883,username:'fake@ecouser',secret:'test',resource:'test',vacuum:{did:'fake',class:'delg6a',resource:'r'}}
function transport(){
 const client=new EventEmitter()
 const topics=[]
 client.end=()=>{client.ended=true}
 client.subscribe=(topic,opt,cb)=>{topics.push(topic);cb(null,[{qos:0}])}
 const config={interval:1,trust:()=>'synthetic',connect(url,opts){
  assert.equal(url,'mqtts://mq-na.ecouser.net:8883')
  client.options=opts;return client
 }}
 const send=(data,ts=Date.now(),topic=topics[0],retain=false)=>client.emit('message',topic,Buffer.from(JSON.stringify({header:{ts},body:{data}})),{retain})
 return {client,topics,config,send}
}
test('both layer encodings, explicit rings and separate wall strokes',()=>{
 const d=decode(pack(layers))
 assert.equal(d.lines.length,3)
 assert.deepEqual(d.lines[1].points,[[80,0],[100,0]])
 assert.ok(d.lines[2].closed)
 assert.deepEqual(decode({'2':[square]}).lines[0],d.lines[2])
 assert.equal(outlines(layers,[{id:'1'}])[0].points.length,5)
 const partial=decode([['2',square.slice(0,-4)]])
 assert.equal(partial.lines[0].closed,false)
 assert.equal(partial.partial,true)
 const cut='1;'+'0,0;'.repeat(510)+'1,2'
 assert.equal(decode([['2',cut]]).partial,true)
 for(const info of [[['2','1;0,0;9,z']],[],[['2',square,square]],[['2',square],['2',square]]])assert.throws(()=>decode(info))
})
test('no broker connection without a verified CA or valid device scope',()=>{
 let attempts=0
 const cfg={connect(){attempts++},trust(){throw Error()}}
 assert.match(subscribe(session,()=>{},cfg).snapshot().status,/verified CA/)
 for(const modified of [{serverAddress:'example.org'},{serverPort:1883},{vacuum:{...session.vacuum,did:'+'}}])
  assert.match(subscribe({...session,...modified},()=>{},{...cfg,trust:()=>true}).snapshot().status,/Unsupported/)
 assert.equal(attempts,0)
})
test('only selected Cube messages update the drawing, with no room query or write',async()=>{
 cloud.reset();cloud.data.getMapInfo_V2={mid:'7',using:1}
 const {client,config,send,topics}=transport()
 const {handle}=controller({clear(){}},null,true,(s,active)=>subscribe(s,active,config))
 await handle({op:'login',email:'test',password:'fake',country:'ca'})
 await handle({op:'select',index:0})
 client.emit('connect')
 assert.equal(client.options.rejectUnauthorized,true)
 assert.equal(client.options.ca,'synthetic')
 assert.deepEqual(topics,['iot/atr/onMapInfo_V2/fake/delg6a/r/j'])
 const data={mid:'7',info:pack(layers),outlineVer:'0'},ts=Date.now()
 send(data,ts,'iot/atr/onMapInfo_V2/other/delg6a/r/j')
 send(data,ts,topics[0],true)
 send({...data,serial:2});send({...data,using:0})
 const snapshot=since=>handle({op:'mapFeed',since})
 await pause(30);assert.equal((await snapshot()).revision,0)
 send(data,ts)
 let last
 await ready(()=>{return cloud.sent.includes('getMapInfo_V2')})
 last=await snapshot()
 assert.equal(last.drawing.lines.length,3)
 assert.equal(last.revision,1)
 assert.ok(!(await snapshot(1)).drawing)
 assert.equal(cloud.sent.includes('getMapSet_V2'),false)
 send(data,ts)
 send({...data,info:[['2',square]]},ts-1)
 await pause(50);assert.equal((await snapshot()).revision,1)
 send({...data,info:[['2',square]]},ts+10)
 await ready(()=>cloud.sent.filter(n=>n==='getMapInfo_V2').length===2)
 assert.equal((await snapshot()).revision,2)
 assert.equal((await snapshot()).drawing.lines.length,1)
 send({...data,mid:'8'},ts+20)
 await ready(()=>cloud.sent.filter(n=>n==='getMapInfo_V2').length===3)
 assert.equal((await snapshot()).revision,2)
 client.emit('connect');assert.equal(topics.length,2)
 await handle({op:'logout'})
 assert.ok(client.ended)
 assert.deepEqual(cloud.writes(),[])
})
test('a superseded device cannot deliver an in-flight map after teardown',async()=>{
 const {client,send,config}=transport()
 let resolve
 const blocked=new Promise(r=>{resolve=r})
 const feed=subscribe(session,()=>blocked,{...config,decode})
 client.emit('connect')
 send({mid:7,info:layers})
 await pause(20);feed.close();resolve('7');await pause(10)
 assert.equal(feed.snapshot().revision,0)
 assert.ok(!feed.snapshot().drawing)
})

test('quiet broker fallback reads actual outline geometry once, without a room list',async()=>{
 cloud.reset()
 cloud.data.getMapInfo_V2=q=>q.mid?{mid:'7',info:pack(layers)}:{mid:'7',using:1}
 const {handle,disconnect}=controller({clear(){}},null,true,(s,f,o)=>subscribe(s,f,{...o,trust(){throw Error('No CA')}}))
 await handle({op:'login',email:'test',password:'fake',country:'ca'})
 await handle({op:'select',index:0})
 let snapshot
 for(let i=0;i<100;i++){
  snapshot=await handle({op:'mapFeed'})
  if(snapshot.drawing)break
  await pause(20)
 }
 assert.equal(snapshot.drawing.source,'Map read')
 assert.equal(snapshot.drawing.lines.length,3)
 assert.equal(cloud.sent.filter(n=>n==='getMapInfo_V2').length,2)
 assert.deepEqual(cloud.writes(),[])
 disconnect()
})

test('a map read echo does not start a feedback loop',async()=>{
 const {client,send,config}=transport()
 const packet={mid:'7',info:layers}
 let checks=0
 const feed=subscribe(session,()=>{checks++;send(packet);return '7'},{...config,decode})
 client.emit('connect');send(packet)
 await ready(()=>feed.snapshot().revision===1)
 await pause(70)
 assert.equal(checks,1)
 feed.close()
})
