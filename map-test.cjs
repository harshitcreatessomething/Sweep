'use strict'
// Synthetic map, planner and sensor-state tests. No account, network or robot.
const {test,beforeEach}=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path'),http=require('node:http'),zlib=require('node:zlib')
const {fork}=require('node:child_process'),{Worker}=require('node:worker_threads')
const {cloud,chain,pack,packets}=require('./map-mock.cjs')
const {rooms,optimize,unpack}=require('./planner.cjs')
const {charging,project}=require('./sensors.cjs')
const {controller}=require('./server.cjs')

beforeEach(()=>cloud.reset())
const active={getMapInfo_V2:{mid:'7',using:1}}
// Reads straight from an object, without the controller.
const load=data=>rooms(async(name,args)=>{
 const value=data[name]
 if(value instanceof Error)throw value
 return typeof value==='function'?value(args):value??{}
})
const loadSet=set=>load({...active,getMapSet_V2:set})
const refused=(promise,pattern)=>assert.rejects(promise,e=>{assert.match(e.userMessage??'no user message: '+e,pattern);return true})

async function connected(){
 const c=controller({clear(){}})
 await c.handle({op:'login',country:'ca',email:'test',password:'fake'})
 await c.handle({op:'select',index:0})
 cloud.sent.length=0
 return c
}
const setMap=(mid,list)=>{
 cloud.data.getMapInfo_V2={mid,using:1}
 cloud.data.getMapSet_V2={mid,type:'ar',serial:1,subsets:pack(list)}
}
async function withRooms(list=chain(4)){
 setMap('7',list)
 const {handle}=await connected(),map=await handle({op:'rooms'})
 cloud.sent.length=0
 return {handle,map,job:{op:'roomStart',ids:['2','1'],mid:map.mid,signature:JSON.stringify(map.rooms)}}
}

// ---------------------------------------------------------------- packets

test('complete packets load in any order, numbered from 0 or 1',async()=>{
 const list=chain(6),parts=packets(list),expected=(await loadSet({mid:'7',type:'ar',serial:1,subsets:pack(list)})).rooms
 assert.equal(expected.length,6)
 for(const set of [parts,[parts[2],parts[0],parts[1]],parts.map(p=>({...p,index:p.index+1}))]){
  assert.deepEqual((await loadSet({packets:set})).rooms,expected)
  assert.deepEqual((await loadSet(set)).rooms,expected)
 }
})

test('incomplete, duplicate and mixed packets never yield rooms',async()=>{
 const [a,b,c]=packets(chain(6))
 const cases={
  none:[],
  'first missing':[b,c],'middle missing':[a,c],'last missing':[a,b],
  'duplicate in place of a packet':[a,b,b],'duplicate added':[a,b,c,b],'whole batch twice':[a,b,c,a,b,c],
  'another batch':[a,{...b,batid:'batch-b'},c],'no batch id':[a,b,c].map(({batid,...p})=>p),
  'another floor':[a,{...b,mid:'8'},c],'every packet from another floor':[a,b,c].map(p=>({...p,mid:'8'})),
  'another layer':[a,{...b,type:'vw'},c],'wrong count':[a,b,c].map(p=>({...p,serial:4})),
  'empty part':[a,{...b,subsets:''},c],'index out of range':[a,b,{...c,index:3}],'starts at 2':[a,b,c].map(p=>({...p,index:p.index+2})),
  'null packet':[a,null,c]
 }
 for(const [name,set] of Object.entries(cases))await assert.rejects(loadSet({packets:set}),e=>{assert.match(e.userMessage??'',/Incomplete room packets/,name);return true},name)
 // One part of a batch, delivered as a plain response.
 await refused(loadSet(a),/Waiting for complete room data/)
})

test('a truncated or damaged room list is refused or decodes exactly',async()=>{
 const list=chain(8),text=pack(list),bytes=Buffer.from(text,'base64')
 const check=(value,name)=>{let got;try{got=unpack(value)}catch(e){return assert.ok(e.userMessage,name+': '+e)}assert.deepEqual(got,list,name)}
 for(let n=0;n<text.length;n++)check(text.slice(0,n),'cut at '+n)
 for(let i=0;i<bytes.length;i++){const copy=Buffer.from(bytes);copy[i]^=0xff;check(copy.toString('base64'),'byte '+i)}
 await refused(loadSet({mid:'7',type:'ar',subsets:'[["1","Zone'}),/cut off/)
})

