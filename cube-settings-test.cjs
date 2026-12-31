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
  let cookie='',binding
  const ask=async(q,expected=200)=>{
   const r=await call('POST','/floor',JSON.stringify({binding,...q}),{origin,'content-type':'application/json',cookie})
   assert.equal(r.status,expected,r.text)
   if(r.set)cookie=r.set.split(';')[0]
   const data=JSON.parse(r.text)
   if(data.binding)binding=data.binding
   return data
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
 for(const [key,value] of [['volume',11],['volume','5'],['volume',2.5],['childLock',1],['washEvery',12],['dryFor',60],['updates','on'],['constructor',true],['__proto__',true],['quiet',{on:true,from:'9:00',to:'08:00'}],['quiet',{on:true,from:'08:00',to:'08:00'}],['quiet',{on:true,from:'08:00',to:'09:00',url:'x'}],['quiet',null]])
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

test('a refused value is reported as it is on the Cube',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();stores()
 cloud.data.setWashInterval={}
 assert.deepEqual(await ask({op:'cubeSet',key:'washEvery',value:25,was:15,confirm:true}),{value:15,sent:true})
})

test('the owner resets one part once',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();const {writes}=stores()
 assert.deepEqual(await ask({op:'cubeRenew',part:'brush',was:5,confirm:true}),{part:{type:'brush',name:'Main brush',left:100},sent:true})
 assert.deepEqual(writes,[['resetLifeSpan',{type:'brush'}]])
})

for(const [name,q] of [['setting',{op:'cubeSet',key:'childLock',value:true,was:false,confirm:true}],['part',{op:'cubeRenew',part:'heap',was:56,confirm:true}]])
test('Stop overtakes a '+name+' that is still being checked, and the change is dropped',async t=>{
 const {person}=await home(t),ask=await person('one@example.com');rests();stores()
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
