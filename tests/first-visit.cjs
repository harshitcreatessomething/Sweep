'use strict'
// Rehearsal of the first supervised visit: every plausible answer of the real Cube, given by
// a simulated one. Run with Node 24: node --test tests/first-visit.cjs
// Each row says how the Cube behaves, what the owner presses, what went out and what Sweep
// then says. docs/VISIT-SCENARIOS.md holds the same rows, and the last test compares them.
// After a change: SCENARIOS=/tmp/scenarios.json node --test tests/first-visit.cjs
// writes the document again, and the rows as JSON to that file.
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),http=require('node:http'),path=require('node:path'),vm=require('node:vm')
const {cloud}=require('../map-mock.cjs')
const {create}=require('../hosted.cjs')
const root=path.join(__dirname,'..'),file=name=>fs.readFileSync(path.join(root,name),'utf8')
const sources={live:file('web-login.html'),cube:file('web-cube.js'),schedule:file('web-schedule.js'),zone:file('web-zone-edit.js')}
// Words that the page chooses. They have to stand in the page exactly like this.
const words=(from,text)=>{assert.ok(sources[from].includes(text),from+' no longer says: '+text);return text}
const judge=vm.runInNewContext(file('start-result.js')+';startResult')
const statusLine=vm.runInNewContext(sources.live.slice(sources.live.indexOf('function statusLine('),sources.live.indexOf("const panel=document.createElement('section')"))+';statusLine',{names:id=>'Room '+id})
const turn=()=>new Promise(ok=>setImmediate(ok))
const rect=(a,b,c,d)=>[a,b,a,d,c,d,c,b],copy=structuredClone

// ---- The simulated Cube. It obeys, unless a scenario replaces one of its answers.
function simulated(){
 const c={clean:'idle',dock:1,battery:64,mid:'7',content:null,next:10,round:0,sent:[],
  spot:{x:500,y:500,invalid:0},
  rooms:[['0','Den',0,'1',0,0,0],['1','Hall',0,'0',0,300,0]],
  zones:{vw:[['1',...rect(3000,2000,4000,3000)]],mw:[['5',...rect(3000,200,4500,1200)]]},
  plans:[{sid:'18000000000001',mid:'7',hour:8,minute:25,repeat:'0001000',enable:1,state:0,trigger:'app',content:{name:'clean',jsonStr:JSON.stringify({router:'plan',content:{type:'auto'}})}}],
  kept:{Block:{enable:0,start:'22:0',end:'8:00'},ChildLock:{on:0},Volume:{volume:4,total:10},BreakPoint:{enable:1},CarpertPressure:{enable:1},AutoEmpty:{enable:1,status:0},
   WashInterval:{interval:15},DryingDuration:{duration:180},Ota:{ver:'6.3.0',supportAuto:1,autoSwitch:0}},
  parts:[{type:'brush',left:900,total:1800},{type:'heap',left:5000,total:9000}]}
 const d=cloud.data
 d.getBattery=()=>c.battery==null?{}:{value:c.battery}
 d.getChargeState=()=>c.dock==null?{}:{isCharging:c.dock}
 d.getCleanInfo_V2=()=>({state:['idle','error','washing'].includes(c.clean)?c.clean:'clean',cleanState:{motionState:c.clean,...(c.content&&{content:c.content})}})
 d.getError={code:[0]}
 d.clean_V2=({act,content})=>{
  if(act==='start')Object.assign(c,{clean:'working',dock:0,content})
  if(act==='resume'&&c.clean==='pause')Object.assign(c,{clean:'working',dock:0})
  if(act==='pause'&&c.clean==='working')c.clean='pause'
  if(act==='stop')Object.assign(c,{clean:'idle',content:null})
  return {}
 }
 d.charge=()=>{c.clean='goCharging';return {}}
 d.getMapInfo_V2=()=>({mid:c.mid,using:1})
 d.getPos_V2=()=>({mid:c.mid,chargePos:[c.spot],deebotPos:c.spot})
 d.getMapSet_V2=({type})=>({mid:c.mid,type,subsets:copy(type==='ar'?c.rooms:c.zones[type])})
 d.setMapSubSet=({id,...q})=>{
  if(q.act==='add')c.zones[q.type].push([String(c.next++),...JSON.parse(q.value).map(v=>v+c.round)])
  else c.zones[q.type]=c.zones[q.type].filter(row=>row[0]!==q.mssid)
  return {}
 }
 d.getSched_V2=()=>copy(c.plans)
 d.setSched_V2=({id,act,...row})=>{
  const at=c.plans.findIndex(p=>p.sid===row.sid)
  if(act==='add')c.plans.push(row);else if(act==='mod')c.plans[at]=row;else c.plans.splice(at,1)
  return {}
 }
 for(const key of Object.keys(c.kept)){
  d['get'+key]=()=>({...c.kept[key]})
  d['set'+key]=({id,...q})=>{if(!q.act)Object.assign(c.kept[key],q);return {}}
 }
 d.getLifeSpan=()=>copy(c.parts)
 d.resetLifeSpan=({type})=>{const p=c.parts.find(p=>p.type===type);p.left=p.total;return {}}
 return c
}
// What went out, in the words of the document.
const named={'clean_V2 start':'Start','clean_V2 pause':'Pause','clean_V2 resume':'Resume','clean_V2 stop':'Stop','charge go':'Dock',
 'setMapSubSet add':'Add zone','setMapSubSet del':'Delete zone','setSched_V2 add':'Add schedule','setSched_V2 del':'Delete schedule',
 setChildLock:'Child lock',setVolume:'Voice volume',setBlock:'Do Not Disturb','setWashMop start':'Wash the mop',resetLifeSpan:'Reset part'}