test('unusable room rows are refused',async()=>{
 const set=subsets=>loadSet({mid:'7',type:'ar',subsets})
 await refused(set([]),/No usable rooms/)
 await refused(set(chain(81)),/No usable rooms/)
 await refused(set([['1','A'],['1','B']]),/Duplicate room IDs/)
 for(const id of ['',null,'1,2','-1',1.5,'1 ',['1'],'123456789'])await refused(set([[id,'A']]),/Unrecognized room ID/)
 await refused(set([null]),/Unrecognized room ID/)
})

test('room names are cleaned and links stay inside the map',async()=>{
 const map=await loadSet({mid:'7',type:'ar',subsets:[['3','\u202eDen\u0000',0,'1-2-2-3-99-x'],['1','Café',0,'3'],['2','den',0,'']]})
 assert.deepEqual(map.rooms.map(r=>[r.id,r.name,r.links]),[['1','Café',['3']],['2','den #2',[]],['3','Den #3',['1','2']]])
})

// ---------------------------------------------------------------- active floor

test('the active floor is resolved without guessing',async()=>{
 const set=args=>({mid:args.mid,type:'ar',subsets:chain(2)})
 const mid=async data=>(await load({...data,getMapSet_V2:set})).mid
 const pos={mid:'9',deebotPos:{x:1,y:2,invalid:0}}
 assert.equal(await mid(active),'7')
 assert.equal(await mid({getMapInfo_V2:{mid:'7',using:0},getCachedMapInfo:{info:[{mid:'7',using:0},{mid:'8',using:1}]}}),'8')
 assert.equal(await mid({getMapInfo_V2:Error('offline'),getCachedMapInfo:Error('offline'),getPos_V2:pos}),'9')
 await refused(mid({getCachedMapInfo:{info:[{mid:'7',using:1},{mid:'8',using:1}]},getPos_V2:pos}),/Multiple active maps/)
 // Position repeats a floor that the map list calls inactive.
 await refused(mid({getMapInfo_V2:{mid:'9',using:0},getPos_V2:pos}),/one active map ID/)
 for(const bad of ['0',0,'',null,'a b',{},'x'.repeat(65)])await refused(mid({getMapInfo_V2:{mid:bad,using:1}}),/one active map ID/)
})

test('a floor change before room cleaning sends no command',async()=>{
 const {handle,job}=await withRooms()
 setMap('8',chain(4)) // Same rooms, other floor.
 await refused(handle(job),/Map changed/)
 cloud.data.getMapInfo_V2={mid:'7',using:1} // Changes between the two map reads.
 await refused(handle(job),/incomplete or has changed/)
 assert.deepEqual(cloud.writes(),[])
})

test('stale rooms are refused and send no command',async()=>{
 const {handle,job}=await withRooms(),edit=change=>{const list=chain(4);change(list);return list}
 const changes={
  'id replaced':l=>l[1][0]='9','room removed':l=>l.pop(),'room added':l=>l.push(['5','New','0','4',4,'0','0']),
  renamed:l=>l[1][1]='Other','link changed':l=>l[0][3]='','center moved':l=>l[2][5]='999','ids swapped':l=>{l[0][0]='2';l[1][0]='1'}
 }
 for(const [name,change] of Object.entries(changes)){
  setMap('7',edit(change))
  await assert.rejects(handle(job),e=>{assert.match(e.userMessage??'',/Map changed/,name);return true},name)
 }
 setMap('7',chain(4))
 for(const ids of [[],['9'],['1','1'],['1,2'],[1],'1',null,chain(13).map(r=>r[0])])await refused(handle({...job,ids}),/Select 1–12 rooms/)
 assert.deepEqual(cloud.writes(),[])
 // The same request still works once the map matches again.
 assert.deepEqual(await handle(job),{ack:true})
 assert.deepEqual(cloud.writes(),['clean_V2'])
 assert.deepEqual(cloud.sent.slice(-4),['getMapInfo_V2','getMapSet_V2','getCleanInfo_V2','clean_V2'])
})

test('the signature ignores the order of rooms and links',async()=>{
 const {handle,job}=await withRooms(),list=chain(4).reverse().map(r=>[r[0],r[1],r[2],r[3].split('-').reverse().join(','),...r.slice(4)])
 setMap('7',list)
 assert.deepEqual(await handle(job),{ack:true})
})

