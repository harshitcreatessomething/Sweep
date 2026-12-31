'use strict'
// Updates of Sweep itself, and the settings that live on the Cube.
// Synthetic Cube only. No write format here has been tried on a real one.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const http=require('node:http')
const {cloud}=require('./map-mock.cjs')
require('ecovacs-deebot').EcovacsAPI.prototype.connect=async function(email){this.uid=email;this.user_access_token='test'}
const {create}=require('./hosted.cjs')

async function home(t,options={}){
 cloud.reset();t.after(()=>cloud.reset())
 const origin='https://test.example',dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-test-'))
 const server=create({origin,dir,key:Buffer.alloc(32,8),now:()=>100000,enableRemote:true,cubeSettings:true,testEmail:'one@example.com',controllers:['two@example.com'],
  listen:()=>({snapshot:()=>({status:'mock'}),close(){}}),...options})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true})})
 const headers={'x-forwarded-proto':'https',host:'test.example'}
 const call=(method,url,body,extra)=>new Promise((resolve,reject)=>{
  const req=http.request({port:server.address().port,host:'127.0.0.1',method,path:url,headers:{...headers,...extra}},r=>{
   let text='';r.setEncoding('utf8');r.on('data',b=>text+=b);r.on('end',()=>resolve({status:r.statusCode,text,set:r.headers['set-cookie']?.[0]}))
  })
  req.on('error',reject);req.end(body)
 })
 async function person(email){
  let cookie='',binding,held
  const ask=async(q,expected=200,manual=false)=>{
   if(!manual&&![403,409].includes(expected)&&['cubeSet','cubeDo','cubeRenew'].includes(q.op)){
    if(!held){const sent=cloud.sent.length;await ask({op:'cube'});cloud.sent.length=sent}
    q={...q,pass:held};held=null
   }
   const r=await call('POST','/floor',JSON.stringify({binding,...q}),{origin,'content-type':'application/json',cookie})
   assert.equal(r.status,expected,r.text)
   if(r.set)cookie=r.set.split(';')[0]
   const data=JSON.parse(r.text)
   if(data.binding)binding=data.binding
   if(manual)return data
   // Most tests are about one change. They get their pass like the page does.
   const {pass,...rest}=data
   if('pass' in data)held=pass
   return rest
  }
  await ask({op:'login',country:'ca',email,password:'fake'});await ask({op:'select',index:0})
  return ask
 }
 return {person,page:async()=>(await call('GET','/')).text}
}
const rests=()=>{cloud.data.getChargeState={isCharging:1}}
// A fake Cube that keeps what it is told, like a real setting.
function stores(){
 const kept={Block:{enable:0,start:'22:0',end:'8:00'},ChildLock:{on:0},Volume:{volume:4,total:10},BreakPoint:{enable:1},CarpertPressure:{enable:1},AutoEmpty:{enable:1,status:0},
  WashInterval:{interval:15},DryingDuration:{duration:180},Ota:{ver:'6.3.0',supportAuto:1,autoSwitch:0}},writes=[]
 for(const key of Object.keys(kept)){
  cloud.data['get'+key]=()=>({...kept[key]})
  cloud.data['set'+key]=({id,...d})=>{writes.push(['set'+key,d]);if(d.act!=='start')Object.assign(kept[key],d);return {}}
 }
 const parts=[{type:'brush',left:900,total:18000},{type:'heap',left:5000,total:9000},{type:'secret-serial',left:1,total:2}]
 cloud.data.getLifeSpan=()=>parts.map(p=>({...p}))
 cloud.data.resetLifeSpan=({id,...d})=>{writes.push(['resetLifeSpan',d]);const p=parts.find(p=>p.type===d.type);p.left=p.total;return {}}
 for(const name of ['playSound','setWashMop','setAirDring'])cloud.data[name]=({id,...d})=>{writes.push([name,d]);return {}}
 return {kept,writes}
}
const start={quiet:{on:false,from:'22:00',to:'08:00'},childLock:false,volume:4,resume:true,carpetBoost:true,autoEmpty:true,washEvery:15,dryFor:180,updates:false}

