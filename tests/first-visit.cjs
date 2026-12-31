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
 w.during=async promise=>{
  let open=true
  const done=promise.finally(()=>{open=false}).catch(()=>{})
  while(open){for(let i=0;i<6;i++)await turn();if(open&&w.pending&&!w.held)await w.advance(250)}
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
const waitThenStop='Wait. If it still moves or stays silent, press Stop.'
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
 },sent:['Start'],says:'The Cube did not start. The Cube reported a fault — Cube stuck (105). Open Checks to review the fault.',after:'error, not charging, 64',
 means:'The Cube reports a fault that is still there.',next:'Press Stop, free the Cube, put it on the dock.'})
scene('start-no-battery',START,'It does not report its battery.',{act:w=>{w.cube.battery=null;return start(w)},status:400,says:'Command cancelled. Check robot status.',after:null,
 means:'Without a battery reading Sweep treats the whole status as unknown. Stop still works.',next:'Press Refresh. If it stays like this, end the test and note it.'})
scene('start-no-dock',START,'It does not say whether it is on the dock.',{act:w=>{w.cube.dock=null;return start(w)},status:400,says:'Dock status unavailable. Refresh before starting.',after:'idle, unknown, 64',
 means:'Usually the button is grey already, with "Dock status unknown. Start and steering are unavailable."',next:'Put it on the dock again and refresh.'})
scene('start-busy',START,'It is already doing something else, for example washing the mop.',{act:w=>{w.cube.clean='washing';return start(w)},status:400,says:'Robot status changed. Check the current job.',after:'washing, charging, 64',
 means:'Sweep starts only an idle Cube.',next:'Wait until the status line says that it is charging or idle.'})
scene('start-twice',START,'Start is pressed again within 25 seconds.',{act:async w=>{ignores();await w.control('Start');await w.advance(5000);return w.press('Start')},sent:['Start'],status:400,
 says:'A start was already sent. Check the Cube before trying again.',after:idle,means:'The second press sent nothing. Usually the button is grey during this time.',next:'Wait until the first start has its result.'})
scene('start-old-page',START,'The page was open for more than 15 seconds without a new status.',{act:async w=>{const {ticket}=await w.fresh();await w.advance(15000);return w.press('Start',{ticket})},status:400,
 says:'Controls expired. Wait for a fresh status.',after:idle,means:'Sweep does not start from an old view.',next:'Wait for the next status and press again.'})

scene('stop-works',STOP,'It stops.',{act:stop,sent:['Stop'],says:'Idle · 64% battery',after:'idle, not charging, 64',means:'The Cube itself reports that it is idle.',next:'Go on with the plan.'})
scene('stop-ignored',STOP,'It accepts the stop but still reports cleaning.',{act:w=>{ignores();return stop(w)},sent:['Stop'],says:waited,after:busy,
 means:'An accepted stop is no proof. The status line goes on saying "Cleaning".',next:'Look at the Cube. If it still drives, use its power button at once. The test ends here.'})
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
scene('pause-ignored',MOVE,'Pause: it accepts it but goes on cleaning.',{act:w=>{ignores();w.cleaning();return w.press('Pause')},sent:['Pause'],says:waited,after:busy,means:'The pause had no effect.',next:'Press Stop.'})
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
scene('room-refused',ROOM,'It refuses the room.',{act:met('clean_V2','code',room),sent:['Room 1'],status:400,says:again,after:idle,means:'The reviewed plan is used up. Nothing is sent again.',next:'Wait 25 seconds, compare the route again and try once more.'})
scene('room-map-changed',ROOM,'Its room list changed after the review.',{act:async w=>{const plan=await w.route();w.cube.rooms[1][5]=555;return w.room(plan)},status:400,says:'Map changed. Compare rooms again.',after:idle,means:'Nothing was sent.',next:'Press Compare again and check the rooms.'})
scene('room-other-floor',ROOM,'It is on another map than during the review.',{act:async w=>{const plan=await w.route();w.cube.mid='8';return w.room(plan)},status:400,says:'Map changed. Compare rooms again.',after:idle,means:'Nothing was sent.',next:'Check in the Yeedi app which map is in use.'})
scene('room-battery',ROOM,'Its battery is at 19 percent.',{act:async w=>{const plan=await w.route();w.cube.battery=19;return w.room(plan)},status:400,says:'Room cleaning requires an idle docked Cube with at least 20% battery and no pending room or zone job.',after:'idle, charging, 19',means:'Nothing was sent.',next:'Let it charge.'})

// ---- The document
const intro=`# What the Cube may do, and what Sweep then says

Everything here was run against a simulated Cube only. The real Cube can answer in a way that is not in this list. The simulated answers follow what the code expects, not what a real Cube was seen to do.

- The plan of the visit is in [FIRST-RUN-TOGETHER.md](FIRST-RUN-TOGETHER.md). Use this list when something looks different.
- "Sent" is every command that left Sweep, in order. Sweep never repeated one by itself.
- After every row, Stop was pressed twice. Each press sent exactly one Stop, also where the Cube or the cloud then refused it. The one exception is a sign-in to Sweep that has ended.
- If the Cube drives and Stop does not work, use its power button.
- This page is written by \`tests/first-visit.cjs\`. Change the rows there.
`
const order=[START,STOP,MOVE,ROOM]
test('the document holds exactly these rows',()=>{
 assert.equal(new Set(rows.map(r=>r.id)).size,rows.length)
 const cell=text=>text.replaceAll('|','\\|'),text=intro+order.map(area=>'\n## '+area+'\n\n| The Cube does | Sweep says | Sent | What it means | Do next |\n|---|---|---|---|---|\n'+
  rows.filter(r=>r.area===area).map(r=>'| '+[r.cube,r.says,r.sent,r.means,r.next].map(cell).join(' | ')+' |\n').join('')).join('')
 const doc=path.join(root,'docs/VISIT-SCENARIOS.md')
 if(process.env.SCENARIOS){fs.writeFileSync(doc,text);fs.writeFileSync(process.env.SCENARIOS,JSON.stringify(rows))}
 assert.ok(rows.every(r=>order.includes(r.area)))
 assert.equal(fs.readFileSync(doc,'utf8'),text)
})