test('a floor change during the access check is reported',async()=>{
 const {handle,job}=await withRooms()
 let reads=0
 cloud.data.getMapInfo_V2=()=>({mid:++reads>1?'8':'7',using:1})
 cloud.data.getMapSet_V2=args=>({mid:args.mid,type:args.type,serial:1,subsets:pack(chain(4))})
 await refused(handle({...job,op:'audit'}),/Map changed during access check/)
 assert.deepEqual(cloud.writes(),[])
})

// ---------------------------------------------------------------- missing map

test('basic commands work while the map is missing',async()=>{
 for(const outage of [()=>{},()=>['getMapInfo_V2','getCachedMapInfo','getPos_V2','getMapSet_V2'].forEach(n=>cloud.down.add(n))]){
  cloud.reset();outage()
  const {handle,monitor}=await connected()
  await refused(handle({op:'rooms'}),/one active map ID/)
  assert.deepEqual(await handle({op:'read'}),{battery:64,clean:'idle',dock:'charging',monitor:null})
  for(const action of ['Start','Pause','Resume','Stop','Dock'])assert.deepEqual(await handle({op:'act',action}),{ack:true},action)
  assert.deepEqual(cloud.writes(),['clean_V2','clean_V2','clean_V2','clean_V2','charge'])
  const {monitor:health}=await monitor()
  assert.equal(health.built,false);assert.equal(health.localized,false)
 }
})

// ---------------------------------------------------------------- unknown states

test('unknown robot states never allow a new job',async()=>{
 const {handle,job}=await withRooms()
 for(const info of [{},{state:'somethingNew'},{state:null},{state:3},{status:'clean'}]){
  cloud.data.getCleanInfo_V2=info
  await refused(handle(job),/idle/);await refused(handle({op:'act',action:'Start'}),/idle/);await refused(handle({op:'profile',profile:'Daily'}),/idle/)
 }
 cloud.down.add('getCleanInfo_V2')
 await assert.rejects(handle(job));await assert.rejects(handle({op:'act',action:'Start'}))
 assert.deepEqual(cloud.writes(),[])
 // Stopping never needs a known state.
 for(const action of ['Pause','Stop','Dock'])assert.deepEqual(await handle({op:'act',action}),{ack:true},action)
})

test('unknown dock states never count as docked',async()=>{
 const {handle}=await connected()
 for(const dock of [{},{isCharging:2},{isCharging:'yes'},{isCharging:null},{state:'somethingNew'}]){
  assert.notEqual(charging(dock),'charging')
  cloud.data.getChargeState=dock
  for(const action of ['Empty','Wash','Dry'])await refused(handle({op:'act',action}),/Dock the robot/)
 }
 assert.deepEqual(cloud.writes(),[])
})

test('unknown map health is not confirmed',async()=>{
 const {monitor}=await connected()
 for(const [map,location] of [[{state:'built',progress:99},{state:'required'}],[{state:'somethingNew',progress:100},{state:'OK'}],[{},{}]]){
  cloud.data.getMapState=map;cloud.data.getRelocationState=location
  const {monitor:health}=await monitor()
  assert.equal(health.built,false);assert.equal(health.localized,false)
 }
})

test('diagnostics keep only known, plain fields',()=>{
 assert.deepEqual(project('Cleaning',{state:'somethingNew',did:'x',content:{type:'auto',value:'1,2'}}),{state:'somethingNew','content.type':'auto'})
 for(const state of [{a:1},['a'],'<b>x</b>','x'.repeat(31),NaN,null])assert.deepEqual(project('Cleaning',{state}),{})
 assert.deepEqual(project('Pattern',{enable:7}),{enable:7}) // Reported, but never named Quick or Full.
})

// ---------------------------------------------------------------- planner

// Independent check: breadth-first distances and every possible order.
function distances(list){
 const near=new Map(list.map(r=>[r.id,new Set()]))
 for(const r of list)for(const id of r.links){near.get(r.id).add(id);near.get(id).add(r.id)}
 return new Map(list.map(({id})=>{
  const seen=new Map([[id,0]]),queue=[id]
  for(const at of queue)for(const next of near.get(at))if(!seen.has(next)){seen.set(next,seen.get(at)+1);queue.push(next)}
  return [id,seen]
 }))
}
function score(order,base,focus,dist){
 let at=base,travelled=0,priority=0,delay=0
 for(const id of order){travelled+=dist.get(at).get(id);delay+=travelled;if(focus.includes(id))priority+=travelled;at=id}
 return [travelled+dist.get(at).get(base),priority,delay]
}
const compare=(a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]
function*orders(ids){if(!ids.length)yield [];for(const id of ids)for(const rest of orders(ids.filter(x=>x!==id)))yield [id,...rest]}
function random(seed){return n=>{seed=seed+0x6d2b79f5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)%n}}
function connectedMap(count,extra,pick){
 const list=Array.from({length:count},(_,i)=>({id:String(i+1),links:[]}))
 for(let i=1;i<count;i++)list[i].links.push(list[pick(i)].id)
 for(let i=0;i<extra;i++){const a=list[pick(count)],b=list[pick(count)];if(a!==b&&!a.links.includes(b.id))a.links.push(b.id)}
 return list
}
const shuffle=(list,pick)=>{const out=[...list];for(let i=out.length-1;i>0;i--){const j=pick(i+1);[out[i],out[j]]=[out[j],out[i]]}return out}

