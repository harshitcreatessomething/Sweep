'use strict'
// Run from the repository root with node --test tests/cube-schedule.cjs
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {read,newSid,list,build,result}=require('../cube-schedule.cjs')
const sid='18111111111112',next='18111111111113'
const map={mid:'floor-1',rooms:[{id:'0',name:'Hall'},{id:'3',name:'Den'}]}
const plan={router:'plan',bdTaskID:'extra',content:{type:'spotArea',value:'3,0',subtype:'0',areaName:'Den',power:2}}
const row={sid,mid:map.mid,repeat:'1000001',hour:4,minute:7,enable:0,state:0,trigger:'app',index:4,mapNickName:'Private',
 content:{name:'clean',extra:[1,2],jsonStr:JSON.stringify(plan,null,2)},future:{key:1}}
const draft={time:'08:05',days:[1,5],rooms:null}
const change=(rows,doWhat,fields={})=>({version:list(rows,map).version,confirm:true,do:doWhat,...fields})
const edit=change([row],'edit',{...draft,sid,rooms:['3','0']})
const add=change([],'add',draft)
const remove=change([row],'delete',{sid})
const toggle=change([row],'toggle',{sid,enabled:true})
const rejects=(rows,request,id=next,floor=map,code='INVALID')=>assert.throws(()=>build(rows,floor,request,id),{code})

