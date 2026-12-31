const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')

const {cloud}=require('./map-mock.cjs')
require('ecovacs-deebot').EcovacsAPI.prototype.connect=async function(email){this.uid=email;this.user_access_token='test'}
const {create}=require('./hosted.cjs')
test('remote controls are bound to one session, expire, stop and never replay',async t=>{
 let time=100000
 const {a,b,read,login}=await remotePair(t,()=>time)
 const cmd=async(action,extra={})=>({op:'control',action,ticket:(await a(read)).ticket,...extra})
 await a({op:'control',action:'Stop'},401)
 await login(a);await login(b)
 await a({op:'act',action:'Start'},400)
 await a(await cmd('setMapSet_V2'),400)
 const stale=await cmd('Start');time+=15000;await a(stale,400)
 const first=await cmd('Start',{survey:true})
 await b(first,400);await a({...first,binding:'bad'},401)
 assert.deepEqual(cloud.writes(),[])
 await a(first);await a(first,400)
 assert.deepEqual(cloud.writes(),['clean_V2'])
 assert.ok((await a(read)).coverage.waiting)
 time+=1000
 await a(await cmd('Forward'),400)
 await a(await cmd('Forward',{nearby:true,allowLateBrake:true}),400)
 cloud.data.getChargeState={isCharging:0}
 const moves=[]
 cloud.data.move=d=>{moves.push(d.act);return {}}
 for(const action of ['Left','Right','Forward','Back']){
  time+=1000
  await a(await cmd(action,{nearby:true,allowLateBrake:true}))
 }
 assert.deepEqual(moves,['SpinLeft','stop','SpinRight','stop','forward','stop','backward','stop'])
 cloud.silent.add('move');time+=1000
 const before=cloud.writes().length
 await a(await cmd('Forward',{nearby:true,allowLateBrake:true}),400)
 assert.equal(cloud.writes().length,before+2)
 // Finish the previous start hold. Pause this exact request at its status
 // check, independent of how quickly the test runner schedules the second tab.
 time+=25000
 const started=Promise.withResolvers(),release=Promise.withResolvers(),mockFetch=global.fetch
 global.fetch=async(url,options)=>{
  if(JSON.parse(options.body).cmdName==='getBattery'){
   started.resolve()
   await release.promise
  }
  return mockFetch(url,options)
 }
 t.after(()=>{release.resolve();global.fetch=mockFetch})
 const calls=[]
 cloud.data.clean_V2=d=>{calls.push(d.act);return {}}
 const late=a(await cmd('Start'),400)
 await Promise.race([started.promise,late.then(()=>assert.fail('Start never reached status check'))])
 const pending=await b(read)
 assert.equal(pending.remoteEnabled,true)
 assert.equal(pending.ticket,undefined)
 await b({op:'control',action:'Stop'})
 release.resolve();global.fetch=mockFetch
 await late
 assert.deepEqual(calls,['stop'])
 cloud.slow={}
 cloud.data.getCleanInfo_V2={state:'clean',cleanState:{motionState:'paused'}}
 time+=1000
 await a(await cmd('Start'),400)
 time+=1000
 await a(await cmd('Resume'))
 await a({op:'control',action:'Pause'})
 time+=1000
 await a(await cmd('Dock'))
 assert.deepEqual(calls,['stop','resume','pause'])
 assert.equal(cloud.writes().at(-1),'charge')
 // A Start still on its way when another browser stops is reported to both.
 cloud.data.getCleanInfo_V2={state:'idle'}
 const overtaken=async()=>{
  time+=30000
  const left=Promise.withResolvers(),arrive=Promise.withResolvers()
  global.fetch=async(url,options)=>{
   const q=JSON.parse(options.body)
   if(q.cmdName==='clean_V2'&&q.payload.body.data.act==='start'){left.resolve();await arrive.promise}
   return mockFetch(url,options)
  }
  const old=a(await cmd('Start'),400)
  await left.promise
  await b({op:'control',action:'Stop'})
  assert.equal((await b(read)).late,undefined)
  time+=500;arrive.resolve();global.fetch=mockFetch
  await old
 }
 calls.length=0
 await overtaken()
 assert.equal((await a(read)).late,'Start')
 assert.equal((await b(read)).late,'Start')
 assert.deepEqual(calls,['stop','start']) // No automatic second stop.
 cloud.silent.add('clean_V2');time+=1000
 await b({op:'control',action:'Stop'},400)
 assert.equal((await b(read)).late,'Start') // That stop was not confirmed.
 cloud.silent.delete('clean_V2');time+=1000
 await b({op:'control',action:'Stop'})
 assert.equal((await a(read)).late,undefined)
 await overtaken()
 time+=60001
 assert.equal((await a(read)).late,undefined)
})

const {control}=require('./remote.cjs')
test('an interrupt cannot release the gate or confirm the old start before it settles',async()=>{
 let clock=1000
 const sent=[],started=Promise.withResolvers(),late=Promise.withResolvers()
 const r={users:new Set(),client:{
  async handle(){return {clean:'idle',dock:'charging'}},
  async remote(action){
   sent.push(action)
   if(action==='Start'){started.resolve();await late.promise}
  }
 }}
 const run=action=>control(r,{action},()=>true,()=>clock)
 const old=run('Start')
 await started.promise
 await run('Stop')
 clock+=2000
 await assert.rejects(run('Start'),{userMessage:/Wait/})
 assert.deepEqual(sent,['Start','Stop'])
 late.resolve()
 await assert.rejects(old,{userMessage:/interrupted/})
 await assert.rejects(run('Start'),{userMessage:/Wait/})
 clock+=701
 await run('Start')
 assert.deepEqual(sent,['Start','Stop','Start'])
})
test('a superseded steering request always brakes, even after its browser goes away',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const sent=[],started=Promise.withResolvers()
 let current=true
 const r={users:new Set(),client:{
  async handle(){return {clean:'idle',dock:'not charging'}},
  async remote(action){sent.push(action);started.resolve()}
 }}
 const old=control(r,{action:'Left',nearby:true,allowLateBrake:true},()=>current,()=>100)
 await started.promise
 current=false
 await control(r,{action:'Stop'},()=>true,()=>100)
 t.mock.timers.tick(350)
 await assert.rejects(old,{userMessage:/interrupted/})
 assert.deepEqual(sent,['Left','Stop','Brake'])
})
test('start and resume need a current dock reading and a stable clock',async()=>{
 const sent=[]
 for(const action of ['Start','Resume']){
  for(const [dock,delta] of [[undefined,0],['unknown',0],['charging',-100],['charging',4001]]){
   let clock=5000
   const r={users:new Set(),client:{
    async handle(){clock+=delta;return {dock,clean:action==='Start'?'idle':'paused'}},
    async remote(a){sent.push(a)}
   }}
   await assert.rejects(control(r,{action},()=>true,()=>clock),{userMessage:/Dock status|cancelled/})
  }
 }
 assert.deepEqual(sent,[])
})
test('delayed status cannot overwrite a newer post-control refresh',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const late=Promise.withResolvers()
 let reads=0
 const r={users:new Set([{}]),client:{
  async handle(){return ++reads===1?late.promise:{clean:'idle'}},
  async remote(){}
 }}
 await control(r,{action:'Stop'},()=>true,()=>100)
 t.mock.timers.tick(6500)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(reads,2)
 assert.equal(r.state.clean,'idle')
 late.resolve({clean:'clean'})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(r.state.clean,'idle')
})