test('planner matches brute force on 600 small connected maps',()=>{
 const pick=random(57)
 for(let run=0;run<600;run++){
  const list=connectedMap(2+pick(7),pick(5),pick),all=list.map(r=>r.id),dist=distances(list)
  const ids=shuffle(all,pick).slice(0,1+pick(Math.min(6,all.length))),base=all[pick(all.length)],focus=ids.filter(()=>pick(3)===0)
  const name=JSON.stringify({run,list,ids,base,focus})
  const plan=optimize(list,ids,base,focus),before=score(ids,base,focus,dist),after=score(plan.ids,base,focus,dist)
  let best=before
  for(const order of orders(ids)){const s=score(order,base,focus,dist);if(compare(s,best)<0)best=s}
  assert.deepEqual([...plan.ids].sort(),[...ids].sort(),name)
  assert.deepEqual(after,best,name)
  assert.deepEqual([plan.before,plan.arrivalBefore,plan.after,plan.arrivalAfter],[before[0],before[2],best[0],best[2]],name)
  assert.deepEqual([plan.priorityBefore,plan.priorityAfter],focus.length?[before[1],best[1]]:[undefined,undefined],name)
  if(compare(before,best)===0)assert.deepEqual(plan.ids,ids,'keeps an order that is already best '+name)
 }
})

test('planner is exact at the 12-room and 80-room limits',()=>{
 // On a tree, the shortest round trip crosses each needed doorway exactly twice.
 const pick=random(12)
 for(let run=0;run<3;run++){
  const list=connectedMap(80,0,pick),ids=shuffle(list.map(r=>r.id),pick).slice(0,12),needed=new Set()
  for(let id of ids)while(id!=='1'){needed.add(id);id=list[Number(id)-1].links[0]}
  assert.equal(optimize(list,ids,'1').after,2*needed.size)
 }
})

test('planner refuses routes that it cannot measure',()=>{
 const list=[{id:'1',links:['2']},{id:'2',links:[]},{id:'3',links:['4']},{id:'4',links:[]}]
 assert.equal(optimize(list,['2'],'1').after,2) // A link listed by one side only.
 for(const args of [[['2','3'],'1'],[['2'],'3']])assert.throws(()=>optimize(list,...args),/Incomplete doorway connections/)
 for(const args of [[[],'1'],[['2'],'9'],[['2'],undefined],[['9'],'1'],[['2','2'],'1']])assert.throws(()=>optimize(list,...args),/Select a base/)
 assert.throws(()=>optimize(list,['2'],'1',['1']),/priority rooms/)
})

// ---------------------------------------------------------------- regressions

test('Stop and Pause work after a failed battery read',async()=>{
 const {handle}=await connected()
 cloud.data.getCleanInfo_V2={state:'clean'}
 cloud.down.add('getBattery')
 await assert.rejects(handle({op:'read'}))
 for(const action of ['Pause','Stop'])assert.deepEqual(await handle({op:'act',action}),{ack:true},action)
})