// Schedules, through the real server. The fake Cube keeps the rows it is given.
function keepsSchedules(rows=[]){
 const writes=[]
 cloud.data.getMapInfo_V2={mid:'1',using:1}
 cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:[['0','Den',0,'1',0,0,0],['1','Hall',0,'0',0,300,0]]}
 cloud.data.getSched_V2=d=>{assert.equal(d.type,1);return rows.length?structuredClone(rows):{}}
 cloud.data.setSched_V2=({id,...d})=>{
  writes.push(structuredClone(d))
  const {act,...row}=d,at=rows.findIndex(x=>x.sid===row.sid)
  if(act==='add')rows.push({...row,index:rows.length,mapNickName:'Sample'});else if(act==='mod')rows[at]=row;else rows.splice(at,1)
  return {}
 }
 return {rows,writes}
}
const plan={do:'add',time:'09:30',days:[1,3,5],rooms:['1'],confirm:true}

test('a schedule is added, changed, switched off and deleted on the Cube itself',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();const {rows,writes}=keepsSchedules()
 let view=await ask({op:'cubeSchedule',do:'list'})
 assert.deepEqual([view.items,view.canAdd,view.rooms],[[],true,[{id:'0',name:'Den'},{id:'1',name:'Hall'}]])
 view=await ask({op:'cubeSchedule',...plan,version:view.version})
 assert.equal(view.outcome,'confirmed')
 const [{sid}]=view.items
 assert.match(sid,/^\d{14}$/)
 assert.deepEqual(writes.splice(0),[{act:'add',sid,mid:'1',enable:1,state:0,trigger:'app',hour:9,minute:30,repeat:'0101010',content:{name:'clean',jsonStr:JSON.stringify({router:'plan',content:{type:'spotArea',value:'1',subtype:'0',areaName:''}})}}])
 view=await ask({op:'cubeSchedule',do:'toggle',sid,enabled:false,confirm:true,version:view.version})
 assert.deepEqual([view.outcome,view.items[0].enabled,rows[0].enable],['confirmed',false,0])
 view=await ask({op:'cubeSchedule',do:'edit',sid,time:'18:00',days:[0],rooms:null,confirm:true,version:view.version})
 assert.deepEqual([view.outcome,view.items[0].time,view.items[0].rooms,rows[0].mapNickName],['confirmed','18:00',null,'Sample'])
 view=await ask({op:'cubeSchedule',do:'delete',sid,confirm:true,version:view.version})
 // Without a list in the answer, nobody can say that the last one is gone. Reading again can.
 assert.deepEqual([view,rows],[{outcome:'unknown'},[]])
 assert.deepEqual((await ask({op:'cubeSchedule',do:'list'})).items,[])
 assert.deepEqual(cloud.writes(),['setSched_V2','setSched_V2','setSched_V2','setSched_V2'])
})

test('a schedule list is used once, and a list that changed on the Cube is shown again',async t=>{
 const {person}=await home(t),ask=await person('one@example.com'),again=await person('one@example.com');rests();const {rows,writes}=keepsSchedules()
 await ask({op:'cubeSchedule',...plan},400)
 const first=await ask({op:'cubeSchedule',do:'list'})
 await again({op:'cubeSchedule',...plan,version:first.version},400)
 const saved=await ask({op:'cubeSchedule',...plan,version:first.version}),other=await again({op:'cubeSchedule',do:'list'})
 await ask({op:'cubeSchedule',...plan,version:first.version},400)
 writes.length=0;rows[0].minute=45
 const stale=await again({op:'cubeSchedule',do:'delete',sid:saved.items[0].sid,confirm:true,version:other.version})
 assert.deepEqual([stale.outcome,stale.items[0].time,writes],['stale','09:45',[]])
 for(const bad of [{time:'24:00'},{days:[]},{days:[7]},{rooms:['9']},{confirm:false},{extra:1},{do:'start'}]){
  const {version}=await ask({op:'cubeSchedule',do:'list'})
  await ask({op:'cubeSchedule',...plan,...bad,version},400)
 }
 assert.deepEqual(writes,[])
})