test('a shared start watch retains brief faults until the next command without sending again',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 cloud.reset()
 const {controller}=require('./server.cjs')
 const client=controller({read:()=>null},undefined,true,()=>({snapshot:()=>({}),close(){}}),{remote:true,deviceId:'test',open:()=>null})
 await client.handle({op:'login',country:'ca',email:'one@example.com',password:'fake'})
 await client.handle({op:'select',index:0})
 const r={users:new Set([{},{}]),client}
 let clock=1000
 const act=action=>control(r,{action},()=>true,()=>clock)
 const advance=async ms=>{clock+=ms;t.mock.timers.tick(ms);await new Promise(resolve=>setImmediate(resolve))}
 await act('Start')
 assert.ok(!cloud.sent.includes('getError'))
 cloud.data.getCleanInfo_V2={state:'idle',trigger:'alert'}
 cloud.data.getError={code:['101','101','private',0]}
 await advance(850)
 assert.deepEqual(r.state.faults,[101])
 assert.equal(r.state.clean,'error')
 cloud.data.getCleanInfo_V2={state:'idle'}
 cloud.data.getError={code:[]}
 await advance(3150)
 assert.deepEqual(r.state.faults,[])
 assert.deepEqual(r.state.startFaults,[101])
 assert.equal(r.state.startAlert,true)
 cloud.silent.add('getError')
 await advance(4000)
 assert.equal(r.state.faults,undefined)
 assert.deepEqual(r.state.startFaults,[101])
 assert.equal(cloud.sent.filter(q=>q==='getError').length,3)
 assert.deepEqual(cloud.writes(),['clean_V2'])
 await act('Stop')
 await advance(850)
 assert.equal(r.state.startFaults,undefined)
 assert.equal(r.state.startAlert,undefined)
 await advance(25000)
 assert.equal(cloud.sent.filter(q=>q==='getError').length,3)
 assert.deepEqual(cloud.writes(),['clean_V2','clean_V2'])
})

test('room and resume watches discard superseded samples and stop by 25 seconds',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 for(const action of ['RoomRun','Resume']){
  let clock=500,reads=0
  const sent=[],late=Promise.withResolvers()
  const r={users:new Set([{}]),client:{
   async handle(q){
    if(!q.startCheck)return {clean:action==='Resume'?'paused':'idle',battery:60,dock:'charging'}
    return ++reads===1?late.promise:{clean:'idle',faults:[]}
   },
   async checkRooms(){return '1'},async checkActiveFloor(){},
   async remote(a){sent.push(a)}
  }}
  const advance=async ms=>{clock+=ms;t.mock.timers.tick(ms);await new Promise(resolve=>setImmediate(resolve))}
  await control(r,{action},()=>true,()=>clock,{ids:['1'],until:90000})
  for(const ms of [850,3150,4000,5000,4000,4500])await advance(ms)
  late.resolve({clean:'error',faults:[101]})
  await advance(10000)
  assert.deepEqual(sent,[action])
  assert.equal(reads,6)
  assert.equal(r.state.clean,'idle')
  assert.equal(r.state.startFaults,undefined)
  assert.equal(r.state.startAlert,undefined)
  assert.equal(r.at,22000)
 }
})

test('two tabs cannot repeat an unconfirmed start, even with a new ticket',async()=>{
 for(const lost of [true,false]){
  const sent=[]
  let clock=1000
  const r={users:new Set(),client:{
   async handle(){return {clean:'idle',dock:'charging'}},
   async remote(action){sent.push(action);if(lost&&action==='Start')throw Error()}
  }}
  const run=action=>control(r,{action},()=>true,()=>clock)
  if(lost)await assert.rejects(run('Start'))
  else await run('Start')
  clock+=16000
  for(const action of ['Start','Resume'])await assert.rejects(run(action),{userMessage:/already sent/})
  await run('Stop')
  assert.deepEqual(sent,['Start','Stop'])
  assert.equal(r.startUntil,0)
 }
})

test('signing out and in again cannot repeat an unconfirmed start either',async t=>{
 cloud.reset();t.after(()=>cloud.reset())
 let time=100000
 const {a,read,login}=await remotePair(t,()=>time)
 const start=async code=>a({op:'control',action:'Start',ticket:(await a(read)).ticket},code)
 await login(a)
 cloud.silent.add('clean_V2')
 await start(400) // Sent, and the answer was lost.
 cloud.silent.clear()
 assert.deepEqual(cloud.writes(),['clean_V2'])
 await a({op:'logout'});await login(a)
 time+=5000
 assert.match((await start(400)).error,/already sent/)
 assert.deepEqual(cloud.writes(),['clean_V2'])
 // Stop still works at once and ends the wait. So does time.
 await a({op:'control',action:'Stop'});time+=1000
 await start(200)
 assert.deepEqual(cloud.writes(),['clean_V2','clean_V2','clean_V2'])
 await a({op:'logout'});await login(a)
 time+=25001
 await start(200)
})
test('a failed battery reading cannot block Stop, Pause or the automatic brake',async()=>{
 cloud.reset()
 const {controller}=require('./server.cjs')
 const session={version:1}
 const client=controller({read:()=>session},undefined,true,()=>({snapshot:()=>({}),close(){}}),{remote:true,deviceId:'test',open:()=>null})
 await client.handle({op:'login',country:'ca',email:'one@example.com',password:'fake'})
 await client.handle({op:'select',index:0})
 cloud.data.getBattery={}
 await assert.rejects(client.handle({op:'read'}))
 cloud.sent.length=0
 for(const action of ['Start','Forward','Dock','Max'])await assert.rejects(client.remote(action))
 assert.deepEqual(cloud.writes(),[])
 for(const action of ['Stop','Pause','Brake'])await client.remote(action)
 assert.deepEqual(cloud.writes(),['clean_V2','clean_V2','move'])
})

test('steering requires explicit late brake consent before dispatch',async()=>{
 for(const allowLateBrake of [undefined,false,'true',1]){
  const sent=[]
  const r={users:new Set(),client:{
   async handle(){return {clean:'idle',dock:'not charging'}},
   async remote(a){sent.push(a)}
  }}
  await assert.rejects(control(r,{action:'Forward',nearby:true,allowLateBrake},()=>true,()=>100),{userMessage:/brake/i})
  assert.deepEqual(sent,[])
  await control(r,{action:'Brake'},()=>true,()=>100)
  assert.deepEqual(sent,['Brake'])
 }
})

