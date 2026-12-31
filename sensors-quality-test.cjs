'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {checks,project,charging}=require('./sensors.cjs')
const {job}=require('./readings.cjs')

test('same 23 read operations, no payloads or job identifiers in the detail report',()=>{
 assert.equal(Object.keys(checks).length,23)
 for(const [key,[command]] of Object.entries(checks)){
  assert.match(command,/^get/)
  assert.deepEqual(project(key,undefined),{})
 }
 const sample={state:'clean',cleanState:{motionState:'pause',content:{type:'spotArea',value:'2,3'}},did:'private'}
 assert.deepEqual(project('Cleaning',sample),{state:'clean','cleanState.motionState':'pause','cleanState.content.type':'spotArea',reading:'paused'})
 assert.equal(project('Cleaning',{state:'washing'}).reading,'washing')
 assert.equal(project('Cleaning',{state:'clean',cleanState:{motionState:'goCharging'}}).reading,'goCharging')
 assert.equal(job({state:'idle',trigger:'alert'}).state,'error')
 assert.equal(project('Cleaning',{state:'idle',trigger:'alert'}).reading,'error')
})
test('explicit clear, missing, malformed and active fault codes remain distinct',()=>{
 for(const code of [0,'0',[],['0',0]])assert.deepEqual(project('Faults',{code}),{code:[]})
 for(const code of [null,true,'-',{},[0,'bad'],[null],false,1.5])assert.deepEqual(project('Faults',{code}),{})
 for(const code of [101,'101',[0,'101',101,'bad']])assert.deepEqual(project('Faults',{code}),{code:[101]})
})
test('charging, station and drying states do not infer activity from an absent flag',()=>{
 for(const v of [null,2,'yes','true']){
  assert.equal(charging({state:'charging',isCharging:v}),undefined)
  assert.equal(project('Charging',{state:'charging',isCharging:v}).reading,undefined)
 }
 assert.equal(project('Station',{state:'0',content:{type:2}}).reading,'Idle')
 assert.equal(project('Station',{state:1,content:{type:'2'}}).reading,'Drying')
 assert.equal(project('Station',{state:1,content:{type:3}}).reading,'Self-cleaning')
 assert.equal(project('Station',{state:1,content:{type:'constructor'}}).reading,'Active')
 assert.equal(project('Station',{content:{type:2}}).reading,undefined)
 assert.equal(project('Mop drying',{status:'1'}).reading,'Drying')
 assert.equal(project('Mop drying',{status:2}).reading,'Idle')
 assert.equal(project('Mop drying',{status:0}).reading,undefined)
})
test('incomplete or invalid positions never become an apparent robot fix',()=>{
 for(const point of [{x:0},{y:0},{x:false,y:1},{x:0,y:100000},{x:1,y:2,invalid:'1'}]){
  assert.deepEqual(project('Position',{deebotPos:point,chargePos:[point]}),{})
 }
 assert.deepEqual(project('Position',{deebotPos:{x:'0',y:'-3.5',a:null},chargePos:[{x:0,y:0},{x:1,y:1}]}),{'deebotPos.x':0,'deebotPos.y':-3.5})
})
test('malformed percentages and negative stats are skipped, valid zero survives',()=>{
 for(const value of [-1,'101',false,null,'',100.5,' 8 '])assert.deepEqual(project('Battery',{value,isLow:'no'}),{})
 assert.deepEqual(project('Battery',{value:102,level:0,isLow:'1'}),{level:0,isLow:'1'})
 assert.deepEqual(project('Coverage',{area:-1,time:0,type:'auto'}),{time:0,type:'auto'})
 assert.deepEqual(project('Water',{type:1,sweepType:0}),{type:1,sweepType:0})
 assert.deepEqual(project('Lifetime',{time:'-5',area:false,count:'0'}),{count:'0'})
 assert.deepEqual(project('Pattern',{enable:'0'}),{enable:'0',setting:'Quick'})
})
test('duplicate filter aliases cannot hide the lower remaining life',()=>{
 const entries=[{type:'heap',left:0,total:10},{type:'filter',left:9,total:10},{type:'unitCare',left:6,total:10},{type:'dModule',left:1,total:10},{type:['brush'],left:5,total:10}]
 for(const order of [entries,entries.toReversed()])assert.deepEqual(project('Consumables',order),{Filter:0,'Unit care':60,'Air freshener':10})
})