test('a silent Cube, a lost answer and a refusal are told apart and never repeated',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();const {rows,writes}=keepsSchedules()
 cloud.silent.add('getSched_V2')
 await ask({op:'cubeSchedule',do:'list'},400)
 cloud.silent.clear();cloud.data.getSched_V2={error:'private'}
 assert.match((await ask({op:'cubeSchedule',do:'list'},400)).error,/can’t read the schedules/)
 const kept=keepsSchedules(rows)
 let {version}=await ask({op:'cubeSchedule',do:'list'})
 cloud.data.setSched_V2=()=>({})
 let view=await ask({op:'cubeSchedule',...plan,version})
 assert.deepEqual(view,{outcome:'unknown'})
 cloud.data.getSched_V2=[]
 view=await ask({op:'cubeSchedule',...plan,version:(await ask({op:'cubeSchedule',do:'list'})).version})
 assert.deepEqual([view.outcome,view.items],['different',[]])
 cloud.sent.length=0
 cloud.data.setSched_V2=()=>{cloud.silent.add('getSched_V2');return {}}
 view=await ask({op:'cubeSchedule',...plan,version:view.version})
 assert.deepEqual(view,{outcome:'unknown'})
 assert.deepEqual(cloud.writes(),['setSched_V2'])
 assert.deepEqual([writes,kept.writes],[[],[]])
})

test('Stop cancels a schedule change that was not sent yet, and only the owner has schedules',async t=>{
 const {person}=await home(t),ask=await person('one@example.com'),member=await person('two@example.com');rests();const {writes}=keepsSchedules()
 await member({op:'cubeSchedule',do:'list'},403)
 const {version}=await ask({op:'cubeSchedule',do:'list'})
 const mockFetch=global.fetch,entered=Promise.withResolvers(),release=Promise.withResolvers()
 t.after(()=>{release.resolve();global.fetch=mockFetch})
 global.fetch=async(url,o)=>{
  if(JSON.parse(o.body).cmdName==='getSched_V2'){global.fetch=mockFetch;entered.resolve();await release.promise}
  return mockFetch(url,o)
 }
 const pending=ask({op:'cubeSchedule',...plan,version},400)
 await entered.promise
 assert.equal((await ask({op:'control',action:'Stop'})).ack,true)
 release.resolve()
 assert.match((await pending).error,/Cancelled/)
 assert.deepEqual(writes,[])
 const closed=await home(t,{cubeSettings:false}),off=await closed.person('one@example.com')
 await off({op:'cubeSchedule',do:'list'},403)
})

test('a log that arrives after the session has ended is not shown',async t=>{
 let time=100000
 const {person}=await home(t,{now:()=>time}),ask=await person('one@example.com')
 cloud.data.GetCleanLogs=()=>{time+=400*86400000;return {ret:'ok',logs:[{ts:1700000000,last:60,area:2,type:'auto',stopReason:1}]}}
 await ask({op:'cubeLog'},401)
})

test('the cleaning log is read only, bounded and free of addresses and IDs',async t=>{
 const {person}=await home(t,{cubeSettings:false,enableRemote:false}),ask=await person('one@example.com'),member=await person('two@example.com')
 const day=1700000000
 cloud.data.GetCleanLogs={ret:'ok',logs:[
  {ts:day,last:2345,area:35,id:'secret@1',imageUrl:'https://private.invalid/a',type:'auto',stopReason:1},
  {ts:day+9000,last:'605',area:'12',id:'secret@2',imageUrl:'https://private.invalid/b',type:'spotArea',stopReason:2},
  {ts:day+18000,last:-4,area:'x',type:'constructor',stopReason:'toString'},{ts:'soon'},null,{ts:day,last:2345,area:35,type:'auto',stopReason:1},{ts:9999999999}]}
 // The test clock stands in 1970, so the log is parsed against the real one.
 const {rows}=await ask({op:'cubeLog'})
 assert.deepEqual(rows,[{at:(day+18000)*1000,seconds:null,area:null,kind:null,end:null},{at:(day+9000)*1000,seconds:605,area:12,kind:'rooms',end:'stopped'},{at:day*1000,seconds:2345,area:35,kind:'home',end:'finished'}])
 await member({op:'cubeLog'},403)
 for(const bad of [{ret:'fail'},{ret:'ok'},{ret:'ok',logs:{}}]){cloud.data.GetCleanLogs=bad;await ask({op:'cubeLog'},503)}
 cloud.data.GetCleanLogs={ret:'ok',logs:[]};assert.deepEqual(await ask({op:'cubeLog'}),{rows:[]})
 cloud.down.add('GetCleanLogs');await ask({op:'cubeLog'},503)
 assert.deepEqual(cloud.writes(),[])
})