test('a late move is braked at once, without waiting for the reply to the first brake',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const turn=()=>new Promise(resolve=>setImmediate(resolve))
 for(const outcome of ['acknowledged','timed out'])for(const second of ['acknowledged','lost']){
  const sent=[],move=Promise.withResolvers(),first=Promise.withResolvers()
  const r={users:new Set(),client:{
   async handle(){return {clean:'idle',dock:'not charging'}},
   async remote(action){
    sent.push(action)
    if(action==='Forward')await move.promise
    else if(sent.length===2)await first.promise
    else if(second==='lost')throw Error()
   }
  }}
  const done=control(r,{action:'Forward',nearby:true,allowLateBrake:true},()=>true,()=>100).then(()=>'ack',e=>e.userMessage)
  await turn();t.mock.timers.tick(350);await turn()
  assert.deepEqual(sent,['Forward','Brake'])
  if(outcome==='acknowledged')move.resolve();else move.reject(Error())
  await turn()
  // The first brake still has no reply.
  assert.deepEqual(sent,['Forward','Brake','Brake'])
  assert.equal(r.pending,1)
  first.resolve()
  const result=await done
  if(outcome==='acknowledged'&&second==='acknowledged')assert.equal(result,'ack')
  else assert.match(result,/unconfirmed/)
  assert.deepEqual(sent,['Forward','Brake','Brake'])
 }
})
test('a move that settles before its brake gets exactly one brake, and a failed brake is reported, not retried',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const turn=()=>new Promise(resolve=>setImmediate(resolve))
 for(const lost of [false,true]){
  const sent=[]
  const r={users:new Set(),client:{
   async handle(){return {clean:'idle',dock:'not charging'}},
   async remote(action){sent.push(action);if(lost&&action==='Brake')throw Error()}
  }}
  const done=control(r,{action:'Left',nearby:true,allowLateBrake:true},()=>true,()=>100).then(()=>'ack',e=>e.userMessage)
  await turn();t.mock.timers.tick(350)
  const result=await done
  assert.deepEqual(sent,['Left','Brake'])
  if(lost)assert.match(result,/unconfirmed/);else assert.equal(result,'ack')
 }
})
test('each stop action sends only what it names, and nothing repeats it',async()=>{
 for(const [action,expected] of [['Brake',['Brake']],['Stop',['Stop']],['Pause',['Pause']],['StopAll',['Brake','Stop']]])for(const lost of [false,true]){
  const sent=[]
  const r={users:new Set(),startUntil:9e9,client:{async handle(){return null},async remote(a){sent.push(a);if(lost)throw Error()}}}
  const result=await control(r,{action},()=>true,()=>100).then(()=>'ack',e=>e.userMessage)
  assert.deepEqual(sent,expected)
  if(lost)assert.match(result,/No confirmation/);else assert.equal(result,'ack')
  assert.equal(r.startUntil,lost||action==='Brake'?9e9:0)
 }
 const {wire,interrupt}=require('./remote.cjs'),{actions}=require('./server.cjs')
 assert.ok(['Stop','Pause','Brake','StopAll'].every(interrupt))
 assert.throws(()=>wire('StopAll',actions),{userMessage:/Unknown control/}) // Never one robot command.
})
test('a start, resume or dock that settles after a stop is reported and never followed by an automatic command',async()=>{
 for(const [action,clean] of [['Start','idle'],['Resume','paused'],['Dock','idle']])for(const halt of ['Stop','Pause','StopAll'])for(const lost of [false,true]){
  const sent=[],started=Promise.withResolvers(),late=Promise.withResolvers()
  let clock=1000
  const r={users:new Set(),client:{
   async handle(){return {clean,dock:'not charging'}},
   async remote(a){sent.push(a);if(a===action){started.resolve();await late.promise}}
  }}
  const run=a=>control(r,{action:a},()=>true,()=>clock)
  const old=run(action)
  await started.promise
  await run(halt)
  assert.equal(r.late,undefined)
  const before=[...sent]
  if(lost)late.reject(Error());else late.resolve()
  await assert.rejects(old)
  assert.deepEqual(sent,before)
  assert.deepEqual(r.late,{action,at:clock})
  // A failed stop or a refused command keeps the warning. A confirmed stop clears it.
  clock+=1000
  const working=r.client.remote
  r.client.remote=async()=>{throw Error()}
  await assert.rejects(run('Stop'))
  r.client.remote=working
  await assert.rejects(run('Dock'))
  assert.deepEqual(r.late?.action,action)
  clock+=1000
  await run('Stop')
  assert.equal(r.late,null)
 }
})
test('the main button cannot start or resume a cleaning just after it said something else',()=>{
 const html=require('./web-page.cjs').page(),source=html.slice(html.indexOf('let holdUntil=0'),html.indexOf("$('nearby').onchange"))
 let clock=1000,later
 const nodes={},el=()=>({dataset:{},disabled:false,checked:false,lastChild:{},querySelectorAll:()=>[]})
 const $=id=>nodes[id]??=el(),panel={querySelector:s=>$(s)}
 const page=new Function('$','panel','cleanPane','drivePane','document','Date','setTimeout','performance',
  "let remoteState,controlTicket='t',ticketUntil=1e9,busy=false,expect=null,activeView=0,selected=null,armedUntil=0,pauseIcon='',play=''\nconst notePress=()=>{},placeStop=()=>{}\n"+source+
  "\nreturn (clean,edit)=>{if(edit!==undefined)selected=edit;if(clean)remoteState={clean,dock:'charging'};buttons();return [$('go').dataset.cmd,$('go').disabled]}")(
  $,panel,el(),el(),{hidden:false},{now:()=>clock},f=>{later=f},{now:()=>clock})
 assert.deepEqual(page('idle'),['Start',false])
 assert.deepEqual(page('clean'),['Pause',false]) // Pause is never held back.
 for(const [state,label] of [['idle','Start'],['paused','Resume']]){
  assert.deepEqual(page('clean'),['Pause',false])
  assert.deepEqual(page(state),[label,true])
  clock+=1499;assert.deepEqual(page(),[label,true])
  clock+=1;later();assert.deepEqual(page(),[label,false])
  // An open room edit holds back a start and never a pause.
  assert.deepEqual(page(state,{room:'1'}),[label,true])
  assert.deepEqual(page('clean'),['Pause',false])
  page(state,null);clock+=1500;assert.deepEqual(page(),[label,false])
 }
})