async function visit(t,{lines}={}){
 cloud.reset()
 const cube=simulated(),origin='https://test.invalid',dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-visit-'))
 const w={cube,time:100000,pending:0,wire:[],answer:null,hold:null}
 const real=global.fetch
 global.fetch=async(url,opts)=>{
  const q=JSON.parse(opts.body),name=q.cmdName??q.td,data=q.payload?.body.data
  if(!/^get/i.test(name)){
   const said=named[data?.act?name+' '+data.act:name]
   assert.ok(said,'unexpected command '+name)
   w.wire.push(data.content?.type==='spotArea'?'Room '+data.content.value:said)
  }
  w.pending++
  try{
   const held=w.hold?.name===name&&w.hold
   if(held){w.hold=null;held.entered.resolve();await held.release.promise}
   // An answer of the Yeedi cloud itself, when it does not pass the request on.
   if(w.answer)return {ok:true,json:async()=>w.answer}
   if(cloud.down.has(name)){cloud.sent.push(name);return {ok:false,status:500}}
   return await real(url,opts)
  }finally{w.pending--}
 }
 const outline=lines??[{room:'0',closed:true,points:[[0,0],[5000,0],[5000,4000],[0,4000],[0,0]]}]
 const server=create({origin,dir,key:Buffer.alloc(32,5),now:()=>w.time,enableRemote:true,roomRuns:true,cubeSettings:true,testEmail:'one@example.com',
  listen(session,active,feed){feed.onDrawing({mid:'7',at:100,lines:outline});return {snapshot:()=>({status:'mock'}),close(){}}}})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(async()=>{t.mock.timers.reset();await new Promise(ok=>server.close(ok));global.fetch=real;cloud.reset();fs.rmSync(dir,{recursive:true,force:true})})
 let cookie='',binding
 w.ask=q=>new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port:server.address().port,method:'POST',path:'/floor',headers:{host:'test.invalid',origin,cookie,'content-type':'application/json','x-forwarded-proto':'https'}},r=>{
   let text='';r.setEncoding('utf8')
   r.on('data',v=>text+=v).on('end',()=>{
    const data=JSON.parse(text||'{}')
    cookie=r.headers['set-cookie']?.[0].split(';')[0]??cookie;binding=data.binding??binding
    resolve({status:r.statusCode,...data})
   })
  })
  req.on('error',reject);req.end(JSON.stringify({binding,...q}))
 })
 w.login=async()=>{
  assert.equal((await w.ask({op:'login',email:'one@example.com',country:'ca',password:'fake'})).status,200)
  assert.equal((await w.ask({op:'select',index:0})).status,200)
 }
 await w.login()
 // Time only passes when the rehearsal says so.
 t.mock.timers.enable({apis:['setTimeout']})
 w.advance=async ms=>{
  for(let left=ms;left>0;left-=250){w.time+=Math.min(250,left);t.mock.timers.tick(Math.min(250,left));await turn()}
  for(let i=0;i<4;i++)await turn()
 }
 // Wait for an answer. Time passes only while the Cube takes its own time.
 w.during=async(promise,limit=Infinity)=>{
  let open=true
  const began=w.time
  const done=promise.finally(()=>{open=false}).catch(()=>{})
  while(open){for(let i=0;i<6;i++)await turn();if(open&&w.pending&&!w.held)await w.advance(250);if(w.time-began>=limit)return null}
  await done;return promise
 }
 w.read=()=>w.during(w.ask({op:'read'}))
 w.fresh=async()=>{await w.advance(750);let r;for(let i=0;i<20;i++){r=await w.read();if(r.ticket)return r}assert.fail('No ticket')}
 // One press on a control. `other` happens while the command with that name is on its way.
 w.control=async(action,extra={})=>{
  const halt=['Stop','Pause'].includes(action)
  return w.during(w.ask({op:'control',action,...(!halt&&{ticket:extra.ticket??(await w.fresh()).ticket}),...extra}))
 }
 w.meanwhile=async(name,start,other)=>{
  const held=w.hold={name,entered:Promise.withResolvers(),release:Promise.withResolvers()}
  w.held=true
  const first=start()
  try{
   await Promise.race([held.entered.promise,first.then(()=>assert.fail('expected '+name))])
   await other()
  }finally{w.held=false;held.release.resolve()}
  return w.during(first)
 }
 // What the page then shows. The same steps as operate(), updateRemote() and expireControls().
 w.follow=async(r,action,roomIds=null)=>{
  if(r.status!==200)return r.error
  const start=['Start','Resume','RoomRun'].includes(action),expect={action,start,at:r.at,time:w.time,roomIds}
  const states={Pause:['paused'],Stop:['idle'],Dock:['goCharging','goCharge']}[action]
  words('live','Sent. Checking robot status…')
  for(;;){
   await w.advance(2500)
   const frame=await w.read()
   if(start){
    if(frame.at>(expect.sampleAt??expect.at)){
     expect.sampleAt=frame.at;expect.received=w.time
     const out=judge(expect,frame.state||{clean:'unknown'})
     if(out.done)return out.text
    }
   }else if(frame.at>expect.at&&frame.state?.clean==='error')return words('live','The Cube reported a fault. Open Checks for details.')
   else if(frame.at>expect.at&&(states.includes(frame.state?.clean)||action==='Dock'&&frame.state?.dock==='charging'))return statusLine(frame.state)
   else if(action!=='Dock'&&['clean','cleaning','working'].includes(frame.state?.clean)&&frame.at-expect.at>=8000)return words('live',stays)
   if(w.time-expect.time>=25000){
    if(!start)return words('live','No matching status in 25 seconds. Check the Cube before trying again.')
    const stale=!(expect.sampleAt-expect.at>=15000)||w.time-expect.received>11000
    return judge(expect,stale?{clean:'unknown'}:null,true).text
   }
  }
 }
 w.press=async(action,extra)=>{const r=await w.control(action,extra);return {status:r.status,says:await w.follow(r,action)}}
 // The Cube is already cleaning. Set without a command.
 w.cleaning=()=>Object.assign(cube,{clean:'working',dock:0,content:{type:'auto'}})
 w.route=async()=>{
  for(let i=0;i<40;i++){
   const {coverage,floor}=await w.read()
   if(coverage?.rooms?.length&&floor){
    const r=await w.ask({op:'route',ids:['1'],base:'0',graph:coverage.graph,floorRevision:floor.revision})
    if(r.plan)return r.plan
   }
   await w.advance(750)
  }
  assert.fail('No route')
 }
 w.room=async plan=>{const r=await w.control('RoomRun',{plan,confirm:true});return {status:r.status,says:await w.follow(r,'RoomRun',['1'])}}
 return w
}

const rows=[]
// `sent` lists every command in order. `after` is the next reading: job, dock and battery.
function scene(id,area,cube,{act,sent=[],status=200,says,after,also,means,next,stop=200,options}){
 test(id+' '+cube,async t=>{
  const w=await visit(t,options),r=await act(w)
  assert.equal(r.says,says)
  assert.equal(r.status,status)
  assert.deepEqual(w.wire,sent)
  if(after!==undefined){
   await w.advance(1000)
   const {state}=await w.read()
   assert.equal(state?[state.clean,state.dock,state.battery].map(v=>v??'unknown').join(', '):null,after)
  }
  await also?.(w,r)
  // Nothing is ever sent a second time by itself.
  const count=w.wire.length
  await w.advance(30000)
  assert.equal(w.wire.length,count,'repeated '+w.wire.slice(count))
  if(stop===401)assert.equal((await w.control('Stop')).status,401)
  else for(const n of [1,2]){
   assert.equal((await w.control('Stop')).status,stop)
   assert.deepEqual(w.wire.slice(count),Array(n).fill('Stop'),'one Stop for one press')
  }
  rows.push({id,area,cube,says:r.says,sent:sent.length?sent.join(', then '):'Nothing',means,next})
 })
}


// ---- Start, Stop, Pause, Resume, Dock
const START='Start (Clean all)',STOP='Stop',MOVE='Pause, Resume, Dock',ROOM='One room'
const again='No confirmation. Check the Cube before trying again. Use its power button if needed.'
const stays='The Cube has not confirmed that it stopped. Press Stop again or use the button on the Cube.'
const waited='No matching status in 25 seconds. Check the Cube before trying again.'
const start=w=>w.press('Start'),stop=w=>{w.cleaning();return w.press('Stop')}
const ignores=()=>{cloud.data.clean_V2=cloud.data.charge=()=>({})}
// The command meets this answer. Afterwards the Cube answers again.
const once=(name,how)=>async(w,run)=>{
 if(how==='silent')cloud.silent.add(name)
 if(how==='down')cloud.down.add(name)
 if(how==='code')cloud.codes[name]=500
 const r=await run(w)
 cloud.silent.clear();cloud.down.clear();cloud.codes={}
 return r
}
const met=(name,how,run)=>w=>once(name,how)(w,run)
const idle='idle, charging, 64',busy='clean, not charging, 64'

scene('start-works',START,'It leaves the dock and cleans.',{act:start,sent:['Start'],says:'Cleaning started.',after:busy,
 means:'The Cube itself reports the cleaning.',next:'Press Stop and see it stop.'})
scene('start-slow',START,'It accepts the start and leaves the dock after 10 seconds.',{act:w=>{
  const go=cloud.data.clean_V2;cloud.data.clean_V2=d=>{if(d.act!=='start')return go(d);setTimeout(()=>go(d),10000);return {}}
  return start(w)
 },sent:['Start'],says:'Cleaning started.',after:busy,means:'Until then the page says "Checking for cleaning…". That is normal.',next:'Wait. Do not press again.'})
scene('start-stays',START,'It accepts the start but stays on the dock for 25 seconds.',{act:w=>{ignores();return start(w)},sent:['Start'],
 says:'The Cube did not start. It stayed idle on the dock. Check that the path off the dock is clear.',after:idle,
 means:'The start arrived, but the Cube did nothing with it.',next:'Look at the Cube and the Yeedi app for a fault. Then try once more.'})
scene('start-washing',START,'It washes the mop first, for longer than 25 seconds.',{act:w=>{
  cloud.data.clean_V2=({act})=>{w.cube.clean=act==='start'?'washing':'idle';return {}}
  return start(w)
 },sent:['Start'],says:'Start unconfirmed after 25 seconds. It is washing the mop. Check the Cube in person.',after:'washing, charging, 64',
 means:'The Cube is probably getting ready. It can leave the dock at any moment.',next:'Stay beside it and wait. Do not press Start again.'})
scene('start-on-dock',START,'It reports cleaning but is still on the dock.',{act:w=>{
  cloud.data.clean_V2=({act})=>{w.cube.clean=act==='start'?'working':'idle';return {}}
  return start(w)
 },sent:['Start'],says:'Start unconfirmed after 25 seconds. The Cube reports cleaning but is still on the dock. Check the Cube in person.',after:'clean, charging, 64',
 means:'Its two answers do not fit together. It may be about to leave.',next:'Watch it. Press Stop if you do not want it to drive.'})
scene('start-silent',START,'It gives no answer to the start.',{act:met('clean_V2','silent',start),sent:['Start'],status:400,says:again,after:idle,
 means:'Nobody knows whether the start arrived. Sweep blocks another start for 25 seconds.',next:'Watch the Cube for 25 seconds. Press Stop if it moves.'})
