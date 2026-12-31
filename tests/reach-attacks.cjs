'use strict'
// Run node --test tests/recheck-reach.cjs. All measurements are synthetic millimetres.
// A failed assertion means the proposed safety property is absent.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {editor,reach}=require('../zone-edit.cjs')
const den={room:'1',closed:true,points:[[0,0],[5000,0],[5000,4000],[0,4000],[0,0]]}
const wall={room:null,closed:false,points:[[1200,0],[1200,1300]]}
const cross=[0,1200,1300,1200]
const notch=width=>({...den,points:[[0,0],[1200-width/2,0],[1200-width/2,1300],
 [1200+width/2,1300],[1200+width/2,0],...den.points.slice(1)]})
function home(lines=[den],zones=[]){
 const f={mid:'7',dock:{x:500,y:500},zones:structuredClone(zones),writes:[]}
 const api=editor({
  floor:()=>({mid:f.mid,lines}),map:async()=>({mid:f.mid}),refresh(){},
  async read(name,{type}){
   if(name==='getPos_V2')return {mid:f.mid,chargePos:[f.dock],deebotPos:f.dock}
   assert.equal(name,'getMapSet_V2')
   return {mid:f.mid,type,subsets:structuredClone(type==='vw'?f.zones:[])}
  },
  async send(name,d){
   f.writes.push({name,act:d.act,mid:d.mid})
   if(d.act==='add')f.zones.push(['9',...JSON.parse(d.value).map(v=>v+(f.round||0))])
   if(d.act==='del')f.zones=f.zones.filter(z=>z[0]!==d.mssid)
  }})
 f.change=async q=>{
  const {go,dock}=await api.list()
  try{
   const reply=await api.change({kind:'go',was:go,dock,...q},{
    resting:async()=>{f.onRest?.();return true},current:()=>true
   })
   return reply.result
  }catch(err){if(!err.userMessage)throw err;return 'blocked'}
 }
 return f
}
async function reject(f,q={act:'add',line:cross}){
 const status=await f.change(q)
 assert.deepEqual(f.writes,[],status+' '+JSON.stringify(f.writes))
}
test('R1 a reported interior wall and a no-go line close the dock corner',async()=>{
 // The south and west sides are exterior walls. The partition and the proposed
 // line meet at (1200,1200), leaving no exit even for a point-sized body.
 await reject(home([den,wall]))
})
test('R2 a narrow wall notch remains solid when it lies between grid samples',async()=>{
 await reject(home([notch(40)]))
})
test('R3 with wall data alone, unknown reach cannot certify a new barrier',async()=>{
 const lines=[wall,{room:null,closed:false,points:[[0,2000],[0,0],[2000,0]]}]
 assert.equal(reach([500,500],[],lines),null)
 await reject(home(lines))
})
test('R4 two floors with identical zone lists are still different floors',async()=>{
 const f=home([den],[['1',2100,500,3100,500]])
 f.onRest=()=>{f.mid='8'}
 await reject(f,{act:'remove',id:'1'})
})
test('R5 a dock location that changes during the idle check invalidates clearance',async()=>{
 const f=home()
 f.onRest=()=>{f.dock={x:500,y:1200}}
 await reject(f)
})
test('R6 do not confirm a rounded addition that is now inside the clearance margin',async()=>{
 const f=home()
 f.round=-30
 const status=await f.change({act:'add',line:[1010,100,1010,2000]})
 assert.ok(f.writes.length<=1)
 // Requested 510 mm from the dock. The simulated Cube stored it 480 mm away.
 assert.notEqual(status,'saved')
})
test('R7 controls: block a broad notch but allow a 600 mm opening',async()=>{
 await reject(home([notch(200)]))
 const f=home([notch(200)])
 assert.equal(await f.change({act:'add',line:[0,1200,500,1200]}),'saved')
 assert.deepEqual(f.writes,[{name:'setMapSubSet',act:'add',mid:'7'}])
})
test('R8 controls: a stable ID on the original map can be deleted once',async()=>{
 const f=home([den],[['1',2100,500,3100,500]])
 assert.equal(await f.change({act:'remove',id:'1'}),'saved')
 assert.deepEqual(f.writes,[{name:'setMapSubSet',act:'del',mid:'7'}])
})