test('a press keeps the action it started with and is cancelled when the robot changes before release',()=>{
 const html=require('./web-page.cjs').page()
 const source=html.slice(html.indexOf('let press=null,lateNote'),html.indexOf('function buttons('))
 const make=()=>{
  let clock=1000
  const page=new Function('performance','state','document','window',`let remoteState=state.robot,activeView=0
${source}
return {begin:beginPress,end:endPress,drop:()=>{press=null},intended,commandOf:pressedAction,view(v){activeView=v},set(s){remoteState=s;notePress()}}`)({now:()=>clock},{robot:{clean:'cleaning',dock:'not charging'}},{addEventListener(){}},{addEventListener(){}})
  return {...page,wait(ms){clock+=ms}}
 }
 const button=cmd=>{const b={dataset:{cmd},disabled:false};b.closest=()=>b;return b}
 const idle={clean:'idle',dock:'charging'}
 const down=(p,b,type)=>p.begin(type==='pointer'?{type:'pointerdown',target:b}:{type:'keydown',key:type,repeat:false,target:b})
 for(const type of ['pointer','Enter',' ']){
  // Pressed as Pause, released as Clean all, long after any short lock.
  const p=make(),go=button('Pause')
  down(p,go,type);p.wait(4000);p.set(idle);go.dataset.cmd='Start';p.wait(4000);p.end()
  assert.equal(p.intended({detail:type==='pointer'?1:0},go,'Start'),false)
  // A fresh press is a new decision.
  down(p,go,type);p.end()
  assert.equal(p.intended({detail:type==='pointer'?1:0},go,'Start'),true)
  // Start is also cancelled when the robot changed and changed back.
  down(p,go,type);p.set({...idle,dock:'not charging'});p.set(idle);p.end()
  assert.equal(p.intended({detail:0},go,'Start'),false)
 }
 // A different job can have the same Pause label.
 for(const type of ['pointer','Enter',' ']){
  const p=make(),go=button('Pause')
  down(p,go,type);p.set(idle);p.set({clean:'cleaning',dock:'not charging'});p.end()
  assert.equal(p.intended({detail:type==='pointer'?1:0},go,'Pause'),false)
 }
 // The same job goes on when the Cube leaves its dock or one reading is missed.
 // Pause must still work then. A start needs an unchanged robot.
 const docked={clean:'cleaning',dock:'charging'},away={clean:'cleaning',dock:'not charging'}
 for(const steps of [[docked,away],[null,away],[{dock:'not charging'},away]]){
  const p=make(),go=button('Pause')
  down(p,go,'pointer');for(const s of steps)p.set(s)
  p.end();assert.equal(p.intended({detail:1},go,'Pause'),true)
 }
 for(const steps of [[{...idle,dock:'not charging'},idle],[null,idle]]){
  const p=make(),go=button('Start')
  p.set(idle);down(p,go,'pointer');for(const s of steps)p.set(s)
  p.end();assert.equal(p.intended({detail:1},go,'Start'),false)
 }
 // A new name for the same running job does not cancel Pause.
 const p=make(),go=button('Pause')
 down(p,go,'pointer');p.set({clean:'clean',dock:'not charging'});p.end()
 assert.equal(p.intended({detail:1},go,'Pause'),true)
 // A held Enter key clicks again and again. Only its first click counts.
 down(p,go,'Enter')
 assert.equal(p.intended({detail:0},go,'Pause'),true)
 for(let i=0;i<20;i++){
  p.wait(i?40:1200)
  // The repeat never becomes a click, on Stop and Brake too.
  let clicks=1
  p.begin({type:'keydown',key:'Enter',repeat:true,target:i%2?go:button('Stop'),preventDefault(){clicks=0}})
  assert.equal(clicks,0)
 }
 assert.equal(p.intended({detail:0},go,'Pause'),false)
 p.end()
 // A press that began on a disabled button never becomes a start.
 const locked=button('Start');locked.disabled=true
 down(p,locked,'pointer');locked.disabled=false;p.end()
 assert.equal(p.intended({detail:1},locked,'Start'),false)
 // Stop is never held back, whatever changed. Assistive technology clicks without a press.
 for(const a of ['Stop','Brake','StopAll']){
  const stop=button(a==='StopAll'?'Stop':a)
  down(p,stop,'pointer');p.set(idle);p.set({clean:'cleaning'});p.end()
  assert.equal(p.intended({detail:1},stop,a),true)
 }
 p.drop();assert.equal(p.intended({detail:0},go,'Start'),true)
 assert.equal(p.intended({detail:1},go,'Start'),false)
 // On the steering screen Stop is its own action, whatever the last status says.
 const stop=button('Stop')
 assert.equal(p.commandOf(stop),'Stop');p.view(4)
 for(const s of [idle,{clean:'cleaning'},null]){p.set(s);assert.equal(p.commandOf(stop),'StopAll')}
 // It stays that action if the screen changes during the press.
 down(p,stop,'pointer');p.view(0);p.end()
 assert.equal(p.commandOf(stop),'StopAll')
 down(p,stop,'pointer');p.end()
 assert.equal(p.commandOf(stop),'Stop')
})
test('room jobs require a single-use plan, owner, matching map and docked Cube',async t=>{
 cloud.reset()
 const rooms=[['0','Den',0,'1',0,0,0],['1','Hall',0,'0',0,300,0]]
 cloud.data.getMapInfo_V2={mid:'1',using:1}
 cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:rooms}
 const sent=[]
 cloud.data.clean_V2=body=>{sent.push(body);return {}}
 let time=100000
 const {a,b,read,login}=await remotePair(t,()=>time,{roomRuns:true,guests:['two@example.com']})
 t.after(()=>cloud.reset())
 await login(a)
 await b({op:'login',country:'ca',email:'three@example.com',password:'fake'},400)
 await b({op:'login',country:'ca',email:'two@example.com',password:'fake'})
 await b({op:'select',index:0})
 assert.equal((await b(read)).ticket,undefined)
 await b({op:'control',action:'Stop'},403)
 await a(read)
 const {coverage:{graph},floor}=await a(read)
 const route={op:'route',ids:['1'],base:'0',graph,floorRevision:floor.revision}
 const launch=async(plan,code=400)=>a({op:'control',action:'RoomRun',ids:['0'],plan,ticket:(await a(read)).ticket,confirm:true},code)
 const plan=async()=>{time+=2000;const p=(await a(route)).plan;assert.ok(p);return p}
 const old=await plan();time+=61000;await launch(old)
 const changed=await plan()
 cloud.data.getMapSet_V2.subsets=[rooms[0],[...rooms[1].slice(0,5),555,0]]
 await launch(changed)
 cloud.data.getMapSet_V2.subsets=rooms
 cloud.data.getChargeState={isCharging:0}
 await launch(await plan())
 cloud.data.getChargeState={isCharging:1}
 assert.deepEqual(sent,[])
 const ready=await plan()
 await launch(ready,200)
 await launch(ready)
 assert.deepEqual(sent.map(({act,content})=>({act,content})),[{act:'start',content:{type:'spotArea',value:'1'}}])
})