scene('start-lost',START,'It starts, but its answer is lost.',{act:w=>{
  const go=cloud.data.clean_V2;cloud.data.clean_V2=d=>{go(d);cloud.down.add('clean_V2');return {}}
  return start(w).finally(()=>cloud.down.clear())
 },sent:['Start'],status:400,says:again,after:busy,means:'The Cube cleans although Sweep got no confirmation. The status line shows it a second later.',next:'Press Stop.',
 also:()=>{cloud.data.clean_V2=()=>({})}})
scene('start-500',START,'The Yeedi cloud answers with an error.',{act:met('clean_V2','down',start),sent:['Start'],status:400,says:again,after:idle,
 means:'The start may or may not have arrived.',next:'Watch the Cube for 25 seconds. Then try once more.'})
scene('start-refused',START,'It refuses the start (an error code in its answer).',{act:met('clean_V2','code',start),sent:['Start'],status:400,says:again,after:idle,
 means:'Sweep uses the same words as for a lost answer and does not show the code.',next:'Wait 25 seconds, look for a fault in the Yeedi app, then try once more.'})
const brief=(from,to)=>w=>{
 ignores()
 const began=w.time+750,now=()=>w.time-began
 cloud.data.getError=()=>({code:[now()>=from&&now()<to?104:0]})
 return start(w)
}
scene('start-brief-fault',START,'It stays on the dock and shows a fault for one second, just when Sweep looks.',{act:brief(3500,4500),sent:['Start'],
 says:'The Cube did not start. It stayed idle on the dock. A brief fault cleared — dirty drop sensors (104). Open Checks to review the fault.',after:idle,
 means:'Sweep looks about every four seconds after a start and remembers what it saw.',next:'Clean what the fault names, then try once more.'})
scene('start-missed-fault',START,'The same fault, but between two looks.',{act:brief(5000,6000),sent:['Start'],
 says:'The Cube did not start. It stayed idle on the dock. Check that the path off the dock is clear.',after:idle,
 means:'Sweep did not see the fault. It does not say that there was none.',next:'Listen to what the Cube says aloud and check the Yeedi app.'})
scene('start-fault-stays',START,'It leaves the dock and gets stuck.',{act:w=>{
  const go=cloud.data.clean_V2
  cloud.data.clean_V2=d=>{go(d);if(d.act==='start'){w.cube.clean='error';cloud.data.getError={code:[105]}}return {}}
  return start(w)
 },sent:['Start'],says:'Start unconfirmed after 25 seconds. The Cube reported a fault — Cube stuck (105). Open Checks to review the fault.',after:'error, not charging, 64',
 means:'It did leave the dock, but Sweep never saw it cleaning. The fault is still there.',next:'Press Stop, free the Cube, put it on the dock.'})
scene('start-no-battery',START,'It does not report its battery.',{act:w=>{w.cube.battery=null;return start(w)},status:400,says:'Command cancelled. Check robot status.',after:null,
 means:'Without a battery reading Sweep treats the whole status as unknown. Stop still works.',next:'Wait a minute for the next status. If it stays like this, end the test and note it.'})
scene('start-no-dock',START,'It does not say whether it is on the dock.',{act:w=>{w.cube.dock=null;return start(w)},status:400,says:'Dock status unavailable. Refresh before starting.',after:'idle, unknown, 64',
 means:'Usually the button is grey already, with "Dock status unknown. Start and steering are unavailable."',next:'Put it on the dock again and wait a minute for the next status.'})
scene('start-busy',START,'It is already doing something else, for example washing the mop.',{act:w=>{w.cube.clean='washing';return start(w)},status:400,says:'Robot status changed. Check the current job.',after:'washing, charging, 64',
 means:'Sweep starts only an idle Cube.',next:'Wait until the status line says that it is charging or idle.'})
scene('start-twice',START,'Start is pressed again within 25 seconds.',{act:async w=>{ignores();await w.control('Start');await w.advance(5000);return w.press('Start')},sent:['Start'],status:400,
 says:'A start was already sent. Check the Cube before trying again.',after:idle,means:'The second press sent nothing. Usually the button is grey during this time.',next:'Wait until the first start has its result.'})
scene('start-old-page',START,'The page was open for more than 15 seconds without a new status.',{act:async w=>{const {ticket}=await w.fresh();await w.advance(15000);return w.press('Start',{ticket})},status:400,
 says:'Controls expired. Wait for a fresh status.',after:idle,means:'Sweep does not start from an old view.',next:'Wait for the next status and press again.'})

scene('stop-works',STOP,'It stops.',{act:stop,sent:['Stop'],says:'Idle · 64% battery',after:'idle, not charging, 64',means:'The Cube itself reports that it is idle.',next:'Go on with the plan.'})
scene('stop-ignored',STOP,'It accepts the stop but still reports cleaning.',{act:w=>{ignores();return stop(w)},sent:['Stop'],says:stays,after:busy,
 means:'An accepted stop is no proof. Sweep says this after about 8 seconds, as soon as new readings disagree.',next:'Look at the Cube. If it still drives, use its power button at once. The test ends here.'})
scene('stop-paused',STOP,'It stands still but reports a paused job.',{act:w=>{w.cleaning();cloud.data.clean_V2=()=>{w.cube.clean='pause';return {}};return w.press('Stop')},sent:['Stop'],says:waited,after:'paused, not charging, 64',
 means:'The Cube kept the job. A Resume would go on with it.',next:'Press Stop once more. Note it.'})
scene('stop-silent',STOP,'It gives no answer.',{act:met('clean_V2','silent',stop),sent:['Stop'],status:400,says:again,after:busy,
 means:'Nobody knows whether the stop arrived.',next:'If it still drives, use its power button. You can also press Stop again.'})
scene('stop-500',STOP,'The Yeedi cloud answers with an error every time.',{act:w=>{cloud.down.add('clean_V2');return stop(w)},sent:['Stop'],status:400,says:again,after:busy,stop:400,
 means:'Stop from the phone does not work now. Every press sends one more stop.',next:'Use the power button. The test ends here.'})
scene('stop-refused',STOP,'It refuses the stop (an error code in its answer).',{act:w=>{cloud.codes.clean_V2=500;return stop(w)},sent:['Stop'],status:400,says:again,after:busy,stop:400,
 means:'The Cube does not accept this command.',next:'Use the power button. The test ends here.'})
scene('stop-blind',STOP,'It stops, but every status reading fails.',{act:w=>{for(const n of ['getBattery','getCleanInfo_V2','getChargeState'])cloud.down.add(n);return stop(w)},sent:['Stop'],says:waited,after:null,
 means:'Stop goes out even without a status. Sweep cannot see what it did.',next:'Look at the Cube. Wait for the status to come back before you go on.'})
scene('stop-during-check',STOP,'Stop is pressed while Sweep still checks a start.',{act:async w=>{
  let r
  const first=await w.meanwhile('getBattery',()=>w.control('Start'),async()=>{r=await w.ask({op:'control',action:'Stop'})})
  assert.deepEqual([first.status,first.error],[400,'Command cancelled. Check robot status.'])
  return {status:r.status,says:await w.follow(r,'Stop')}
 },sent:['Stop'],says:'Charging · 64% battery',after:idle,means:'The start never went out.',next:'Go on.'})
const overtaken=async w=>{
 let r
 const first=await w.meanwhile('clean_V2',()=>w.control('Start'),async()=>{r=await w.ask({op:'control',action:'Stop'})})
 assert.deepEqual([first.status,first.error],[400,'Control interrupted. Check the Cube before trying again.'])
 const {late}=await w.read()
 assert.equal(late,'Start')
 words('live',"' may have reached the Cube after the last stop or pause. Watch the Cube and press Stop if it moves.'")
 return {status:r.status,says:'A '+late+' may have reached the Cube after the last stop or pause. Watch the Cube and press Stop if it moves.'}
}
scene('stop-overtakes',STOP,'Stop is pressed while a start is on its way, and the start arrives last.',{act:overtaken,sent:['Start','Stop'],
 says:'A Start may have reached the Cube after the last stop or pause. Watch the Cube and press Stop if it moves.',after:busy,
 means:'Sweep does not send a second stop by itself.',next:'If it moves, press Stop again.'})
scene('stop-twice',STOP,'Stop is pressed twice.',{act:async w=>{w.cleaning();await w.control('Stop');return w.press('Stop')},sent:['Stop','Stop'],says:'Idle · 64% battery',after:'idle, not charging, 64',
 means:'Two presses, two stops. That does no harm.',next:'Go on.'})

