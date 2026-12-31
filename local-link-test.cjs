'use strict'
// The same made-up Cube, once behind a mocked Yeedi cloud and once on Sweep's own local server.
// Every answer of the controller must be the same. Loopback only, nothing real is contacted.
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),{EventEmitter}=require('node:events')
const {EcovacsAPI}=require('ecovacs-deebot')
const {start,parts}=require('./local-server.cjs'),{brain,cube,ID}=require('./local-lab/cube.cjs')
const {controller,actions}=require('./server.cjs'),{create}=require('./hosted.cjs')
const wait=ms=>new Promise(done=>setTimeout(done,ms))
const until=async(check,ms=4000,every=10)=>{for(const end=Date.now()+ms;Date.now()<end;await wait(every))if(await check())return;assert.fail('waited too long')}
const free={mqtt:0,web:0,dns:0,time:0}
let robotInCloud=null,cloudFeeds=new Set()
EcovacsAPI.prototype.connect=async function(){this.uid='local';this.user_access_token='test'}
EcovacsAPI.prototype.devices=async()=>[{...ID,nick:'Simulated Cube'}]
const outside=async()=>{throw Error('no outside connection is allowed here')}
async function mockedCloud(url,o){
 const p=JSON.parse(o.body),body=robotInCloud.ask(p.cmdName,p.payload.body.data)
 if(p.cmdName==='getMapInfo_V2'&&p.payload.body.data?.mid)for(const f of cloudFeeds)f()
 return {ok:true,json:async()=>({ret:'ok',resp:body&&{header:{fwVer:'0.0.0'},body}})}
}
// Vendor broker stand-in for the map feed. It delivers the outline after a map question.
function cloudBroker(session){
 const c=Object.assign(new EventEmitter(),{options:{},subscribe(t,_,done){done(null,[{qos:0}])},end(){cloudFeeds.delete(tell)}})
 const {did,class:model,resource}=session.vacuum
 const tell=()=>setTimeout(()=>c.emit('message','iot/atr/onMapInfo_V2/'+did+'/'+model+'/'+resource+'/j',Buffer.from(JSON.stringify({header:{ts:Date.now()},body:{code:0,data:robotInCloud.outline()}})),{retain:false}),20)
 cloudFeeds.add(tell);setImmediate(()=>c.emit('connect'));return c
}
const plain={crypt:b=>b,read:()=>null,save(){},clear(){}}
const folder=t=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-link-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d}
async function local(t,{robot=brain(),options={},...rest}={}){
 const server=await start({address:'127.0.0.1',ports:free,wait:600,silent:400,...options})
 const line=parts(server.link,{vault:plain,storage:folder(t)})
 const c=cube({port:server.ports.web,ca:server.ca,robot,every:30,...rest})
 t.after(()=>{c.close();server.close()})
 await until(()=>server.link.robot())
 return {server,line,cube:c,robot}
}
test('a dropped link is an error at once, keeps nothing for later and never turns to the cloud',async t=>{
 let calls=0;global.fetch=async()=>{calls++;throw Error()}
 const l=await local(t),c=controller(l.line.vault,l.line.storage,false,l.line.listen,null,l.line.account),h=c.handle
 t.after(c.disconnect)
 await h({op:'restore'});await h({op:'select',index:0})
 l.cube.trouble.late.getBattery=400
 const open=assert.rejects(h({op:'read'}));await wait(20);l.cube.client.stream.destroy();await open
 await until(()=>!l.server.link.robot())
 const before=l.robot.sent.length
 for(const q of [{op:'read'},{op:'rooms'},{op:'position'},{op:'floor'},{op:'act',action:'Start'},{op:'act',action:'Stop'},{op:'act',action:'Pause'}])await assert.rejects(h(q),{userMessage:/not connected to this PC. Nothing was sent/},q.op)
 await assert.rejects(h({op:'act',action:'Stop'}),{userMessage:/not connected to this PC. Nothing was sent. Use the button/})
 const again=cube({port:l.server.ports.mqtt,ca:l.server.ca,robot:l.robot,every:1e6});t.after(()=>again.close())
 await until(()=>l.server.link.robot());await wait(200)
 assert.equal(l.robot.sent.length,before);assert.equal(calls,0)
 // The same page works again. The owner decides what to press.
 assert.ok((await h({op:'read'})).battery);assert.ok((await h({op:'act',action:'Stop'})).ack)
})
function clean(value,key){
 if(['at','start','end','updated','signature','last','since','first'].includes(key))return typeof value
 if(Array.isArray(value))return value.map(v=>clean(v))
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,clean(v,k)]))
 return value
}
// Every request that the desktop page can make, with both good and refused ones.
async function everything(h,robot,monitor){
 const log=[],ask=async(q,label=q.op)=>{
  const r=await h(q).catch(e=>({error:e.userMessage||'error'}))
  log.push([label,clean(r)]);return r
 }
 log.push(['select',clean(await h({op:'select',index:0}))])
 await ask({op:'read'});const map=await ask({op:'rooms'}),signature=JSON.stringify(map.rooms)
 for(const op of ['settings','position','job','firmware','mapProbe'])await ask({op})
 for(let batch=0;batch<12;batch++)await ask({op:'sensors',batch})
 const plan=await ask({op:'floor'})
 assert.equal(plan.model.rooms.filter(r=>r.quality==='measured').length,4)
 await ask({op:'savedFloor'});await ask({op:'study'})
 await ask({op:'favorite',signature:map.plan.signature,ids:['1','2'],base:'1'})
 await ask({op:'pins',mid:map.mid,signature:map.plan.signature,pins:{door:{id:'1',x:100,y:100}}})
 const room={mid:map.mid,signature}
 await ask({op:'audit',...room});await ask({op:'optimize',...room,ids:['4','2','3'],base:'1'})
 for(const profile of ['Thorough','Daily','Deep','Quiet','Mop'])await ask({op:'profile',profile})
 for(const action of Object.keys(actions)){
  await ask({op:'act',action},action)
  if(action==='Start'){robot.step();robot.step();await ask({op:'read'});await ask({op:'position'});await ask({op:'act',action:'Vacuum'},'setting while cleaning')}
  if(action==='Pause')await ask({op:'read'},'paused')
  if(action==='Dock'){for(let i=0;i<20;i++)robot.step();await ask({op:'read'},'docked')}
 }
 await ask({op:'roomStart',...room,ids:['3','1']});await ask({op:'read'},'rooms running');await ask({op:'position'});await ask({op:'act',action:'Stop'},'Stop')
 await ask({op:'zoneStart',...room,corners:[500,500,2000,2000]});await ask({op:'read'},'zone running');await ask({op:'act',action:'Stop'},'Stop')
 await ask({op:'roomStart',...room,ids:['9']},'unknown room');await ask({op:'roomStart',...room,mid:'7',ids:['1']},'other floor')
 robot.fault(102);await ask({op:'read'},'fault');await ask({op:'job'},'fault');await ask({op:'act',action:'Start'},'start with a fault');robot.fault()
 robot.floor('101');await ask({op:'roomStart',...room,ids:['1']},'floor changed');robot.floor('100')
 log.push(['monitor',clean(await monitor())])
 return log
}
test('every desktop feature gives the same result over the cloud and over the local link',async t=>{
 const real=process.env.SWEEP_MANAGED;process.env.SWEEP_MANAGED='test';t.after(()=>real===undefined?delete process.env.SWEEP_MANAGED:process.env.SWEEP_MANAGED=real)
 const {subscribe}=require('./map-feed.cjs')
 robotInCloud=brain();global.fetch=mockedCloud
 const a=controller(plain,folder(t),false,(s,f,o)=>subscribe(s,f,{...o,trust:()=>'made up',connect:()=>cloudBroker(s)}))
 await a.handle({op:'login',country:'ca',email:'a',password:'b'})
 const overCloud=await everything(a.handle,robotInCloud,a.monitor);a.disconnect()
 const l=await local(t,{every:1e6});global.fetch=outside
 const b=controller(l.line.vault,l.line.storage,false,l.line.listen,null,l.line.account)
 assert.equal((await b.handle({op:'restore'})).devices[0].allowed,true)
 const overLink=await everything(b.handle,l.robot,b.monitor);b.disconnect()
 assert.equal(overLink.length,overCloud.length)
 for(const [i,row] of overCloud.entries())assert.deepEqual(overLink[i],row,'step '+i+' '+row[0])
 // The robot itself saw the same commands in the same order. Reads may overlap.
 const commands=r=>r.sent.filter(([n])=>!n.startsWith('get')).map(([n,d])=>[n,{...d,...(d.id&&{id:/^\d{8}$/.test(d.id)})}])
 assert.deepEqual(commands(l.robot),commands(robotInCloud));assert.ok(commands(l.robot).length>25)
 assert.deepEqual([...new Set(l.robot.sent.map(([n])=>n))].sort(),[...new Set(robotInCloud.sent.map(([n])=>n))].sort())
 // Refused and unknown requests were part of the comparison.
 assert.ok(overLink.some(([k,v])=>k==='floor changed'&&v.error)&&overLink.some(([k,v])=>k==='rooms running'&&v.jobIds?.join()==='3,1'))
})
// The browser of the hosted page, without a browser.
function page(port,origin){
 let cookie='',binding
 return q=>new Promise((ok,no)=>{
  const r=http.request({host:'127.0.0.1',port,path:'/floor',method:'POST',agent:false,headers:{host:'test.example',origin,cookie,'x-forwarded-proto':'https','content-type':'application/json'}},res=>{
   let text='';res.on('data',d=>text+=d);res.on('end',()=>{const c=res.headers['set-cookie']?.[0];if(c)cookie=c.split(';')[0];const b=JSON.parse(text);if(b.binding)binding=b.binding;ok({status:res.statusCode,...b})})
  });r.on('error',no);r.end(JSON.stringify({binding,...q}))
 })
}
async function drivePage(t,robot,{listen,line,password}){
 const origin='https://test.example'
 const server=create({origin,dir:folder(t),key:Buffer.alloc(32,8),testEmail:'owner@example.invalid',roomRuns:true,enableRemote:true,...(listen&&{listen}),...(line&&{local:line})})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>server.close())
 const ask=page(server.address().port,origin),sign=password=>ask({op:'login',country:'ca',email:'owner@example.invalid',password})
 if(line)assert.notEqual((await sign('wrong')).status,200)
 assert.equal((await sign(password)).status,200)
 assert.equal((await ask({op:'select',index:0})).selected,true)
 const log=[],from=()=>robot.sent.filter(([n])=>!n.startsWith('get')).map(([n,d])=>n+' '+(d.act||'')+(d.content?.value?' '+d.content.value:''))
 let seen=from().length
 async function control(action,extra={}){
  let r
  // The controller refuses a second command for a moment, as it should.
  await until(async()=>{const {ticket}=await ask({op:'read'});r=await ask({op:'control',action,ticket,...extra});return !/last command|expired|already sent/.test(r.error||'')},30000,250)
  const now=from();log.push([action,r.ack||r.error,now.slice(seen)]);seen=now.length
 }
 await until(async()=>{const r=await ask({op:'read'});return r.floor?.rooms.length===4&&r.coverage?.rooms.length===4&&r.ticket})
 await control('Forward',{nearby:true,allowLateBrake:true}) // refused on the dock
 robot.place(1000,1000)
 for(const move of ['Forward','Back','Left','Right'])await control(move,{nearby:true,allowLateBrake:true})
 await control('Brake');await control('StopAll');await control('Max');await control('Twice')
 await control('Start');await control('Pause');await control('Stop');await control('Dock')
 for(let i=0;i<20;i++)robot.step()
 // A route is good for one try, so let the pause after the last command pass first.
 await wait(900)
 const shown=await ask({op:'read'})
 const route=await ask({op:'route',ids:['2','3'],base:'1',graph:shown.coverage.graph,floorRevision:shown.floor.revision})