test('Stop is accepted while a slow read is running',async()=>{
 const child=fork(path.join(__dirname,'server.cjs'),{silent:true,execArgv:['-r',path.join(__dirname,'map-mock.cjs')],
  env:{...process.env,SWEEP_TEST:'1',SWEEP_MANAGED:'',SWEEP_MOCK:JSON.stringify({slow:{getMapInfo_V2:2000}})}})
 try{
  const url=await new Promise((resolve,reject)=>{
   let text=''
   child.stdout.on('data',d=>{const m=/http:\/\/127\.0\.0\.1:\d+\/\S+/.exec(text+=d);if(m)resolve(new URL(m[0]))})
   child.once('exit',()=>reject(Error('Test server exited')))
  })
  const post=body=>new Promise((resolve,reject)=>{
   const req=http.request({host:url.hostname,port:url.port,path:'/api',method:'POST',headers:{'Content-Type':'application/json',Origin:url.origin,'X-Sweep-Session':url.pathname.slice(1)}},res=>{
    let text='';res.on('data',d=>text+=d);res.on('end',()=>resolve(JSON.parse(text)))
   })
   req.on('error',reject);req.end(JSON.stringify(body))
  })
  await post({op:'login',country:'ca',email:'test',password:'fake'})
  const {battery,binding}=await post({op:'select',index:0})
  assert.equal(battery,64)
  const slow=post({op:'rooms',binding})
  await new Promise(resolve=>setTimeout(resolve,300))
  const wrong=await post({op:'act',action:'Stop',binding:'wrong'})
  assert.ok(wrong.error)
  const first=await Promise.race([slow.then(()=>'rooms'),post({op:'act',action:'Pause',binding})])
  assert.deepEqual(first,{ack:true})
  const answer=await post({op:'act',action:'Stop',binding})
  await slow
  assert.deepEqual(answer,{ack:true})
 }finally{child.kill()}
})

test('a badly truncated room list is refused and does not hang',async()=>{
 const worker=new Worker("const {parentPort,workerData}=require('worker_threads'),{unpack}=require(workerData.file);try{unpack(workerData.text)}catch(e){parentPort.postMessage(e.userMessage)}",
  {eval:true,resourceLimits:{maxOldGenerationSizeMb:256},workerData:{file:path.join(__dirname,'planner.cjs'),text:pack(chain(4)).slice(0,25)}})
 let timer
 try{
  const message=await Promise.race([
   new Promise((resolve,reject)=>{worker.once('message',resolve);worker.once('error',reject)}),
   new Promise(resolve=>{timer=setTimeout(resolve,8000,'still decoding after 8 seconds')})
  ])
  assert.match(message,/could not be decoded|Unsupported room data/)
 }finally{clearTimeout(timer);await worker.terminate()}
})

test('an invalid position does not choose the active floor',async()=>{
 await refused(load({getPos_V2:{mid:'9',deebotPos:{x:0,y:0,invalid:1}},getMapSet_V2:{mid:'9',type:'ar',subsets:chain(2)}}),/one active map ID/)
})

test('a paused job is not reported as cleaning',async()=>{
 const {handle}=await connected()
 cloud.data.getCleanInfo_V2={state:'clean',cleanState:{motionState:'pause'}}
 assert.match((await handle({op:'read'})).clean,/^paused?$/)
})

test('zstd room lists decode like LZMA ones',()=>{
 const list=chain(4)
 assert.deepEqual(unpack(zlib.zstdCompressSync(Buffer.from(JSON.stringify(list))).toString('base64')),list)
})

test('text fault codes are not dropped',()=>{
 assert.notDeepEqual(project('Faults',{code:['101']}),project('Faults',{code:[]}))
})

test('diagnostics read the dock position and the charge state fallback',()=>{
 assert.equal(project('Position',{chargePos:[{x:5,y:6}]})['chargePos.x'],5)
 assert.equal(project('Charging',{state:'charging'}).reading,'charging')
})

test('room IDs and labels stay distinct',async()=>{
 const set=subsets=>loadSet({mid:'7',type:'ar',subsets})
 const names=(await set([['1','Den'],['2','Den'],['3','Den #1']])).rooms.map(r=>r.name)
 assert.equal(new Set(names).size,3,names.join(', '))
 await assert.rejects(set([['1','A'],['01','B']]))
})

test('Stop cancels a room start still checking the map',async()=>{
 const {handle,job}=await withRooms()
 cloud.slow.getMapInfo_V2=100
 const pending=handle(job)
 await new Promise(resolve=>setTimeout(resolve,20))
 await handle({op:'act',action:'Stop'})
 await refused(pending,/Cancelled/)
 assert.deepEqual(cloud.writes(),['clean_V2'])
})

test('failed telemetry still blocks movement and invalid locations stay hidden',async()=>{
 const {handle}=await connected()
 cloud.down.add('getBattery')
 await assert.rejects(handle({op:'read'}))
 for(const action of ['Start','Resume','Dock'])await assert.rejects(handle({op:'act',action}))
 assert.deepEqual(cloud.writes(),[])
 assert.deepEqual(project('Position',{deebotPos:{invalid:1,x:0,y:0}}),{})
 assert.deepEqual(project('Faults',{code:['?']}),{})
 assert.deepEqual(project('Faults',{code:['101']}),{code:[101]})
})