async function remotePair(t,now,options={},lines){
 const origin='https://test.example',dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-test-'))
 let redraw
 const server=create({origin,dir,enableRemote:true,testEmail:"one@example.com",key:Buffer.alloc(32,8),now,...options,listen(session,active,options){
  redraw=options.onDrawing
  options.onDrawing({mid:'1',at:100,lines:lines??[{room:'1',closed:true,points:[[0,0],[2000,0],[2000,2000],[0,2000],[0,0]]}]})
  return {snapshot:()=>({status:'mock'}),close(){}}
 }})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true})})
 const base='http://127.0.0.1:'+server.address().port
 const headers={'x-forwarded-proto':'https',origin,'content-type':'application/json'}
 function browser(){
  let cookie='',binding
  return async (q,expected=200,extra={})=>{
   const result=await new Promise((resolve,reject)=>{
    const req=require('http').request(base+'/floor',{method:'POST',headers:{...headers,cookie,host:'test.example',...extra}},r=>{
     let text='';r.on('data',b=>text+=b);r.on('end',()=>resolve({status:r.statusCode,data:JSON.parse(text),set:r.headers['set-cookie']?.[0]}))
    })
    req.on('error',reject);req.end(JSON.stringify({binding,...q}))
   })
   assert.equal(result.status,expected,JSON.stringify(result.data))
   if(result.set){assert.match(result.set,/Secure; HttpOnly; SameSite=Strict/);cookie=result.set.split(';')[0]}
   if(result.data.binding)binding=result.data.binding
   return result.data
  }
 }
 const a=browser(),b=browser(),read={op:'read'}
 const login=async c=>{
  await c({op:'login',country:'ca',email:'one@example.com',password:'fake'})
  await c({op:'select',index:0})
 }
 return {a,b,read,login,draw:lines=>redraw({mid:'1',at:101,lines})}
}

test('settings readback is owner-only and reads only the four hosted preferences',async t=>{
 cloud.reset()
 t.after(()=>cloud.reset())
 const {a,b,login}=await remotePair(t,()=>100000,{guests:['two@example.com']})
 const settings={op:'settings'}
 await a(settings,401)
 await login(a)
 await b({op:'login',country:'ca',email:'two@example.com',password:'fake'})
 await b({op:'select',index:0})
 await b(settings,403)
 await a({...settings,binding:'stale'},401)
 await a({...settings,action:'Start'},400)
 Object.assign(cloud.data,{
  getWorkMode:{mode:0,unknown:'private'},getSpeed:{speed:'1000'},
  getWaterInfo:{amount:0,state:'ignored'},getCleanCount:{count:2}
 })
 cloud.sent.length=0
 assert.deepEqual(await a(settings),{Mode:{mode:0},Suction:{speed:'1000'},Water:{amount:0},Passes:{count:2}})
 assert.deepEqual(cloud.sent.sort(),['getCleanCount','getSpeed','getWaterInfo','getWorkMode'])
 cloud.data.getWaterInfo={amount:false}
 cloud.data.getCleanCount={count:'bad'}
 cloud.silent.add('getSpeed')
 assert.deepEqual(await a(settings),{Mode:{mode:0}})
 const disabled=await remotePair(t,()=>100000,{enableRemote:false})
 await disabled.login(disabled.a)
 await disabled.a(settings,403)
 assert.deepEqual(cloud.writes(),[])
})

test('settings readback is throttled per robot across browsers and never creates a ticket',async t=>{
 cloud.reset()
 t.after(()=>cloud.reset())
 let time=100000
 const {a,b,login}=await remotePair(t,()=>time)
 await login(a);await login(b)
 for(let i=0;i<24;i++)assert.deepEqual(await a({op:'settings'}),{})
 const calls=cloud.sent.length
 await b({op:'settings'},429)
 assert.equal(cloud.sent.length,calls)
 time+=600000
 assert.deepEqual(await b({op:'settings'}),{})
 await b({op:'control',action:'Start'},400)
 assert.deepEqual(cloud.writes(),[])
})

for(const action of ['Pause','Stop','logout','a setting change in another tab']){
 test('settings readback discards a late result without delaying '+action,async t=>{
  cloud.reset()
  const {a,b,login,read}=await remotePair(t,()=>100000)
  await login(a)
  const other=action==='a setting change in another tab'
  if(other)await login(b)
  const started=Promise.withResolvers(),release=Promise.withResolvers(),mock=global.fetch
  t.after(()=>{release.resolve();global.fetch=mock;cloud.reset()})
  cloud.data.getWorkMode={mode:1}
  global.fetch=async(url,options)=>{
   if(JSON.parse(options.body).cmdName==='getWorkMode'){
    started.resolve()
    await release.promise
   }
   return mock(url,options)
  }
  const logout=action==='logout'
  const pending=a({op:'settings'},logout?401:409)
  await Promise.race([started.promise,pending.then(()=>assert.fail('No settings read'))])
  await a({op:'settings'},409)
  if(other)await b({op:'control',action:'Max',ticket:(await b(read)).ticket})
  else await a(logout?{op:'logout'}:{op:'control',action})
  assert.deepEqual(cloud.writes(),logout?[]:[other?'setSpeed':'clean_V2'])
  release.resolve()
  assert.equal((await pending).Mode,undefined)
  assert.equal(cloud.sent.includes('getWaterInfo'),false)
 })
}

test('Stop while the room list is being rechecked cancels the planned job',async()=>{
 const sent=[],gate=Promise.withResolvers(),started=Promise.withResolvers()
 const r={users:new Set(),client:{
  async checkRooms(){started.resolve();await gate.promise},
  async handle(){return {clean:'idle',dock:'charging',battery:90}},
  async remote(a){sent.push(a)}
 }}
 const plan={ids:['2','3'],until:60000}
 const call=a=>control(r,{action:a},()=>true,()=>500,plan)
 const run=call('RoomRun')
 await started.promise
 await call('Stop')
 gate.resolve()
 await assert.rejects(run)
 assert.deepEqual(sent,['Stop'])
})