await control('RoomRun',{plan:route.plan,confirm:true});await control('Stop')
 log.push(['settings',await ask({op:'settings'})],['firmware',await ask({op:'firmware'})])
 for(const batch of [0,5,11])log.push(['diagnostics',await ask({op:'diagnostics',batch})])
 return log
}
test('the hosted page: Drive with its automatic brake, Stop, rooms and settings are the same over the local link',{timeout:90000},async t=>{
 const {subscribe}=require('./map-feed.cjs')
 robotInCloud=brain();global.fetch=mockedCloud
 const overCloud=await drivePage(t,robotInCloud,{password:'x',listen:(s,f,o)=>subscribe(s,f,{...o,trust:()=>'made up',connect:()=>cloudBroker(s)})})
 const l=await local(t,{every:1e6});global.fetch=outside
 const overLink=await drivePage(t,l.robot,{line:l.line,password:l.line.code})
 assert.deepEqual(overLink,overCloud)
 const sent=Object.fromEntries(overLink.map(r=>[r[0],r[2]]))
 assert.deepEqual(sent.Back,['move backward','move stop']);assert.deepEqual(sent.Brake,['move stop']);assert.deepEqual(sent.StopAll,['move stop','clean_V2 stop'])
 assert.deepEqual(sent.RoomRun,['clean_V2 start 2,3'])
 assert.deepEqual(overLink[0].slice(1),['Place the idle Cube on a clear floor off the dock.',[]])
})
test('late, lost and repeated answers: an error, never a second command',async t=>{
 global.fetch=outside
 // Allow scheduling headroom above the deliberately delayed 140 ms position read.
 // Keep the independent 100 ms Stop deadline below.
 const l=await local(t,{options:{silent:5000,wait:450}}),c=controller(l.line.vault,l.line.storage,false,l.line.listen,null,l.line.account),h=c.handle
 t.after(c.disconnect)
 await h({op:'restore'});await h({op:'select',index:0})
 const count=()=>l.robot.sent.filter(([n])=>n==='clean_V2').length
 l.cube.trouble.late.clean_V2=650
 await assert.rejects(h({op:'act',action:'Start'}),{userMessage:/No answer/})
 await until(()=>l.server.link.status().late>=1);assert.equal(count(),1);assert.equal(l.server.link.status().late,1)
 delete l.cube.trouble.late.clean_V2;l.cube.trouble.lost.clean_V2=1
 await assert.rejects(h({op:'act',action:'Stop'}),{userMessage:/No answer/});assert.equal(count(),2)
 assert.ok((await h({op:'act',action:'Stop'})).ack);assert.equal(count(),3)
 l.cube.trouble.twice.add('getBattery');assert.ok((await h({op:'read'})).battery);await wait(30)
 assert.ok(l.server.link.status().late>=2)
 // Stop does not wait for a slow read.
 l.cube.trouble.late.getPos_V2=140
 const slow=h({op:'position'}),began=Date.now();assert.ok((await h({op:'act',action:'Stop'})).ack);assert.ok(Date.now()-began<100);await slow
 // A battery that does not answer cannot hold back Stop.
 l.cube.trouble.lost.getBattery=9;await assert.rejects(h({op:'read'}));assert.ok((await h({op:'act',action:'Pause'})).ack)
})
test('a cleaning followed live: positions, learned floor, a fault and the end on the dock',async t=>{
 const real=process.env.SWEEP_MANAGED;process.env.SWEEP_MANAGED='test';t.after(()=>real===undefined?delete process.env.SWEEP_MANAGED:process.env.SWEEP_MANAGED=real)
 global.fetch=outside
 const l=await local(t,{every:1e6}),c=controller(l.line.vault,l.line.storage,false,l.line.listen,null,l.line.account),h=c.handle
 t.after(c.disconnect)
 await h({op:'restore'});await h({op:'select',index:0});const map=await h({op:'rooms'});await h({op:'floor'})
 await h({op:'roomStart',ids:['1','2'],mid:map.mid,signature:JSON.stringify(map.rooms)})
 const seen=[]
 while(l.robot.motion==='working'){await h({op:'read'});seen.push((await h({op:'position'})).trace?.run.points.length);l.robot.step()}
 assert.ok(seen.at(-1)>=10)
 l.robot.fault(5);assert.deepEqual((await h({op:'job'})).faults,[5]);assert.equal((await h({op:'read'})).clean,'error');l.robot.fault()
 while(l.robot.motion==='goCharging')l.robot.step()
 const end=await h({op:'read'});assert.deepEqual([end.clean,end.dock],['idle','charging'])
 assert.ok((await h({op:'position'})).trace.run.end)
})
test('a robot clock that is hours off changes nothing except the note about it',async t=>{
 global.fetch=outside
 for(const offset of [-3*3600000,90*60000,-Date.now()+3600000]){
  const l=await local(t,{offset}),c=controller(l.line.vault,l.line.storage,false,l.line.listen,null,l.line.account)
  await c.handle({op:'restore'});await c.handle({op:'select',index:0});await c.handle({op:'rooms'})
  assert.equal((await c.handle({op:'floor'})).model.rooms.filter(r=>r.quality==='measured').length,4)
  assert.ok(Math.abs(l.server.link.status().clock+offset)<1000)
  c.disconnect();l.cube.close();l.server.close()
 }
})