const paused=w=>{w.cleaning();w.cube.clean='pause'}
scene('pause-works',MOVE,'Pause: it pauses.',{act:w=>{w.cleaning();return w.press('Pause')},sent:['Pause'],says:'Paused · 64% battery',after:'paused, not charging, 64',means:'The Cube reports the pause.',next:'Wait 5 seconds, then Resume.'})
scene('pause-ignored',MOVE,'Pause: it accepts it but goes on cleaning.',{act:w=>{ignores();w.cleaning();return w.press('Pause')},sent:['Pause'],says:stays,after:busy,means:'The pause had no effect.',next:'Press Stop.'})
scene('pause-ended',MOVE,'Pause: the job has just ended.',{act:w=>{w.cube.dock=0;return w.press('Pause')},sent:['Pause'],says:waited,after:'idle, not charging, 64',means:'There was nothing to pause. The status line says "Idle".',next:'Nothing to do. Go on.'})
scene('pause-silent',MOVE,'Pause: no answer.',{act:met('clean_V2','silent',w=>{w.cleaning();return w.press('Pause')}),sent:['Pause'],status:400,says:again,after:busy,means:'Nobody knows whether the pause arrived.',next:'Look at the Cube. Press Stop if it goes on.'})
scene('resume-works',MOVE,'Resume: it goes on.',{act:w=>{paused(w);return w.press('Resume')},sent:['Resume'],says:'Cleaning started.',after:busy,means:'The Cube reports cleaning again.',next:'Press Stop.'})
scene('resume-ignored',MOVE,'Resume: it accepts it but stays paused.',{act:w=>{ignores();paused(w);return w.press('Resume')},sent:['Resume'],says:'The Cube did not start. The job is still paused. Review the paused job before starting another one.',after:'paused, not charging, 64',means:'The resume had no effect.',next:'Press Stop. Carry it home if needed.'})
scene('resume-ended',MOVE,'Resume: the job is already over.',{act:w=>{w.cube.dock=0;return w.press('Resume')},status:400,says:'Robot status changed. Check the current job.',after:'idle, not charging, 64',means:'Nothing was sent, because no job is paused.',next:'Start again if you want to clean.'})
scene('resume-silent',MOVE,'Resume: no answer.',{act:met('clean_V2','silent',w=>{paused(w);return w.press('Resume')}),sent:['Resume'],status:400,says:again,after:'paused, not charging, 64',means:'It may still start to drive.',next:'Watch it for 25 seconds. Press Stop if it moves.'})
scene('dock-works',MOVE,'Dock: it drives home.',{act:w=>{w.cube.dock=0;return w.press('Dock')},sent:['Dock'],says:'Returning to dock · 64% battery',after:'goCharging, not charging, 64',means:'The Cube reports the way home, not the arrival.',next:'Wait until the status line says "Charging".'})
scene('dock-ignored',MOVE,'Dock: it accepts it but does not move.',{act:w=>{ignores();w.cube.dock=0;return w.press('Dock')},sent:['Dock'],says:waited,after:'idle, not charging, 64',means:'The command had no effect.',next:'Carry it home.'})
scene('dock-docked',MOVE,'Dock: it is already on the dock.',{act:w=>w.press('Dock'),status:400,says:'Check the dock and robot status first.',after:idle,means:'Nothing was sent. Usually the button is grey.',next:'Nothing to do.'})
scene('dock-silent',MOVE,'Dock: no answer.',{act:met('charge','silent',w=>{w.cube.dock=0;return w.press('Dock')}),sent:['Dock'],status:400,says:again,after:'idle, not charging, 64',means:'It may still drive home.',next:'Watch it. Then press Dock once more or carry it home.'})

// ---- One room
const room=async w=>w.room(await w.route())
scene('room-works',ROOM,'It cleans the chosen room.',{act:room,sent:['Room 1'],says:'Cleaning started.',after:busy,means:'The Cube names the same room that you chose.',next:'Watch whether it really drives to that room.'})
scene('room-other',ROOM,'It starts, but names another room.',{act:w=>{const go=cloud.data.clean_V2;cloud.data.clean_V2=d=>go(d.content?{...d,content:{type:'spotArea',value:'0'}}:d);return room(w)},sent:['Room 1'],
 says:'Cleaning started. Different room order reported (room mismatch). Check the Cube now.',after:busy,means:'The room numbers of Sweep and the Cube do not fit.',next:'Press Stop. Write down which room it cleaned. Room cleaning stays off.'})
scene('room-unnamed',ROOM,'It starts, but does not name a room.',{act:w=>{const go=cloud.data.clean_V2;cloud.data.clean_V2=d=>go(d.content?{...d,content:null}:d);return room(w)},sent:['Room 1'],
 says:'Cleaning started. The Cube has not confirmed the rooms. Check the Cube now.',after:busy,means:'It may be cleaning the whole home.',next:'Watch where it goes. Press Stop if it leaves the room.'})
scene('room-refused',ROOM,'It refuses the room.',{act:met('clean_V2','code',room),sent:['Room 1'],status:400,says:again,after:idle,means:'The reviewed plan is used up. Nothing is sent again.',next:'Wait 25 seconds, press Compare routes again and try once more.'})
scene('room-map-changed',ROOM,'Its room list changed after the review.',{act:async w=>{const plan=await w.route();w.cube.rooms[1][5]=555;return w.room(plan)},status:400,says:'Map changed. Compare rooms again.',after:idle,means:'Nothing was sent.',next:'Press Compare routes again and check the rooms.'})
scene('room-other-floor',ROOM,'It is on another map than during the review.',{act:async w=>{const plan=await w.route();w.cube.mid='8';return w.room(plan)},status:400,says:'Map changed. Compare rooms again.',after:idle,means:'Nothing was sent.',next:'Check in the Yeedi app which map is in use.'})
scene('room-battery',ROOM,'Its battery is at 19 percent.',{act:async w=>{const plan=await w.route();w.cube.battery=19;return w.room(plan)},status:400,says:'Room cleaning requires an idle docked Cube with at least 20% battery and no pending room or zone job.',after:'idle, charging, 19',means:'Nothing was sent.',next:'Let it charge.'})