for(const change of ['active map during status','active map during room check','another app starts cleaning during room check','cached floor only','another browser renames a room','last view predates an edit','pending zone','unreadable pending rooms','backup conflict during preflight']){
 test('room cleaning refuses a stale comparison after '+change,async t=>{
  cloud.reset()
  t.after(()=>cloud.reset())
  const rooms=[['0','Den',0,'1',0,0,0],['1','Hall',0,'0',0,300,0]]
  cloud.data.getMapInfo_V2={mid:'1',using:1}
  cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:rooms}
  const {a,b,read,login}=await remotePair(t,()=>100000,{roomRuns:true})
  await login(a);await login(b)
  await a(read)
  const {coverage:{graph},floor,ticket}=await a(read)
  const edit=()=>b({op:'edit',room:'1',revision:floor.revision,names:['Study']})
  const floorRevision=change==='last view predates an edit'?(await edit()).floor.revision:floor.revision
  const {plan}=await a({op:'route',ids:['1'],base:'0',graph,floorRevision})
  assert.ok(plan)
  const switchMap=()=>{cloud.data.getMapInfo_V2={mid:'2',using:1}}
  if(change==='active map during status')cloud.data.getChargeState=()=>{switchMap();return {isCharging:1}}
  if(change==='active map during room check')cloud.data.getMapSet_V2=()=>{switchMap();return {mid:'1',type:'ar',subsets:rooms}}
  if(change==='another app starts cleaning during room check')cloud.data.getMapSet_V2=()=>{
   cloud.data.getCleanInfo_V2={state:'clean'}
   return {mid:'1',type:'ar',subsets:rooms}
  }
  if(change==='cached floor only'){
   cloud.silent.add('getMapInfo_V2')
   cloud.data.getCachedMapInfo={info:[{mid:'1',using:1}]}
  }
  if(change==='another browser renames a room')await edit()
  if(change==='pending zone')cloud.data.getCleanInfo_V2={state:'idle',cleanState:{content:{type:'customArea',value:'0,0,200,200'}}}
  if(change==='unreadable pending rooms')cloud.data.getCleanInfo_V2={state:'idle',cleanState:{content:{type:'spotArea',value:'1,'}}}
  let conflict=false
  if(change==='backup conflict during preflight'){
   const mock=global.fetch
   t.after(()=>{global.fetch=mock})
   global.fetch=async(url,options)=>{
    if(JSON.parse(options.body).cmdName==='getChargeState'){
     const result=await a({op:'restoreMap',backup:'unusable'})
     conflict=result.accepted===false
    }
    return mock(url,options)
   }
  }
  await a({op:'control',action:'RoomRun',plan,ticket,confirm:true},400)
  if(change==='backup conflict during preflight')assert.equal(conflict,true)
  assert.deepEqual(cloud.writes(),[])
 })
}


test('a fresh status ticket cannot arm a comparison made from stale editor labels',async t=>{
 cloud.reset()
 t.after(()=>cloud.reset())
 cloud.data.getMapInfo_V2={mid:'1',using:1}
 cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:[['0','Den',0,'1',0,0,0],['1','Hall',0,'0',0,300,0]]}
 const {a,b,read,login}=await remotePair(t,()=>100000,{roomRuns:true})
 await login(a);await login(b)
 await a(read)
 const {coverage:{graph},floor}=await a(read)
 const route={op:'route',ids:['1'],base:'0',graph}
 const edited=await b({op:'edit',room:'1',revision:floor.revision,names:['Study']})
 const current=edited.floor.revision
 assert.notEqual(current,floor.revision)
 // The editor holds the old labels even as background status checks replace tickets.
 const stale=await a({...route,floorRevision:floor.revision})
 const {ticket}=await a(read)
 await a({op:'control',action:'RoomRun',plan:stale.plan,ticket,confirm:true},400)
 assert.deepEqual(cloud.writes(),[])
 assert.equal(stale.plan,undefined)
 assert.deepEqual(stale.ids,['1'])
 for(const floorRevision of [undefined,null,'previous',String(current)]){
  const preview=await a({...route,floorRevision})
  assert.deepEqual(preview.ids,['1'])
  assert.equal(preview.plan,undefined)
 }
 assert.ok((await a({...route,floorRevision:current})).plan)
})

const zoneCorners=[1500,1700,400,300]
async function zonePair(t,options={},lines){
 cloud.reset()
 t.after(()=>cloud.reset())
 cloud.data.getMapInfo_V2={mid:'1',using:1}
 cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:[['0','Den',0,'1',0,0,0],['1','Hall',0,'0',0,300,0]]}
 let time=100000
 const {a,b,login,read,draw}=await remotePair(t,()=>time,{zoneRuns:true,...options},lines)
 await login(a)
 await a(read)
 const frame=await a(read)
 const view={graph:frame.coverage.graph,floorRevision:frame.floor.revision}
 const request={op:'zonePlan',corners:zoneCorners,...view}
 const plan=async()=>{const p=await a(request);assert.ok(p.plan);return p.plan}
 const run=async(token,code=400,extra={},tab=a)=>tab({op:'control',action:'ZoneRun',ticket:(await tab(read)).ticket,plan:token,confirm:true,...extra},code)
 return {a,b,login,read,draw,frame,view,request,plan,run,advance:ms=>time+=ms}
}

test('zone cleaning sends a normalized customArea once, independently of room cleaning',async t=>{
 const {frame,a,request,run,advance}=await zonePair(t)
 assert.equal(frame.zoneEnabled,true)
 const {plan,box}=await a(request)
 assert.ok(plan)
 assert.deepEqual(box,[400,300,1500,1700])
 assert.deepEqual(cloud.writes(),[])
 const sent=[]
 cloud.data.clean_V2=body=>{sent.push(body);return {}}
 assert.equal((await run(plan,200)).ack,true)
 advance(30000)
 await run(plan)
 assert.deepEqual(cloud.writes(),['clean_V2'])
 assert.deepEqual(sent.map(({act,content})=>({act,content})),[{act:'start',content:{type:'customArea',value:box.join(',')}}])
})

test('a saved area gives one reviewed rectangle, and changing the areas voids the plan',async t=>{
 const {splitAreas}=require('./model.cjs')
 const areaBox=new Function(require('node:fs').readFileSync(require.resolve('./web-zone.js'),'utf8')+';return areaBox')()
 const wide=[{room:'1',closed:true,points:[[0,0],[8000,0],[8000,5000],[0,5000],[0,0]]}]
 const {a,read,view,run}=await zonePair(t,{},wide)
 const cuts=[{part:0,axis:'x',percent:50},{part:1,axis:'y',percent:40}],names=['Sofa corner','Dining','Hall']
 const {floor}=await a({op:'edit',room:'1',revision:view.floorRevision,names,cuts})
 assert.deepEqual((await a(read)).floor.edits['1'],{names,cuts})
 const corners=areaBox(splitAreas(floor.rooms[0].points,cuts)[1],floor)
 const request={op:'zonePlan',corners,graph:view.graph,floorRevision:floor.revision}
 await a({...request,floorRevision:view.floorRevision},400)
 const first=await a(request)
 const changed=await a({op:'edit',room:'1',revision:floor.revision,names:['Sofa','Dining','Hall'],cuts})
 await run(first.plan)
 assert.deepEqual(cloud.writes(),[])
 const {plan,box}=await a({...request,floorRevision:changed.floor.revision})
 assert.deepEqual(box,corners)
 const sent=[]
 cloud.data.clean_V2=body=>{sent.push(body.content);return {}}
 assert.equal((await run(plan,200)).ack,true)
 await run(plan)
 assert.deepEqual(sent,[{type:'customArea',value:corners.join(',')}])
 assert.deepEqual(cloud.writes(),['clean_V2'])
})