test('the page and every reading carry the same label, which changes only with the page',async t=>{
 const {person,page}=await home(t),label=/const pageBuild='([0-9a-f]{12})'/
 const [,mine]=label.exec(await page())
 assert.equal((await (await person('one@example.com'))({op:'read'})).build,mine)
 const again=await home(t),other=await home(t,{notices:true})
 assert.equal(label.exec(await again.page())[1],mine)
 assert.notEqual(label.exec(await other.page())[1],mine)
})

test('versions compare as numbers and never guess',async t=>{
 const {person}=await home(t),ask=await person('one@example.com')
 for(const [installed,ver,newer] of [['6.2.7','6.3.0',true],['6.2.10','6.2.9',false],['6.2.7','6.2.7',false],['v6.2','6.2.0',false],['6.2.7','https://private.invalid',null],[undefined,'6.3.0',null]]){
  cloud.data.getOta={ver};cloud.headers.getOta={fwVer:installed}
  assert.equal((await ask({op:'firmware'})).newer,newer,installed+' '+ver)
 }
})

test('the owner reads every setting, and only known parts leave the server',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();stores()
 assert.equal((await ask({op:'read'})).cubeEnabled,true)
 assert.deepEqual(await ask({op:'cube'}),{values:start,parts:[{type:'brush',name:'Main brush',left:5},{type:'heap',name:'Filter',left:56}]})
 cloud.silent.add('getVolume');cloud.data.getBlock={enable:1,start:'<b>',end:'25:00'};cloud.data.getOta={ver:'6.3.0'}
 const {values}=await ask({op:'cube'})
 assert.deepEqual([values.volume,values.quiet,values.updates,values.childLock],[null,{on:true,from:null,to:null},null,false])
 assert.deepEqual(cloud.writes(),[])
})

test('each setting sends one exact write and reports what the Cube then says',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();const {writes}=stores()
 for(const [key,value,sent] of [
  ['quiet',{on:true,from:'21:30',to:'07:05'},['setBlock',{enable:1,start:'21:30',end:'07:05'}]],
  ['childLock',true,['setChildLock',{on:1}]],['volume',0,['setVolume',{volume:0}]],['resume',false,['setBreakPoint',{enable:0}]],
  ['carpetBoost',false,['setCarpertPressure',{enable:0}]],['autoEmpty',false,['setAutoEmpty',{enable:0}]],
  ['washEvery',25,['setWashInterval',{interval:25}]],['dryFor',240,['setDryingDuration',{duration:240}]],['updates',true,['setOta',{autoSwitch:1}]]]){
  assert.deepEqual(await ask({op:'cubeSet',key,value,was:start[key],confirm:true}),{value,sent:true},key)
  assert.deepEqual(writes.splice(0),[sent])
  assert.deepEqual(await ask({op:'cubeSet',key,value,was:value,confirm:true}),{value,sent:false},key)
  assert.deepEqual(writes,[])
 }
})