test('getSched_V2 is type 1 and never infers an empty list from a missing reply',()=>{
 assert.deepEqual(read(),{name:'getSched_V2',data:{type:1}})
 for(const data of [null,undefined,{},false,{data:[]},{code:0},'[]'])assert.throws(()=>list(data,map),{code:'UNREADABLE'})
 assert.deepEqual(list([],map).items,[])
 assert.equal(list([],map).canAdd,true)
})
test('a fresh add ID is 13 digits of milliseconds and one injected digit, collision checked',()=>{
 assert.equal(newSid(1811111111111,2),sid)
 for(const [ms,d] of [[1,0],[1811111111111,-1],[1811111111111,10],[1811111111111,'1']])assert.throws(()=>newSid(ms,d))
 rejects([row],change([row],'add',draft),sid)
 for(const invalid of ['1','a'.repeat(14),+sid,null])rejects([],add,invalid)
})
test('whole home add matches the V2 shape and contains no clock, account or map metadata',()=>{
 assert.deepEqual(build([],map,add,sid),{name:'setSched_V2',data:{
  act:'add',mid:map.mid,sid,enable:1,state:0,trigger:'app',hour:8,minute:5,repeat:'0100010',
  content:{name:'clean',jsonStr:'{"router":"plan","content":{"type":"auto"}}'}
 }})
})
test('all 127 nonempty weekday combinations round trip Sunday first, including midnight and 23:59',()=>{
 for(let mask=1;mask<128;mask++){
  const days=[0,1,2,3,4,5,6].filter(d=>mask&(1<<d))
  const time=mask%2?'00:00':'23:59'
  const {act,...saved}=build([],map,{...add,time,days:[...days].reverse()},sid).data
  assert.equal(saved.repeat,mask.toString(2).padStart(7,'0').split('').reverse().join(''))
  const item=list([saved],map).items[0]
  assert.deepEqual(item.days,days);assert.equal(item.time,time);assert.equal(item.enabled,true)
 }
})
test('room zero is valid, ordered and distinct from whole home',()=>{
 const {data}=build([],map,{...add,rooms:['3','0']},sid)
 assert.deepEqual(JSON.parse(data.content.jsonStr),{router:'plan',content:{type:'spotArea',value:'3,0',subtype:'0',areaName:''}})
})
test('the public list omits raw account and device metadata, including unknown plan fields',()=>{
 const view=list([row],map)
 assert.deepEqual(view.items,[{sid,time:'04:07',days:[0,6],enabled:false,rooms:['3','0'],editable:true}])
 assert.doesNotMatch(JSON.stringify(view),/Private|future|bdTaskID|mapNickName|jsonStr|floor-1/)
})
test('time and toggle edits preserve the exact stored plan, disabled state and unknown fields',()=>{
 const original=structuredClone(row)
 const edited=build([row],map,edit).data
 assert.deepEqual(edited,{...row,act:'mod',hour:8,minute:5,repeat:'0100010'})
 assert.deepEqual(build([row],map,toggle).data,{...row,act:'mod',enable:1})
 edited.future.key=99
 assert.deepEqual(row,original)
})
test('room changes preserve extensions and whole home removes only room parameters',()=>{
 for(const rooms of [['0'],null]){
  const {data}=build([row],map,{...edit,rooms})
  const target=rooms?{...plan.content,value:'0'}:{type:'auto',power:2}
  assert.deepEqual(JSON.parse(data.content.jsonStr),{...plan,content:target})
  assert.deepEqual(data.content.extra,[1,2]);assert.equal(data.enable,0)
 }
})
test('delete has exactly the reviewed sid and act',()=>{
 assert.deepEqual(build([row],map,remove),{name:'setSched_V2',data:{act:'del',sid}})
})
test('a re-read detects changed hidden fields, a changed plan string, map, room, removed or replaced row',()=>{
 for(const request of [remove,toggle,edit]){
  for(const rows of [[],[{...row,sid:next}],[{...row,future:{key:2}}],[{...row,content:{...row.content,jsonStr:JSON.stringify(plan)}}],
    [row,{...row,sid:next}],[row,row]])rejects(rows,request,next,map,'STALE')
  for(const changed of [{...map,mid:'other'},{...map,rooms:[]},{...map,rooms:[{id:'0',name:'Study'},map.rooms[1]]}])
   rejects([row],request,next,changed,'STALE')
  rejects([row],{...request,sid:next},next,map,'STALE')
 }
 assert.deepEqual(list([Object.fromEntries(Object.entries(row).reverse())],map),list([row],map))
})
test('missing or ambiguous active map cannot arm a write',()=>{
 for(const m of [undefined,{mid:'0'},{mid:NaN},{mid:-1},{mid:Infinity},{mid:['1']},{...map,rooms:[map.rooms[0],map.rooms[0]]}]){
  const v=list([row],m)
  assert.equal(v.canAdd,false);assert.equal(v.items[0].editable,false)
  assert.throws(()=>build([row],m,{...remove,version:v.version}),{code:'STALE'})
 }
})
test('bad plans, unknown commands, duplicate IDs and malformed rows are never editable',()=>{
 for(const jsonStr of ['{','null','{}','{"router":"plan","content":{"type":"auto","type":"auto"}}',
   ...[{type:'custom'},{type:'spotArea',value:''},{type:'spotArea',value:'3,3'},{type:'auto',value:'3'}].map(content=>JSON.stringify({router:'plan',content}))]){
  const rows=[{...row,content:{name:'clean',jsonStr}}]
  assert.equal(list(rows,map).unsupported,1)
  rejects(rows,change(rows,'delete',{sid}),next,map,'STALE')
 }
 for(const rows of [[null],[{}],[row,row],[row,{...row,sid:+sid}],...[{sid:1},{enable:2},{repeat:'000000'},{minute:60},{hour:-1},{content:{...row.content,name:'other'}}].map(x=>[{...row,...x}])]){
  const view=list(rows,map)
  assert.equal(view.canAdd,false);assert.equal(view.unsupported,rows.length);assert.deepEqual(view.items,[])
  rejects(rows,change(rows,'toggle',{sid,enabled:true}),next,map,'STALE')
 }
})
test('the browser cannot supply wire fields, a new ID, a raw plan or an unconfirmed change',()=>{
 for(const extra of [{confirm:1},{confirm:false},{do:'mod'},{mid:'2'},{act:'del'},{sid},{enabled:false},{content:row.content},{trigger:'x'},{room:'0'}])
  rejects([],{...add,...extra})
 for(const enabled of [false,0,1,'true',null])rejects([row],{...toggle,enabled})
 rejects([row],{...edit,time:'04:07',days:[6,0]})
 rejects([row],{...remove,time:'07:00'})
})
test('no empty room fallback, duplicate days, noncanonical numbers, invalid time, or out-of-map IDs',()=>{
 for(const rooms of [[],[''],['3','3'],['1'],[0],['3,0'],['03'],['3 '],{},undefined])rejects([],{...add,rooms})
 for(const time of ['8:00','24:00','00:60','-1:00','08:05Z',805])rejects([],{...add,time})
 for(const days of [[],['1'],[0,0],[7],[-1],[0.5],null])rejects([],{...add,days})
 const many={mid:'1',rooms:Array.from({length:13},(_,i)=>({id:String(i),name:'Room '+i}))}
 const request={...add,version:list([],many).version,rooms:many.rooms.map(r=>r.id)}
 rejects([],request,sid,many)
 assert.equal(build([],many,{...request,rooms:request.rooms.slice(0,12)},sid).data.act,'add')
})
test('readback reflects what is actually stored with no reliance on a successful write reply',()=>{
 const cmd=build([],map,add,sid)
 const {act,...saved}=cmd.data
 assert.equal(result(cmd,[{...saved,index:3,mapNickName:'Room'}],map).outcome,'confirmed')
 assert.equal(result(cmd,[{...saved,enable:0}],map).outcome,'different')
 assert.equal(result(cmd,[],map).outcome,'different')
 assert.deepEqual(result(cmd,{code:0},map),{outcome:'unknown'})
 const del=build([row],map,remove)
 assert.equal(result(del,[row],map).outcome,'different')
 assert.equal(result(del,[],map).outcome,'confirmed')
 assert.equal(result(del,[null],map).outcome,'unknown')
 const mod=build([row],map,toggle)
 assert.equal(result(mod,[{...row,enable:1,future:{}}],map).outcome,'different')
 assert.equal(result(mod,[{...row,enable:1}],map).outcome,'confirmed')
})
test('a changed floor revision invalidates a reviewed plan even if all IDs and names survived',()=>{
 const a={...map,revision:3},b={...map,revision:4}
 const version=list([row],a).version
 for(const request of [edit,toggle,remove])rejects([row],{...request,version},next,b,'STALE')
})
test('retargeting rooms preserves unknown JSON numbers outside JavaScript precision',()=>{
 const raw='{"router":"plan","content":{"type":"auto","vendor":1e-350},"extra":9007199254740993}'
 const stored={...row,content:{name:'clean',jsonStr:raw}}
 const command=build([stored],map,{...edit,version:list([stored],map).version})
 assert.match(command.data.content.jsonStr,/"vendor":1e-350/)
 assert.match(command.data.content.jsonStr,/"extra":9007199254740993/)
 const changed={...command.data,content:{...command.data.content,jsonStr:command.data.content.jsonStr.replace('1e-350','0')}}
 assert.equal(result(command,[changed],map).outcome,'different')
})
test('a one-time Yeedi schedule stays visible and read-only without blocking a weekly addition',()=>{
 const once={...row,repeat:'0000000'},rows=[once]
 const {items,canAdd,unsupported,version}=list(rows,map)
 assert.equal(canAdd,true);assert.equal(unsupported,0)
 assert.deepEqual(items,[{sid,time:'04:07',days:[],enabled:false,rooms:['3','0'],editable:false,once:true,onMap:true}])
 assert.equal(list(rows,{...map,mid:'other'}).items[0].onMap,false)
 for(const request of [edit,toggle,remove])rejects(rows,{...request,version},next,map,'STALE')
 assert.equal(build(rows,map,{...add,version},next).data.act,'add')
 assert.deepEqual(rows,[{...row,repeat:'0000000'}])
})
test('the panel is live-only and every runtime dependency is in the hosted image',()=>{
 const fs=require('node:fs'),page=require('../web-page.cjs')
 const file=name=>fs.readFileSync(require('node:path').join(__dirname,'..',name),'utf8')
 assert.deepEqual(file('web-schedule.js').match(/\/\*(LIVE_ONLY|END_LIVE)\*\//g),['/*LIVE_ONLY*/','/*END_LIVE*/'])
 assert.match(page.page(),/const schedulePanel=/)
 assert.doesNotMatch(page.demo(),/schedulePart|schedulePanel|cubeSchedule|setSched_V2/)
 for(const name of ['cube-schedule.cjs','web-schedule.js']){
  assert.ok(file('Dockerfile').split('\n').some(line=>line.startsWith('COPY ')&&line.split(' ').includes(name)))
  assert.ok(file('.dockerignore').split(/\r?\n/).includes('!'+name))
 }
})