test('zone cleaning is opt-in separately, requires the remote and excludes guests',async t=>{
 for(const flags of [{zoneRuns:undefined,roomRuns:true},{enableRemote:false}]){
  const {a,frame,request}=await zonePair(t,flags)
  assert.equal(frame.zoneEnabled,undefined)
  await a(request,403)
  await a({op:'control',action:'ZoneRun',plan:'forged',confirm:true,ticket:frame.ticket},flags.enableRemote===false?403:400)
 }
 const {b,read,request,plan}=await zonePair(t,{guests:['two@example.com']})
 await b({op:'login',country:'ca',email:'two@example.com',password:'fake'})
 await b({op:'select',index:0})
 const guest=await b(read)
 assert.equal(guest.zoneEnabled,undefined)
 assert.equal(guest.ticket,undefined)
 await b(request,403)
 await b({op:'control',action:'ZoneRun',plan:await plan(),confirm:true},403)
 assert.deepEqual(cloud.writes(),[])
})

test('zone cleaning accepts integer millimetres only, never grows or clips a box and needs current geometry',async t=>{
 const wide=[{room:'1',closed:true,points:[[-2000,-2000],[11000,-2000],[11000,11000],[-2000,11000],[-2000,-2000]]}]
 const {a,request}=await zonePair(t,{},wide)
 for(const corners of [[0,0,999,1000],[0,0,1000,999],[0,0,1000,10001],[0,0,10001,1000],
  [0,0,1000,1000.5],[0,0,'1000',1000],[0,0,1000,1000,1],[-2500,0,1000,1000],[-2000,0,1000,1000],null]){
  assert.equal((await a({...request,corners},400)).plan,undefined)
 }
 for(const bad of [{graph:request.graph+1},{graph:undefined},{floorRevision:'previous'},
  {floorRevision:request.floorRevision+1},{floorRevision:undefined},{box:[0,0,1000,1000]}])await a({...request,...bad},400)
 for(const corners of [[0,0,10000,10000],[-500,-500,500,500]]){
  const result=await a({...request,corners})
  assert.ok(result.plan)
  assert.deepEqual(result.box,corners)
 }
 assert.deepEqual(cloud.writes(),[])
})

test('zone cleaning requires a single closed room even with all four corners on known floor',async t=>{
 // A notch only 10 mm wide crosses the top edge between its endpoints.
 const notch=[[0,0],[3000,0],[3000,2000],[956,2000],[956,1000],[946,1000],[946,2000],[0,2000],[0,0]]
 for(const lines of [
  [{room:'1',closed:true,points:notch}],
  [{room:'1',closed:false,points:[[0,0],[2000,0],[2000,2000],[0,2000]]}],
  [{room:'1',closed:true,points:[[0,0],[2000,0],[2000,2000],[0,2000],[0,0]]},
   {room:null,closed:false,points:[[700,750],[950,1110]]}],
  [{room:'1',closed:true,points:[[0,0],[1000,0],[1000,2000],[0,2000],[0,0]]},
   {room:'0',closed:true,points:[[1000,0],[2000,0],[2000,2000],[1000,2000],[1000,0]]}]
 ]){
  const {a,request}=await zonePair(t,{},lines)
  // Prove the same concave room is usable where the notch is clear.
  if(lines[0].points===notch)assert.ok((await a({...request,corners:[1200,300,2500,1700]})).plan)
  assert.equal((await a(request,400)).plan,undefined)
  assert.deepEqual(cloud.writes(),[])
 }
})

test('zone cleaning rechecks the drawing when a wall arrives during preflight',async t=>{
 const {draw,plan,run}=await zonePair(t)
 const token=await plan()
 let changed=false
 cloud.data.getChargeState=()=>{
  draw([{room:null,closed:false,points:[[700,750],[950,1110]]}])
  changed=true
  return {isCharging:1}
 }
 await run(token)
 assert.ok(changed)
 assert.deepEqual(cloud.writes(),[])
})

test('zone cleaning binds the action, tab, explicit confirmation, ticket and reviewed coordinates',async t=>{
 const {a,b,read,login,plan,view,run,advance}=await zonePair(t,{roomRuns:true})
 await login(b)
 await run(await plan(),400,{},b)
 await run(await plan(),400,{confirm:false})
 await run(await plan(),400,{corners:[100,100,1500,1500]})
 await run(await plan(),400,{box:[100,100,1500,1500]})
 await run(await plan(),400,{action:'RoomRun'})
 await run(await plan(),400,{action:'Start'})
 const rooms=await a({op:'route',ids:['1'],base:'0',...view})
 assert.ok(rooms.plan)
 await run(rooms.plan)
 const current=await plan(),{ticket}=await a(read)
 advance(16000)
 await a({op:'control',action:'ZoneRun',confirm:true,plan:current,ticket},400)
 const expiredPlan=await plan()
 advance(61000)
 await run(expiredPlan)
 assert.deepEqual(cloud.writes(),[])
})

for(const drawing of ['unchanged','changed outline','new wall']){
 test('zone cleaning checks the final drawing on the same floor with '+drawing,async t=>{
  const {plan,run}=await zonePair(t)
  const token=await plan()
  const edge=drawing==='changed outline'?1250:2000
  const info={2:['1;0,0;'+edge+',0;'+edge+',2000;0,2000;0,0']}
  if(drawing==='new wall')info[1]=['3;1000,500;1000,900']
  let checked=false
  cloud.data.getChargeState=()=>{
   cloud.data.getMapInfo_V2=()=>{checked=true;return {mid:'1',using:1,info}}
   return {isCharging:1}
  }
  await run(token,drawing==='unchanged'?200:400)
  assert.ok(checked)
  assert.deepEqual(cloud.writes(),drawing==='unchanged'?['clean_V2']:[])
 })
}

for(const change of ['low battery','off dock','already moving','pending rooms','pending zone','changed graph','cached map','floor switch','stale label','expired during status']){
 test('zone cleaning stops before dispatch on '+change,async t=>{
  const {b,login,plan,run,advance,view}=await zonePair(t)
  await login(b)
  const token=await plan()
  if(change==='low battery')cloud.data.getBattery={value:19}
  if(change==='off dock')cloud.data.getChargeState={isCharging:0}
  if(change==='already moving')cloud.data.getCleanInfo_V2={state:'clean'}
  if(change==='pending rooms')cloud.data.getCleanInfo_V2={state:'idle',cleanState:{content:{type:'spotArea',value:'1'}}}
  if(change==='pending zone')cloud.data.getCleanInfo_V2={state:'idle',cleanState:{content:{type:'customArea',value:'0,0,1500,1500'}}}
  if(change==='changed graph')cloud.data.getMapSet_V2.subsets[1][5]=999
  if(change==='cached map'){
   cloud.silent.add('getMapInfo_V2')
   cloud.data.getCachedMapInfo={info:[{mid:'1',using:1}]}
  }
  if(change==='floor switch')cloud.data.getChargeState=()=>{cloud.data.getMapInfo_V2={mid:'2',using:1};return {isCharging:1}}
  if(change==='stale label')await b({op:'edit',room:'1',revision:view.floorRevision,names:['Other']})
  if(change==='expired during status')cloud.data.getChargeState=()=>{advance(61000);return {isCharging:1}}
  await run(token)
  assert.deepEqual(cloud.writes(),[])
 })
}