test('unknown keys, values and unconfirmed requests send nothing',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();const {writes}=stores()
 for(const [key,value] of [['volume',11],['volume','5'],['volume',2.5],['childLock',1],['washEvery',12],['dryFor',60],['updates','on'],['volume',null],['volume',undefined],['quiet',{on:true,from:null,to:'08:00'}],['quiet',{on:true,from:null,to:null}],['constructor',true],['__proto__',true],['quiet',{on:true,from:'9:00',to:'08:00'}],['quiet',{on:true,from:'08:00',to:'08:00'}],['quiet',{on:true,from:'08:00',to:'09:00',url:'x'}],['quiet',null]])
  assert.match((await ask({op:'cubeSet',key,value,was:start[key],confirm:true},400)).error,/Unknown setting/,key)
 await ask({op:'cubeSet',key:'childLock',value:true,was:false},400)
 await ask({op:'cubeSet',key:'childLock',value:true,was:false,confirm:true,cmd:'move'},400)
 for(const action of ['Forward','Start','toString',null])await ask({op:'cubeDo',action,confirm:true},400)
 await ask({op:'cubeRenew',part:'secret-serial',was:50,confirm:true},400)
 assert.deepEqual(writes,[]);assert.deepEqual(cloud.writes(),[])
})

test('a setting that changed elsewhere is shown and never overwritten',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();const {kept,writes}=stores()
 kept.Volume.volume=9
 assert.deepEqual(await ask({op:'cubeSet',key:'volume',value:5,was:4,confirm:true}),{value:9,sent:false,changed:true})
 assert.deepEqual(await ask({op:'cubeRenew',part:'brush',was:80,confirm:true}),{part:{type:'brush',name:'Main brush',left:5},sent:false,changed:true})
 assert.deepEqual(writes,[])
})

test('it stays off by default and closed to everyone else in the household',async t=>{
 const every=[{op:'cube'},{op:'cubeSet',key:'childLock',value:true,was:false,confirm:true},{op:'cubeDo',action:'Find',confirm:true},{op:'cubeRenew',part:'brush',was:5,confirm:true}]
 for(const [options,email] of [[{cubeSettings:false},'one@example.com'],[{},'two@example.com'],[{enableRemote:false},'one@example.com']]){
  const {person}=await home(t,options),ask=await person(email);rests();stores()
  assert.equal('cubeEnabled' in await ask({op:'read'}),false)
  for(const q of every)await ask(q,403)
  assert.deepEqual(cloud.writes(),[])
 }
})

test('station jobs and automatic updates need an idle Cube on its dock, sounds do not',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');const {writes}=stores()
 cloud.data.getChargeState={isCharging:0}
 for(const action of ['Empty','Wash','Dry'])assert.match((await ask({op:'cubeDo',action,confirm:true},400)).error,/idle on its dock/)
 assert.match((await ask({op:'cubeSet',key:'updates',value:true,was:false,confirm:true},400)).error,/idle on its dock/)
 rests();cloud.data.getCleanInfo_V2={state:'clean',cleanState:{motionState:'working'}}
 assert.match((await ask({op:'cubeDo',action:'Wash',confirm:true},400)).error,/idle on its dock/)
 assert.deepEqual(writes,[])
 for(const action of ['Find','StopDrying'])await ask({op:'cubeDo',action,confirm:true})
 cloud.data.getCleanInfo_V2={state:'idle'}
 for(const action of ['Empty','Wash','Dry'])await ask({op:'cubeDo',action,confirm:true})
 assert.deepEqual(writes,[['playSound',{sid:30}],['setAirDring',{act:'stop'}],['setAutoEmpty',{act:'start'}],['setWashMop',{act:'start'}],['setAirDring',{act:'start'}]])
})

test('a lost answer is reported and never sent again',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();stores()
 cloud.silent.add('setChildLock');cloud.down.add('playSound');cloud.silent.add('resetLifeSpan')
 assert.match((await ask({op:'cubeSet',key:'childLock',value:true,was:false,confirm:true},400)).error,/No confirmation/)
 assert.match((await ask({op:'cubeDo',action:'Find',confirm:true},400)).error,/No confirmation/)
 assert.match((await ask({op:'cubeRenew',part:'heap',was:56,confirm:true},400)).error,/No confirmation/)
 assert.deepEqual(cloud.writes(),['setChildLock','playSound','resetLifeSpan'])
})