test('inspection rejects writes including urgent actions and keeps the saved session',async()=>{
 let changes=0
 const {handle}=controller({clear(){changes++},save(){changes++}},undefined,true)
 await handle({op:'login',email:'test',password:'fake',country:'ca',remember:true})
 await handle({op:'select',index:0})
 for(const op of ['act','roomStart','profile','favorite','pins','observation']){
  await refused(handle({op,action:'Start'}),/Read-only/)
 }
 for(const action of ['Pause','Stop','Wash','Dry','Dock'])await refused(handle({op:'act',action}),/Read-only/)
 await handle({op:'logout'})
 assert.equal(changes,0)
 assert.deepEqual(cloud.writes(),[])
})

test('map probe exposes sizes only and does not guess a missing room',async()=>{
 const {handle}=await withRooms()
 cloud.data.getMapInfo_V2={mid:'7',using:1,info:'private',secret:'private'}
 cloud.data.getMajorMap={mid:'7',value:'private'}
 cloud.data.getMapSubSet={mid:'7',subsets:'private'}
 const report=await handle({op:'mapProbe'})
 assert.deepEqual(report.rows.map(r=>r.status),['Received','Received','Received'])
 assert.equal(report.rows[0].fields.info,7)
 assert.doesNotMatch(JSON.stringify(report),/private|secret/)
 cloud.down.add('getMapSet_V2')
 cloud.sent.length=0
 assert.equal((await handle({op:'mapProbe'})).rows[2].status,'No verified target')
 assert.ok(!cloud.sent.includes('getMapSubSet'))
 assert.deepEqual(cloud.writes(),[])
})

test('saved room settings load without changing command signatures',async()=>{
 const list=chain(2);list[0][7]='1-0-1';list[1][7]='9-9-9'
 const {handle,map}=await withRooms(list)
 const result=await handle({op:'rooms'})
 assert.deepEqual(result.roomSettings,{1:{passes:1,speed:0,water:1}})
 assert.deepEqual(result.rooms,map.rooms)
 assert.deepEqual(cloud.writes(),[])
})

test('a room without a name uses the type that the robot reports',async()=>{
 const set=[['1','','5',''],['2','','99',''],['3','Den','5',''],['4','','5','']]
 assert.deepEqual((await loadSet({mid:'7',type:'ar',subsets:set})).rooms.map(r=>r.name),['Kitchen #1','Room 2','Den','Kitchen #4'])
})

test('driving home is not reported as cleaning',async()=>{
 const {handle}=await connected()
 cloud.data.getCleanInfo_V2={state:'clean',cleanState:{motionState:'goCharging'}}
 assert.equal((await handle({op:'read'})).clean,'goCharging')
})

test('remaining life is bounded and excludes unknown fields and missing totals',()=>{
 assert.deepEqual(project('Consumables',[{type:'brush',left:0,total:10},{type:'roundMop',left:1,total:20},{type:'sideBrush',left:'9',total:'10'},{type:'heap',left:5,total:0},{type:'filter',left:45,total:20},{type:'private',left:1,total:2}]),{'Main brush':0,'Mop pad':5,'Side brush':90})
})

test('paused motion blocks a new job even if top-level status says idle',async()=>{
 const {handle,job}=await withRooms()
 cloud.data.getCleanInfo_V2={state:'idle',cleanState:{motionState:'pause',content:{type:'spotArea',value:'3,1'}}}
 cloud.data.getError={code:['101']}
 assert.deepEqual(await handle({op:'job'}),{state:'paused',ids:['3','1'],faults:[101],dock:'charging'})
 await assert.rejects(handle(job))
 await assert.rejects(handle({op:'act',action:'Start'}))
 await assert.rejects(handle({op:'profile',profile:'Daily'}))
 assert.deepEqual(cloud.writes(),[])
})

test('login failures expose a numeric code only and never retry',async()=>{
 const api=require('ecovacs-deebot').EcovacsAPI.prototype,original=api.connect
 let attempts=0
 try{
  api.connect=async()=>{attempts++;throw Object.assign(Error('private cause'),{code:'0005'})}
  const {handle}=controller({clear(){}})
  await assert.rejects(handle({op:'login',email:'test',password:'fake',country:'ca'}),e=>{
   assert.match(e.userMessage,/0005/);assert.doesNotMatch(e.userMessage,/private cause/);return true
  })
  assert.equal(attempts,1)
 }finally{api.connect=original}
})