test('zone cleaning allows Stop during preflight and never proceeds afterward',async t=>{
 const {b,login,plan,run}=await zonePair(t)
 await login(b)
 const token=await plan()
 const started=Promise.withResolvers(),release=Promise.withResolvers(),mock=global.fetch
 t.after(()=>{release.resolve();global.fetch=mock})
 global.fetch=async(url,options)=>{
  if(JSON.parse(options.body).cmdName==='getChargeState'){
   started.resolve()
   await release.promise
  }
  return mock(url,options)
 }
 const sent=[]
 cloud.data.clean_V2=body=>{sent.push(body.act);return {}}
 const pending=run(token)
 await Promise.race([started.promise,pending.then(()=>assert.fail('Preflight was skipped'))])
 await b({op:'control',action:'Stop'})
 release.resolve()
 await pending
 assert.deepEqual(sent,['stop'])
})

test('zone cleaning consumes a plan even when acknowledgement is lost and holds other starts',async t=>{
 const {b,login,plan,run,advance,read}=await zonePair(t)
 await login(b)
 const token=await plan()
 cloud.silent.add('clean_V2')
 await run(token)
 cloud.silent.clear()
 advance(2000)
 await b({op:'control',action:'Start',ticket:(await b(read)).ticket},400)
 advance(24000)
 await run(token)
 assert.deepEqual(cloud.writes(),['clean_V2'])
})

test('zone cleaning cannot use a saved room missing from the latest drawing',async t=>{
 const {a,draw,read,request,frame}=await zonePair(t)
 assert.ok((await a(request)).plan)
 draw([{room:null,closed:false,points:[[3000,0],[3000,3000]]}])
 const {floor,coverage}=await a(read)
 assert.notEqual(floor.revision,frame.floor.revision)
 assert.ok(floor.rooms.some(room=>room.room==='1'&&room.closed))
 assert.equal((await a({...request,floorRevision:floor.revision,graph:coverage.graph},400)).plan,undefined)
 assert.deepEqual(cloud.writes(),[])
})

test('zone cleaning starts the shared watch and flags a write overtaken by Stop',async()=>{
 for(const late of [false,true]){
  const started=Promise.withResolvers(),release=Promise.withResolvers(),sent=[]
  const r={users:new Set(),client:{
   async handle(){return {clean:'idle',battery:60,dock:'charging'}},
   async checkRooms(){return '1'},async checkActiveFloor(){},
   async remote(action){
    sent.push(action)
    if(late&&action==='ZoneRun'){started.resolve();await release.promise}
   }
  }}
  const plan={action:'ZoneRun',mid:'1',ids:['1'],until:60000,box:[400,300,1500,1700]}
  const pending=control(r,{action:'ZoneRun'},()=>true,()=>1000,plan)
  if(late){
   await Promise.race([started.promise,pending.then(()=>assert.fail('Mock write never started'))])
   await control(r,{action:'Stop'},()=>true,()=>1000)
   release.resolve()
   await assert.rejects(pending)
   assert.equal(r.late.action,'ZoneRun')
   assert.equal(r.startWatch,null)
  }else{
   assert.equal((await pending).ack,true)
   assert.equal(r.startWatch.until,26000)
  }
  assert.deepEqual(sent,late?['ZoneRun','Stop']:['ZoneRun'])
 }
})

async function profilePair(t,profile){
 cloud.reset()
 t.after(()=>cloud.reset())
 cloud.data.getMapInfo_V2={mid:'1',using:1}
 cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:[
  ['0','Den',0,'1',0,0,0,'2-1-2'],
  ['1','Hall',0,'0-2',0,300,0,profile],
  ['2','Office',0,'1-03',0,600,0,'2-9-1'],
  ['03','Study',0,'2',0,900,0,'2-0-2','private']
 ]}
 const {a,b,read,login}=await remotePair(t,()=>100000,{roomRuns:true,guests:['two@example.com']})
 await login(a)
 const preview=async c=>{
  await c(read)
  const {coverage,floor,ticket}=await c(read)
  assert.doesNotMatch(JSON.stringify(coverage),/roomProfiles|roomSettings|passes|private/)
  const query={op:'route',ids:['03','1','2'],base:'0',graph:coverage.graph,floorRevision:floor.revision}
  return {query,ticket}
 }
 return {a,b,preview,...await preview(a)}
}

test('room profiles expose only selected, recognized values to owners with a runnable plan',async t=>{
 const {a,b,preview,query,ticket}=await profilePair(t,'1-1000-0')
 await b({op:'login',country:'ca',email:'two@example.com',password:'fake'})
 await b({op:'select',index:0})
 const guest=await b((await preview(b)).query)
 const stale=await a({...query,floorRevision:query.floorRevision-1})
 for(const route of [guest,stale]){
  assert.equal(route.plan,undefined)
  assert.doesNotMatch(JSON.stringify(route),/roomProfiles|roomSettings|passes|private/)
 }
 const count=cloud.sent.length
 const route=await a(query)
 assert.ok(route.plan)
 assert.deepEqual(route.roomProfiles,{'1':{passes:1,speed:1000,water:0},'03':{passes:2,speed:0,water:2}})
 assert.doesNotMatch(JSON.stringify(route),/roomSettings|1-1000-0|2-9-1|private/)
 assert.equal(cloud.sent.length,count,'preview uses the existing catalog')
 const reads=()=>cloud.sent.filter(n=>n==='getMapSet_V2').length,before=reads()
 await a({op:'control',action:'RoomRun',ticket,plan:route.plan,confirm:true})
 assert.equal(reads(),before+1,'same single room preflight')
 assert.deepEqual(cloud.writes(),['clean_V2'])
})

for(const [change,old,next] of [['changed','1-1-1','2-1-1'],['appeared',null,'2-1-1'],['disappeared','1-1-1','bad']]){
 test('room profiles refuse a run if selected settings '+change+' after review',async t=>{
  const {a,query,ticket,preview}=await profilePair(t,old)
  const {plan}=await a(query)
  assert.ok(plan)
  cloud.data.getMapSet_V2.subsets[1][7]=next
  const expected=next==='bad'?undefined:{passes:2,speed:1,water:1}
  const result=await a({op:'control',action:'RoomRun',ticket,plan,confirm:true,roomProfiles:{'1':expected}},400)
  assert.match(result.error,/settings changed/i)
  assert.deepEqual(cloud.writes(),[])
  const fresh=await preview(a)
  assert.notEqual(fresh.query.graph,query.graph)
  await a(query,400)
  const retry=await a(fresh.query)
  assert.ok(retry.plan)
  assert.deepEqual(retry.roomProfiles['1'],expected)
 })
}