test('one pass allows one change, so a request that arrives twice does nothing the second time',async t=>{
 const {person}=await home(t),ask=await person('one@example.com'),again=await person('one@example.com');rests();const {writes}=stores()
 const wash=pass=>({op:'cubeDo',action:'Wash',confirm:true,pass})
 await ask(wash(undefined),400,true);await ask(wash('x'),400,true)
 const {pass}=await ask({op:'cube'},200,true)
 await again(wash(pass),400,true)
 const {pass:second}=await ask(wash(pass),200,true)
 for(const old of [pass,undefined])assert.match((await ask(wash(old),400,true)).error,/Read the settings again/)
 assert.deepEqual(writes,[['setWashMop',{act:'start'}]])
 // A wrong pass used up the right one too. The owner reads again and decides again.
 await ask(wash(second),400,true)
 // Refused before anything went out: the next press may follow at once.
 let next=(await ask({op:'cube'},200,true)).pass
 cloud.data.getChargeState={isCharging:0}
 next=(await ask(wash(next),400,true)).pass
 rests();next=(await ask(wash(next),200,true)).pass
 // No answer from the Cube: nobody knows, so there is no pass.
 cloud.silent.add('setWashMop')
 assert.equal('pass' in await ask(wash(next),400,true),false)
 assert.equal(cloud.writes().length,3)
})

test('a part counter counts as reset only when the number on the Cube went up',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();stores()
 const part={type:'brush',left:990,total:1000};cloud.data.getLifeSpan=()=>[{...part}]
 cloud.data.resetLifeSpan={}
 assert.equal((await ask({op:'cubeRenew',part:'brush',was:99,confirm:true})).done,false)
 cloud.data.resetLifeSpan=()=>{part.left=1000;return {}}
 assert.deepEqual(await ask({op:'cubeRenew',part:'brush',was:99,confirm:true}),{part:{type:'brush',name:'Main brush',left:100},sent:true,done:true})
})

test('a refused value is reported as it is on the Cube',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();stores()
 cloud.data.setWashInterval={}
 assert.deepEqual(await ask({op:'cubeSet',key:'washEvery',value:25,was:15,confirm:true}),{value:15,sent:true})
})

test('the owner resets one part once',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();const {writes}=stores()
 assert.deepEqual(await ask({op:'cubeRenew',part:'brush',was:5,confirm:true}),{part:{type:'brush',name:'Main brush',left:100},sent:true,done:true})
 assert.deepEqual(writes,[['resetLifeSpan',{type:'brush'}]])
})

for(const [name,q] of [['setting',{op:'cubeSet',key:'childLock',value:true,was:false,confirm:true}],['part',{op:'cubeRenew',part:'heap',was:56,confirm:true}]])
test('Stop overtakes a '+name+' that is still being checked, and the change is dropped',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();stores()
 await ask({op:'cube'})
 cloud.sent.length=0
 const mockFetch=global.fetch,entered=Promise.withResolvers(),release=Promise.withResolvers(),waits=q.key?'getChildLock':'getLifeSpan'
 t.after(()=>{release.resolve();global.fetch=mockFetch})
 global.fetch=async(url,o)=>{
  if(JSON.parse(o.body).cmdName===waits){global.fetch=mockFetch;entered.resolve();await release.promise}
  return mockFetch(url,o)
 }
 const pending=ask(q,400)
 await entered.promise
 await ask({op:'cubeDo',action:'Find',confirm:true},409)
 assert.equal((await ask({op:'control',action:'Stop'})).ack,true)
 release.resolve()
 assert.match((await pending).error,/Cancelled. Nothing was sent/)
 assert.deepEqual(cloud.writes(),['clean_V2'])
})