// ---- Settings on the Cube. The words as run() and set() in web-cube.js choose them.
const SET='Settings on the Cube'
const saved='Saved. Confirmed by your Cube',open='The Cube did not confirm the change. Read again before you try again.',elsewhere='This was changed somewhere else. Here is what the Cube reports now.'
const later='No confirmation. Read the settings again before you try again.',quiet='No answer from your Cube. Check that it is online.'
// What a panel says when the request itself fails, taken from the page.
const caught=(from,e)=>vm.runInNewContext(/catch\(e\)\{[^\n]*?tell\((.+?),true\)/.exec(sources[from])[1],{e})
const readSettings=w=>w.during(w.ask({op:'cube'}))
function listed(r){
 if(r.status!==200)return r.error
 const missing=Object.values(r.values).filter(v=>v===null).length
 return missing===9?words('cube','Your Cube did not report any of these settings.'):missing?words('cube','Your Cube does not report every setting. Only the ones it reported are shown.'):''
}
const kinds={
 lock:{label:'Child lock',get:'getChildLock',set:'setChildLock',box:'ChildLock',value:true,was:false,q:{op:'cubeSet',key:'childLock'},key:'childLock',text:{on:'1'},from:{on:'0'},other:{on:1},seen:true},
 volume:{label:'Voice volume',get:'getVolume',set:'setVolume',box:'Volume',value:5,was:4,q:{op:'cubeSet',key:'volume'},key:'volume',from:{volume:'4'},other:{volume:9},seen:9},
 quiet:{label:'Do Not Disturb',get:'getBlock',set:'setBlock',box:'Block',value:{on:true,from:'22:00',to:'08:00'},was:{on:false,from:'22:00',to:'08:00'},q:{op:'cubeSet',key:'quiet'},key:'quiet',from:{enable:'0'},other:{end:'7:0'},seen:{on:false,from:'22:00',to:'07:00'}}
}
async function change(w,k){
 const {pass}=await readSettings(w)
 await k.before?.(w)
 const r=await w.during(w.ask({...k.q,value:k.value,was:k.was,confirm:true,pass}))
 r.says=r.status!==200?r.error:r.changed?words('cube',elsewhere):r.value===null||JSON.stringify(r.value)!==JSON.stringify(k.value)?words('cube',open):words('cube',saved)
 return r
}
// Without a new reading there is no second attempt.
const spent=k=>async w=>{
 const count=w.wire.length,r=await w.ask({...k.q,value:k.value,was:k.was,confirm:true})
 assert.deepEqual([r.status,r.error,w.wire.length],[400,'Read the settings again first. Nothing was sent.',count])
}
const now=(k,value)=>async w=>assert.deepEqual((await readSettings(w)).values[k.key],value)
const texts=k=>{const get=cloud.data[k.get];cloud.data[k.get]=()=>Object.fromEntries(Object.entries(get()).map(([n,v])=>[n,String(v)]))}
for(const [id,k] of Object.entries(kinds)){
 const add=(name,does,rest)=>scene('set-'+id+'-'+name,SET,k.label+': '+does,rest)
 add('saved','it saves it.',{act:w=>change(w,k),sent:[k.label],says:saved,after:idle,also:now(k,k.value),means:'Sweep read the value again after the change.',next:'Compare it in the Yeedi app, then set it back.'})
 add('text','it reports values as text ("1" and not 1).',{act:w=>{texts(k);return change(w,k)},sent:[k.label],says:saved,also:now(k,k.value),means:'Sweep understands both forms.',next:'Compare it in the Yeedi app, then set it back.'})
 add('unknown','it does not know this setting.',{act:async w=>{cloud.silent.add(k.get);const r=await readSettings(w);assert.equal(r.values[k.key],null);return {...r,says:listed(r)}},says:'Your Cube does not report every setting. Only the ones it reported are shown.',
  also:async w=>assert.equal((await change(w,k)).error,'Your Cube does not report this setting. Nothing was sent.'),means:'The setting is not on the page. Nothing can be sent for it.',next:'Note it and use the Yeedi app for it.'})
 add('unchanged','it accepts the change, but the value stays.',{act:w=>{cloud.data[k.set]=()=>({});return change(w,k)},sent:[k.label],says:open,also:now(k,k.was),means:'Accepted is not saved. The page shows the old value.',next:'Stop with settings here and note it.'})
 add('refused','it refuses the change.',{act:w=>{cloud.codes[k.set]=500;return change(w,k)},sent:[k.label],status:400,says:later,also:async w=>{await spent(k)(w);await now(k,k.was)(w)},means:'Sweep does not know what the Cube holds and wants a new reading first.',next:'Press Read again. Note the setting.'})
 add('lost','it saves it, but the answer is lost.',{act:w=>{const go=cloud.data[k.set];cloud.data[k.set]=d=>{go(d);cloud.down.add(k.set);return {}};return change(w,k)},sent:[k.label],status:400,says:later,also:async w=>{await spent(k)(w);await now(k,k.value)(w)},means:'The change may be there. The next reading shows it.',next:'Press Read again before anything else.'})
 add('elsewhere','it was changed in the Yeedi app in the meantime.',{act:w=>change(w,{...k,before:w=>Object.assign(w.cube.kept[k.box],k.other)}),says:elsewhere,also:now(k,k.seen),means:'Nothing was sent. The page shows the new value.',next:'Close the Yeedi app, then set it again if you still want to.'})
}
scene('set-quiet-seconds',SET,'Do Not Disturb: it reports the times with seconds (22:00:00).',{act:w=>{
 cloud.data.getBlock=()=>{const {enable,...b}=w.cube.kept.Block;return {enable,start:b.start+':00',end:b.end+':00'}}
 return change(w,{...kinds.quiet,was:{on:false,from:null,to:null}})
},sent:['Do Not Disturb'],says:open,also:now(kinds.quiet,{on:true,from:null,to:null}),means:'Sweep cannot read this form of time. The times on the page are then only a suggestion.',next:'Check the times in the Yeedi app and note their form.'})
scene('set-none',SET,'It reports none of the settings.',{act:async w=>{for(const key of Object.keys(w.cube.kept))cloud.silent.add('get'+key);const r=await readSettings(w);return {...r,says:listed(r)}},says:'Your Cube did not report any of these settings.',means:'The Cube is online but knows none of these requests.',next:'Skip the settings today.'})

const accepted='The Cube accepted it. The station should wash the mop.'
const job=async w=>{const {pass}=await readSettings(w),r=await w.during(w.ask({op:'cubeDo',action:'Wash',confirm:true,pass}));return {...r,says:r.status===200?words('cube','The Cube accepted it. ')+words('cube','The station should wash the mop.'):r.error}}
const unsure='No confirmation. Check the Cube before trying again.'
scene('job-works',SET,'Wash the mop: it washes.',{act:job,sent:['Wash the mop'],says:accepted,means:'Accepted, not proven. Sweep does not check whether water runs.',next:'Listen to the station.'})
scene('job-ignored',SET,'Wash the mop: it accepts it and does nothing.',{act:w=>{cloud.data.setWashMop=()=>({});return job(w)},sent:['Wash the mop'],says:accepted,means:'Sweep cannot see the difference. That is why it says "should".',next:'If the station stays silent for a minute, note it.'})
scene('job-unknown',SET,'Wash the mop: it does not know this command, or gives no answer.',{act:w=>{cloud.silent.add('setWashMop');return job(w)},sent:['Wash the mop'],status:400,says:unsure,means:'It may still start.',next:'Listen for a minute. Then press Read again before the next step.'})
scene('job-refused',SET,'Wash the mop: it refuses.',{act:w=>{cloud.codes.setWashMop=500;return job(w)},sent:['Wash the mop'],status:400,says:unsure,means:'The answer does not say why. A water tank may be empty, full or missing.',next:'Check both tanks. Then press Read again and try once more.'})
scene('job-busy',SET,'Wash the mop: it is not idle on its dock.',{act:w=>{w.cube.dock=0;return job(w)},status:400,says:'The Cube has to be idle on its dock for this. Nothing was sent.',means:'Nothing was sent.',next:'Dock it first.'})

const renew=async(w,before)=>{
 const {pass,parts}=await readSettings(w),part=parts.find(p=>p.type==='brush')
 await before?.()
 const r=await w.during(w.ask({op:'cubeRenew',part:'brush',was:part?.left??50,confirm:true,pass}))
 return {...r,says:r.status!==200?r.error:r.changed?elsewhere:r.done?saved:open}
}
const left=n=>async w=>assert.equal((await readSettings(w)).parts.find(p=>p.type==='brush').left,n)
scene('part-saved',SET,'Part reset: the counter starts again.',{act:w=>renew(w),sent:['Reset part'],says:saved,also:left(100),means:'The Cube reports 100% again.',next:'Only do this after a new part. It cannot be undone.'})
scene('part-text',SET,'Part reset: it reports the counter as text.',{act:w=>{const get=cloud.data.getLifeSpan;cloud.data.getLifeSpan=()=>get().map(p=>({...p,left:String(p.left),total:String(p.total)}));return renew(w)},sent:['Reset part'],says:saved,also:left(100),means:'Sweep understands both forms.',next:'Only do this after a new part. It cannot be undone.'})
scene('part-unknown',SET,'Part reset: it does not report this part.',{act:w=>{w.cube.parts.shift();return renew(w)},status:400,says:'Your Cube does not report this part. Nothing was sent.',means:'Usually the part is not on the page at all.',next:'Use the Yeedi app for it.'})
scene('part-unchanged',SET,'Part reset: it accepts it, but the counter stays.',{act:w=>{cloud.data.resetLifeSpan=()=>({});return renew(w)},sent:['Reset part'],says:open,also:left(50),means:'The counter was not reset.',next:'Reset it in the Yeedi app.'})
scene('part-refused',SET,'Part reset: it refuses.',{act:w=>{cloud.codes.resetLifeSpan=500;return renew(w)},sent:['Reset part'],status:400,says:later,also:left(50),means:'The counter is most likely unchanged.',next:'Press Read again and look at the percentage.'})
scene('part-lost',SET,'Part reset: the counter starts again, but the answer is lost.',{act:w=>{const go=cloud.data.resetLifeSpan;cloud.data.resetLifeSpan=d=>{go(d);cloud.down.add('resetLifeSpan');return {}};return renew(w)},sent:['Reset part'],status:400,says:later,also:left(100),means:'The reset may have worked.',next:'Press Read again and look at the percentage.'})
scene('part-elsewhere',SET,'Part reset: it was reset in the Yeedi app in the meantime.',{act:w=>renew(w,()=>{w.cube.parts[0].left=1800}),says:elsewhere,also:left(100),means:'Nothing was sent.',next:'Nothing to do.'})

// ---- Schedules. The words as send() in web-schedule.js chooses them.
const PLAN='Schedules on the Cube'
const changed='The Cube reports the change.',different='The Cube reports something different. Check the schedules below.',unknown='Change unconfirmed. The Cube may still start. Check the Cube before making another change.'
const plans=async(w,q={do:'list'})=>{
 const r=await w.during(w.ask({op:'cubeSchedule',...q}))
 if(r.status!==200)return {...r,says:words('schedule',r.error)}
 if(q.do==='list')return {...r,says:words('schedule',r.unsupported?'Sweep can’t show every schedule. Check the Yeedi app for the others.':r.items.length?'Repeat on':r.silent?'The Cube did not say whether it has schedules. Add the first one in the Yeedi app, then read again.':'The Cube reports no schedules.')}
 return {...r,says:words('schedule',r.outcome==='stale'?'The schedule or map changed. Nothing was sent. Check the Cube again.':r.outcome==='confirmed'?changed:r.outcome==='different'?different:unknown)}
}
const addPlan={do:'add',time:'09:30',days:[1],rooms:['1'],confirm:true}
const plan=async(w,q=addPlan,before)=>{const {version}=await plans(w);await before?.();return plans(w,{...q,version})}
const erase={do:'delete',sid:'18000000000001',confirm:true}
const answers=value=>{cloud.data.getSched_V2=()=>value}
// A Cube without schedules answers with an empty object, as the real one did.
const bare=w=>{w.cube.plans.length=0;cloud.data.getSched_V2=()=>w.cube.plans.length?copy(w.cube.plans):{}}
const none='The Cube reports no schedules.'
scene('plan-empty-object',PLAN,'It answers without a list ({}). The real Cube did this before.',{act:w=>{answers({});return plans(w)},says:none,also:(w,r)=>assert.equal(r.canAdd,true),means:'Sweep takes it as no schedules.',next:'Check that the Yeedi app shows none either.'})
scene('plan-empty-list',PLAN,'It answers with an empty list.',{act:w=>{answers([]);return plans(w)},says:none,also:(w,r)=>assert.equal(r.canAdd,true),means:'No schedules.',next:'Go on.'})
scene('plan-null',PLAN,'It answers without any data (null).',{act:w=>{answers(null);return plans(w)},says:'The Cube did not say whether it has schedules. Add the first one in the Yeedi app, then read again.',also:(w,r)=>assert.equal(r.canAdd,false),means:'Sweep offers no new schedule, because it could not check the result.',next:'Do what the page says, or skip schedules today.'})
scene('plan-wrapped',PLAN,'It packs the list into something else, such as {schedules:[…]}.',{act:w=>{answers({schedules:w.cube.plans});return plans(w)},status:400,says:'Sweep can’t read the schedules on this Cube. Nothing was changed.',means:'This model uses another form. Sweep has to learn it first.',next:'Skip schedules today and note the words.'})
scene('plan-strange-row',PLAN,'One schedule has an unknown form.',{act:w=>{w.cube.plans[0].repeat='daily';return plans(w)},says:'Sweep can’t show every schedule. Check the Yeedi app for the others.',also:(w,r)=>assert.equal(r.canAdd,false),means:'Sweep hides what it does not understand and does not add anything next to it.',next:'Use the Yeedi app for schedules.'})
scene('plan-no-answer',PLAN,'It gives no answer to the question.',{act:w=>{cloud.silent.add('getSched_V2');return plans(w)},status:400,says:quiet,means:'Offline, or it does not know the question.',next:'If everything else works, skip schedules today.'})
scene('plan-added',PLAN,'Add: it saves the schedule.',{act:w=>plan(w),sent:['Add schedule'],says:changed,also:(w,r)=>assert.deepEqual(r.items.map(i=>i.time),['08:25','09:30']),means:'Sweep found it in a new reading.',next:'Compare it in the Yeedi app. Stay beside the Cube at that time.'})
scene('plan-first',PLAN,'Add: it saves its first schedule.',{act:w=>{bare(w);return plan(w)},sent:['Add schedule'],says:changed,means:'Sweep found it in a new reading.',next:'Compare it in the Yeedi app. Stay beside the Cube at that time.'})
scene('plan-number-map',PLAN,'Add: it saves it and reports the map as a number and not as text.',{act:w=>{const get=cloud.data.getSched_V2;cloud.data.getSched_V2=()=>get().map(p=>({...p,mid:Number(p.mid)}));return plan(w)},sent:['Add schedule'],says:changed,means:'The same map in another form.',next:'Compare it in the Yeedi app. Stay beside the Cube at that time.'})
scene('plan-dropped-field',PLAN,'Add: it saves it, but leaves out a technical field.',{act:w=>{const go=cloud.data.setSched_V2;cloud.data.setSched_V2=({trigger,...d})=>go(d);return plan(w)},sent:['Add schedule'],says:different,means:'Sweep confirms only what matches in full. The schedule can still be right, and the Cube will start.',next:'Compare time, days and rooms with the Yeedi app. Do not add it again.'})
scene('plan-other-time',PLAN,'Add: it saves another time, for example in another time zone.',{act:w=>{const go=cloud.data.setSched_V2;cloud.data.setSched_V2=d=>go({...d,hour:14});return plan(w)},sent:['Add schedule'],says:different,also:(w,r)=>assert.equal(r.items[1].time,'14:30'),means:'The list shows the time that the Cube holds.',next:'Delete it and use the Yeedi app for schedules.'})
scene('plan-other-id',PLAN,'Add: it saves it under another number.',{act:w=>{const go=cloud.data.setSched_V2;cloud.data.setSched_V2=d=>go({...d,sid:'19000000000009'});return plan(w)},sent:['Add schedule'],says:different,also:(w,r)=>assert.equal(r.items.length,2),means:'The schedule is there and the Cube will start. Sweep does not recognise it as its own.',next:'Look at the list below the words. Do not add it again.'})
scene('plan-refused',PLAN,'Add: it refuses.',{act:w=>{cloud.codes.setSched_V2=500;return plan(w)},sent:['Add schedule'],says:different,also:(w,r)=>assert.equal(r.items.length,1),means:'The new schedule is not in the list.',next:'Note it and use the Yeedi app.'})
scene('plan-missing',PLAN,'Add: it accepts it, but does not list it.',{act:w=>{cloud.data.setSched_V2=()=>({});return plan(w)},sent:['Add schedule'],says:different,also:(w,r)=>assert.equal(r.items.length,1),means:'Accepted is not saved.',next:'Press Check Cube once. Then look in the Yeedi app.'})
scene('plan-first-refused',PLAN,'Add: it refuses its first schedule and still answers without a list.',{act:w=>{bare(w);cloud.codes.setSched_V2=500;return plan(w)},sent:['Add schedule'],says:unknown,means:'Without a list nobody can tell.',next:'Press Check Cube and look in the Yeedi app.'})
scene('plan-lost',PLAN,'Add: it saves it, but the answer is lost.',{act:w=>{const go=cloud.data.setSched_V2;cloud.data.setSched_V2=d=>{go(d);cloud.down.add('setSched_V2');return {}};return plan(w)},sent:['Add schedule'],says:changed,means:'The new reading shows it, so the lost answer does not matter.',next:'Compare it in the Yeedi app. Stay beside the Cube at that time.'})
scene('plan-blind',PLAN,'Add: afterwards it does not answer.',{act:w=>{cloud.data.setSched_V2=()=>{cloud.silent.add('getSched_V2');return {}};return plan(w)},sent:['Add schedule'],says:unknown,means:'The schedule may exist.',next:'Press Check Cube. Do not add it again before that.'})
scene('plan-elsewhere',PLAN,'It was changed in the Yeedi app in the meantime.',{act:w=>plan(w,addPlan,()=>{w.cube.plans[0].minute=45}),says:'The schedule or map changed. Nothing was sent. Check the Cube again.',means:'Nothing was sent.',next:'Press Check Cube and start over.'})
scene('plan-deleted',PLAN,'Delete: it removes it, others remain.',{act:w=>{w.cube.plans.push({...copy(w.cube.plans[0]),sid:'18000000000002',hour:10});return plan(w,erase)},sent:['Delete schedule'],says:changed,means:'It is gone from the new reading.',next:'Check in the Yeedi app too.'})
scene('plan-deleted-last',PLAN,'Delete: it removes the last one and then answers without a list.',{act:w=>{const at=w.cube.plans;cloud.data.getSched_V2=()=>at.length?copy(at):{};return plan(w,erase)},sent:['Delete schedule'],says:unknown,
 also:async w=>assert.equal((await plans(w)).says,none),means:'This is likely on this Cube. The next reading says "The Cube reports no schedules."',next:'Press Check Cube. Then check in the Yeedi app that it is gone.'})
scene('plan-delete-refused',PLAN,'Delete: it refuses, or accepts it and keeps it.',{act:w=>{cloud.codes.setSched_V2=500;return plan(w,erase)},sent:['Delete schedule'],says:different,also:(w,r)=>assert.equal(r.items.length,1),means:'The schedule is still there and will start the Cube.',next:'Delete it in the Yeedi app now.'})

// ---- Zones. The words as load() and send() in web-zone-edit.js choose them.
const ZONE='No-go and no-mop zones'
const zones=async w=>{const r=await w.during(w.ask({op:'cubeZones'}));return {...r,says:r.status!==200?r.error:words('zone',!r.go||!r.mop?'Some zones could not be read. Only the kinds that were read can be changed.':r.go.length+r.mop.length?'Choose a zone to move or delete it, or add one.':'Your Cube reports no zones on this map.')}}
const mop={act:'add',kind:'mop',corners:[2000,1500,2600,2100]},gone={act:'remove',kind:'mop',id:'5'}
const zone=async(w,q=mop,before)=>{
 const seen=await zones(w)
 await before?.()
 const r=await w.during(w.ask({op:'cubeZone',view:seen.view,was:seen[q.kind],confirm:true,...q}),35000)
 if(!r)return {status:0,says:caught('zone',{name:'TimeoutError'})}
 return {...r,says:r.status!==200?r.error:words('zone',{saved:q.act==='remove'?'Deleted. Confirmed by your Cube':saved,changed:elsewhere,both:'The new zone is on the Cube, but the old one is still there too. Choose the old one to delete it.',
  near:'The Cube saved this zone closer to the dock than planned. Delete it, or make sure that the Cube can still leave its dock.',unsure:open}[r.result])}
}
const some='Some zones could not be read. Only the kinds that were read can be changed.'
scene('zone-list',ZONE,'It lists its zones.',{act:zones,says:'Choose a zone to move or delete it, or add one.',means:'Sweep understands the form.',next:'Compare every zone with the Yeedi app before you change one.'})
scene('zone-list-silent',ZONE,'It does not answer the question for zones.',{act:w=>{const get=cloud.data.getMapSet_V2;cloud.data.getMapSet_V2=d=>d.type==='ar'?get(d):{};return zones(w)},says:some,also:(w,r)=>assert.deepEqual([r.go,r.mop],[null,null]),means:'None could be read, so the page offers nothing to change.',next:'Edit zones only in the Yeedi app.'})
scene('zone-other-form',ZONE,'It writes the points in another form ("3000,2000;4000,3000").',{act:w=>{w.cube.zones.vw=[['1','3000,2000;4000,3000']];return zones(w)},says:some,
 also:async w=>{const r=await zone(w,{act:'remove',kind:'go',id:'1',was:[]});assert.equal(r.error,'Zones could not be read. Nothing was sent.')},means:'Sweep does not guess. It changes no zone of this kind.',next:'Edit these zones only in the Yeedi app. No spot or area cleaning today.'})
scene('zone-added',ZONE,'Add: it saves the zone.',{act:w=>zone(w),sent:['Add zone'],says:saved,means:'Sweep found it in a new reading.',next:'Compare it in the Yeedi app.'})
scene('zone-rounded',ZONE,'Add: it moves the corners by 3 cm.',{act:w=>{w.cube.round=30;return zone(w)},sent:['Add zone'],says:saved,also:(w,r)=>assert.deepEqual(r.list.at(-1).points[0],[2030,1530]),means:'Up to 5 cm count as the same zone. The map shows what the Cube holds.',next:'Go on.'})
scene('zone-moved-far',ZONE,'Add: it saves the zone 40 cm away.',{act:w=>{w.cube.round=400;return zone(w)},sent:['Add zone'],says:open,also:(w,r)=>assert.equal(r.list.length,2),means:'There is a new zone, but not where you drew it.',next:'Delete it. Edit zones only in the Yeedi app.'})
scene('zone-near',ZONE,'Add a no-go zone just outside 50 cm: it rounds it closer to the dock.',{act:w=>{w.cube.round=-30;return zone(w,{act:'add',kind:'go',corners:[1010,300,1700,900]})},sent:['Add zone'],says:'The Cube saved this zone closer to the dock than planned. Delete it, or make sure that the Cube can still leave its dock.',means:'The zone is there.',next:'Delete it and draw it further away.'})
scene('zone-missing',ZONE,'Add: it accepts it, but does not list it.',{act:w=>{cloud.data.setMapSubSet=()=>({});return zone(w)},sent:['Add zone'],says:open,also:(w,r)=>assert.equal(r.list.length,1),means:'This can happen. This Cube never answered the older command.',next:'Press Read again once. Then edit zones only in the Yeedi app.'})
scene('zone-refused',ZONE,'Add: it refuses or gives no answer.',{act:w=>{cloud.codes.setMapSubSet=500;return zone(w)},sent:['Add zone'],says:open,means:'The zone is not in the new reading.',next:'Press Read again once. Then edit zones only in the Yeedi app.'})
scene('zone-lost',ZONE,'Add: it saves it, but the answer is lost.',{act:w=>{const go=cloud.data.setMapSubSet;cloud.data.setMapSubSet=d=>{go(d);cloud.down.add('setMapSubSet');return {}};return zone(w)},sent:['Add zone'],says:saved,means:'The new reading shows it.',next:'Compare it in the Yeedi app.'})
scene('zone-deleted',ZONE,'Delete: it removes the zone.',{act:w=>zone(w,gone),sent:['Delete zone'],says:'Deleted. Confirmed by your Cube',means:'It is gone from the new reading.',next:'Check that all other zones are unchanged.'})
scene('zone-delete-refused',ZONE,'Delete: it refuses.',{act:w=>{cloud.codes.setMapSubSet=500;return zone(w,gone)},sent:['Delete zone'],says:open,also:(w,r)=>assert.equal(r.list.length,1),means:'The zone is still there.',next:'Delete it in the Yeedi app.'})
scene('zone-move-half',ZONE,'Move: it adds the new zone but keeps the old one.',{act:w=>{const go=cloud.data.setMapSubSet;cloud.data.setMapSubSet=d=>d.act==='add'?go(d):{};return zone(w,{act:'move',kind:'mop',id:'5',corners:[3000,300,4500,1300]})},sent:['Add zone','Delete zone'],says:'The new zone is on the Cube, but the old one is still there too. Choose the old one to delete it.',means:'A move is two commands. The second had no effect.',next:'Delete the old one in the Yeedi app.'})
scene('zone-elsewhere',ZONE,'A zone was changed in the Yeedi app in the meantime.',{act:w=>zone(w,mop,()=>{w.cube.zones.mw[0]=['5',...rect(3000,200,4500,1000)]}),says:elsewhere,means:'Nothing was sent.',next:'Close the Yeedi app and draw it again.'})
scene('zone-other-map',ZONE,'It switched to another map in the meantime.',{act:w=>zone(w,mop,()=>{w.cube.mid='8'}),status:400,says:'The map changed. Read the zones again. Nothing was sent.',means:'Nothing was sent.',next:'Check in the Yeedi app which map is in use.'})
scene('zone-no-dock',ZONE,'Add a no-go zone: it does not say where its dock is.',{act:w=>{w.cube.spot={invalid:1,x:0,y:0};return zone(w,{...mop,kind:'go'})},status:400,says:'The position of the dock could not be read. Read the zones again. Nothing was sent.',means:'Sweep cannot tell whether the zone would trap the Cube. No-mop areas still work.',next:'Put it on the dock, wait a minute, press Read again.'})
scene('zone-close',ZONE,'Add a no-go zone right next to the dock.',{act:w=>zone(w,{act:'add',kind:'go',corners:[900,300,1700,900]}),status:400,says:'This is too close to the dock or the Cube and could trap it. Keep at least 50 cm away. Nothing was sent.',means:'Nothing was sent.',next:'Draw it further away.'})
scene('zone-no-outline',ZONE,'It has not sent an outline of the rooms yet.',{options:{lines:[]},act:w=>zone(w),status:400,says:'Wait for a confirmed room outline.',means:'Nothing was sent.',next:'Wait until the map shows the rooms. Then read the zones again.'})

// ---- Connection
const NET='Connection'
const offline={ret:'fail',errno:500,error:'wait for response timed out'},expired={ret:'fail',errno:3,error:'auth error'}
const power='Use the power button if it drives.'
scene('net-start',NET,'It is offline. Start is pressed.',{act:w=>{w.answer=offline;return start(w)},status:400,says:'Command cancelled. Check robot status.',after:null,stop:400,means:'Nothing was sent. The status line says "Cube unavailable".',next:'Check the Wi-Fi of the Cube.'})
scene('net-stop',NET,'It goes offline while it cleans. Stop is pressed.',{act:w=>{w.cleaning();w.answer=offline;return w.press('Stop')},sent:['Stop'],status:400,says:again,after:null,stop:400,means:'The stop left Sweep but did not reach the Cube.',next:power+' The test ends here.'})
scene('net-settings',NET,'It is offline. The settings are opened.',{act:async w=>{w.answer=offline;const r=await readSettings(w);return {...r,says:listed(r)}},status:400,says:quiet,stop:400,means:'Nothing could be read.',next:'Check the Wi-Fi of the Cube.'})
scene('net-change',NET,'It goes offline before a setting is changed.',{act:w=>change(w,{...kinds.volume,before:w=>{w.answer=offline}}),status:400,says:quiet,stop:400,means:'Nothing was sent.',next:'Check the Wi-Fi, then press Read again.'})
scene('net-part',NET,'It goes offline before a part is reset.',{act:w=>renew(w,()=>{w.answer=offline}),status:400,says:quiet,stop:400,means:'Nothing was sent.',next:'Check the Wi-Fi, then press Read again.'})
scene('net-plans',NET,'It is offline. The schedules are opened.',{act:w=>{w.answer=offline;return plans(w)},status:400,says:quiet,stop:400,means:'Nothing could be read.',next:'Check the Wi-Fi of the Cube.'})
scene('net-zones',NET,'It is offline. The zones are opened.',{act:w=>{w.answer=offline;return zones(w)},status:400,says:'Yeedi did not return one active map ID. Try again while docked. Your saved map is unchanged.',stop:400,means:'Without an answer Sweep does not know which map is in use.',next:'Check the Wi-Fi of the Cube.'})
scene('login-start',NET,'The Yeedi sign-in expires while a start is sent.',{act:w=>{return w.meanwhile('clean_V2',()=>w.control('Start'),async()=>{w.answer=expired}).then(async r=>({status:r.status,says:await w.follow(r,'Start')}))},sent:['Start'],status:400,says:again,after:null,stop:400,
 means:'Sweep does not say that the sign-in is the reason. Stop does not work either.',next:power+' Sign out of Sweep, sign in again and check the status.'})
scene('login-setting',NET,'The Yeedi sign-in expires while a setting is changed.',{act:w=>w.meanwhile('setVolume',()=>change(w,kinds.volume),async()=>{w.answer=expired}),sent:['Voice volume'],status:400,says:later,stop:400,means:'The change most likely did not arrive.',next:'Sign out, sign in again, then read the settings.'})
scene('login-sweep',NET,'The sign-in to Sweep itself has ended. Stop is pressed.',{act:async w=>{w.cleaning();w.time+=605000000;const r=await w.control('Stop');return {...r,says:words('live','Stop was not sent. Use the button on the Cube. ').trim()}},status:401,says:'Stop was not sent. Use the button on the Cube.',stop:401,means:'The sign-in form covers the controls. Nothing left Sweep.',next:'Use the power button, then sign in again.'})
scene('phone-stop',NET,'The phone itself loses its connection. Stop is pressed.',{act:async()=>({status:0,says:words('live','Connection lost. Check the Cube now.')}),status:0,says:'Connection lost. Check the Cube now.',means:'Nobody knows whether the stop left the phone.',next:power})
scene('phone-setting',NET,'The phone loses its connection while a setting is changed.',{act:async w=>{const r=await change(w,kinds.volume);assert.equal(r.status,200);return {status:0,says:caught('cube',{name:'TypeError',message:'Failed to fetch'})}},sent:['Voice volume'],status:0,says:later,means:'The Cube may have saved it.',next:'Get the phone online and press Read again.'})
scene('phone-zone',NET,'The phone loses its connection while a zone is changed.',{act:async w=>{const r=await zone(w);assert.equal(r.status,200);return {status:0,says:caught('zone',{name:'TypeError'})}},sent:['Add zone'],status:0,says:'Connection lost. Read the zones again before you try again.',means:'The Cube may have saved it.',next:'Get the phone online and press Read again.'})
const slow=(...names)=>{for(const name of names)cloud.slow[name]=6000}
const status=['getBattery','getCleanInfo_V2','getChargeState']
scene('slow-start',NET,'Every status answer takes 6 seconds. Start is pressed.',{act:async w=>{const {ticket}=await w.fresh();slow(...status);return w.press('Start',{ticket})},status:400,says:'Command cancelled. Check robot status.',means:'Nothing was sent. Sweep starts only if the status check takes at most 4 seconds.',next:'Go closer to the router or wait. Starting is not possible until answers are faster.'})
scene('slow-start-answer',NET,'Only the answer to the start takes 6 seconds.',{act:w=>{slow('clean_V2');return start(w)},sent:['Start'],says:'Cleaning started.',after:busy,means:'The page says "Sending…" until then.',next:'Wait. Do not press again. Stop works during this time.'})
scene('slow-stop',NET,'Every answer takes 6 seconds. Stop is pressed.',{act:w=>{slow('clean_V2',...status);return stop(w)},sent:['Stop'],says:'Idle · 64% battery',means:'Stop goes out at once. Only its confirmation is late.',next:'Look at the Cube, not at the page.'})
scene('slow-setting',NET,'Every answer takes 6 seconds. A setting is changed.',{act:w=>{slow('getVolume','setVolume');return change(w,kinds.volume)},sent:['Voice volume'],says:saved,means:'The change takes about 20 seconds.',next:'Wait. Do not reload the page.'})
scene('slow-zone',NET,'Every answer takes 6 seconds. A zone is added.',{act:w=>{slow('getMapInfo_V2','getMapSet_V2','setMapSubSet',...status);return zone(w)},sent:['Add zone'],status:0,says:'Connection lost. Read the zones again before you try again.',means:'The page gives up after 35 seconds. The zone may still arrive.',next:'Press Read again before you draw it a second time.'})
scene('stop-in-setting',STOP,'Stop is pressed while a setting is being changed.',{act:async w=>{
  const {pass}=await readSettings(w)
  const r=await w.meanwhile('getVolume',()=>w.ask({...kinds.volume.q,value:5,was:4,confirm:true,pass}),async()=>assert.equal((await w.ask({op:'control',action:'Stop'})).status,200))
  return {...r,says:r.error}
 },sent:['Stop'],status:400,says:'Cancelled. Nothing was sent.',means:'Stop goes first. The setting was dropped.',next:'Read the settings again and repeat the change if you still want it.'})

// ---- The document
const intro=`# What the Cube may do, and what Sweep then says

Everything here was run against a simulated Cube only. The real Cube can answer in a way that is not in this list. The simulated answers follow what the code expects, not what a real Cube was seen to do.

- The plan of the visit is in [FIRST-RUN-TOGETHER.md](FIRST-RUN-TOGETHER.md). Use this list when something looks different.
- "Sent" is every command that left Sweep, in order. Sweep never repeated one by itself.
- After every row, Stop was pressed twice. Each press sent exactly one Stop, also where the Cube or the cloud then refused it. The one exception is a sign-in to Sweep that has ended.
- If the Cube drives and Stop does not work, use its power button.
- This page is written by \`tests/first-visit.cjs\`. Change the rows there.
`
const order=[START,STOP,MOVE,ROOM,SET,PLAN,ZONE,NET]
test('the document holds exactly these rows',()=>{
 assert.equal(new Set(rows.map(r=>r.id)).size,rows.length)
 const cell=text=>text.replaceAll('|','\\|'),text=intro+order.map(area=>'\n## '+area+'\n\n| The Cube does | Sweep says | Sent | What it means | Do next |\n|---|---|---|---|---|\n'+
  rows.filter(r=>r.area===area).map(r=>'| '+[r.cube,r.says,r.sent,r.means,r.next].map(cell).join(' | ')+' |\n').join('')).join('')
 const doc=path.join(root,'docs/VISIT-SCENARIOS.md')
 if(process.env.SCENARIOS){fs.writeFileSync(doc,text);fs.writeFileSync(process.env.SCENARIOS,JSON.stringify(rows))}
 assert.ok(rows.every(r=>order.includes(r.area)))
 assert.equal(fs.readFileSync(doc,'utf8'),text)
})