test('an owner can add a weekly clean alongside a read-only one-time Yeedi job',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests()
 const one={sid:'18111111111112',hour:7,minute:15,mid:'1',enable:1,repeat:'0000000',state:0,trigger:'app',
  content:{name:'clean',jsonStr:JSON.stringify({router:'plan',content:{type:'auto'}})}}
 const {rows,writes}=keepsSchedules([structuredClone(one)])
 const read=()=>ask({op:'cubeSchedule',do:'list'})
 let view=await read()
 assert.equal(view.canAdd,true);assert.equal(view.items[0].once,true);assert.equal(view.items[0].editable,false)
 for(const change of [{do:'toggle',enabled:false},{do:'delete'},{...plan,do:'edit'}]){
  view=await ask({op:'cubeSchedule',...change,sid:one.sid,confirm:true,version:view.version})
  assert.equal(view.outcome,'stale')
 }
 assert.deepEqual(writes,[])
 view=await ask({op:'cubeSchedule',...plan,version:view.version})
 assert.equal(view.outcome,'confirmed');assert.equal(view.items.length,2)
 assert.deepEqual(writes.map(x=>x.act),['add']);assert.deepEqual(rows[0],one)
})

test('an empty log is filled from the second one, whose address stays on the server',async t=>{
 const {person}=await home(t,{cubeSettings:false,enableRemote:false}),ask=await person('one@example.com')
 const day=1700000000,row={ts:day,last:600,area:12,type:'auto',stopReason:1,id:'secret@1',imageUrl:'https://private.invalid/a'}
 const seen={at:day*1000,seconds:600,area:12,kind:'home',end:'finished'}
 cloud.data.GetCleanLogs={ret:'ok',logs:[]}
 cloud.data.GetCleanResults={code:0,data:[row,{...row,ts:(day+9000)*1000}]}
 assert.deepEqual((await ask({op:'cubeLog'})).rows,[{...seen,at:(day+9000)*1000},seen])
 const {url,options}=cloud.asked
 assert.match(url,/^https:\/\/portal-[a-z]+\.ecouser\.net\/app\/dln\/api\/log\/clean_result\/list\?/)
 assert.equal(options.redirect,'error');assert.ok(!options.method&&options.signal)
 // Anything unusable leaves the first answer as it was, and says nothing about the address.
 for(const bad of [{code:500,data:[row]},{code:0},{code:0,data:{}},null]){cloud.data.GetCleanResults=bad;assert.deepEqual(await ask({op:'cubeLog'}),{rows:[]})}
 cloud.down.add('GetCleanResults');assert.deepEqual(await ask({op:'cubeLog'}),{rows:[]})
 // A first list with runs is enough.
 cloud.sent.length=0;cloud.data.GetCleanLogs={ret:'ok',logs:[row]}
 assert.deepEqual((await ask({op:'cubeLog'})).rows,[seen]);assert.ok(!cloud.sent.includes('GetCleanResults'))
 assert.deepEqual(cloud.writes(),[])
})

test('the second log keeps the sign-in out of its errors and the test record',async()=>{
 const {results}=require('./cube-log.cjs'),{shape}=require('./visit.cjs'),before=global.fetch,notes=[]
 const bot={continent:'na',country:'CA',uid:'user-1',user_access_token:'token-1',did:'device-1',res:'r',resource:'r',
  sweepNote:(name,data)=>{notes.push(name+shape(data));return (msg,e)=>notes.push(shape(msg)+JSON.stringify(e??null)+(e?.stack??''))}}
 try{
  for(const answer of [()=>{throw Object.assign(Error('failed for https://x/?token-1'),{cause:'token-1'})},()=>({ok:false,status:403}),()=>({ok:true,json:async()=>({code:0,data:[{id:'device-1',ts:5}]})})]){
   global.fetch=async url=>answer(url)
   await results(bot).catch(e=>notes.push(String(e.stack)+JSON.stringify(e)))
  }
  assert.ok(notes.length>=7);assert.doesNotMatch(notes.join(),/token-1|device-1|user-1/)
  await assert.rejects(results({...bot,continent:'x.example.com/'}))
 }finally{global.fetch=before}
})
