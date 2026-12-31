const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')

const {cloud}=require('./map-mock.cjs')
require('ecovacs-deebot').EcovacsAPI.prototype.connect=async function(email){this.uid=email;this.user_access_token='test'}
const {create}=require('./hosted.cjs')
test('HTTPS proxy, verified accounts, cross-device edits, isolation and expiry',async t=>{
 const origin='https://test.example',dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-test-'))
 let time=100000
 const server=create({origin,dir,key:Buffer.alloc(32,8),now:()=>time,listen(session,active,options){
  options.onDrawing({mid:'1',at:100,lines:[{room:'1',closed:true,points:[[0,0],[2000,0],[2000,2000],[0,2000],[0,0]]}]})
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
 const A=browser(),B=browser(),C=browser(),read={op:'read'}
 await A(read,401);await A(read,403,{origin:'https://other.example'});await A(read,403,{'x-forwarded-proto':'http'})
 async function login(client,email){
  const result=await client({op:'login',country:'ca',email,password:'fake'})
  assert.equal(result.devices.length,1)
  await client({op:'select',index:0})
 }
 cloud.data.getMapInfo_V2={mid:'1',using:1}
 cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:[['0','Den',0,'1',0,0,0],['1','Hall',0,'0',0,300,0]]}
 await A({op:'firmware'},401)
 cloud.headers.getBattery={fwVer:'3.1.4',serial:'private'}
 await login(A,'one@example.com')
 assert.equal((await A(read)).state.installed,'3.1.4')
 cloud.data.getOta={ver:'4.5.6',supportAuto:1,autoSwitch:0,url:'https://private.invalid'}
 cloud.headers.getOta={fwVer:'3.1.4',serial:'private'}
 const beforeFirmware=cloud.sent.length
 assert.deepEqual(await A({op:'firmware',action:'Start',name:'setOta'}),{installed:"3.1.4",reported:"4.5.6",newer:true,automatic:false})
 assert.deepEqual(cloud.sent.slice(beforeFirmware).filter(n=>/ota/i.test(n)),['getOta'])
 cloud.data.getOta={ver:'https://private.invalid',autoSwitch:1}
 cloud.headers.getOta={fwVer:'<script>'}
 assert.deepEqual(await A({op:'firmware'}),{installed:null,reported:null,newer:null,automatic:null})
 cloud.silent.add('getOta')
 await A({op:'firmware'},503)
 cloud.silent.delete('getOta')
 cloud.headers={}
 const current=(await A(read)).coverage
 assert.equal(current.rooms.length,2)
 assert.equal((await A({op:'route',ids:['1'],base:'0',revision:current.revision})).after,2)
 const priority=await A({op:'route',ids:['1','0'],base:'0',graph:current.graph,focus:['0']})
 assert.deepEqual(priority.ids,['0','1'])
 await A({op:'route',ids:['1'],base:'0',graph:current.graph,avoid:['0']},400)
 await A({op:'route',ids:['1'],base:'0',graph:current.graph+1,focus:['1']},400)
 await A({op:'route',ids:['1'],base:'0',graph:current.graph,focus:['0']},400)
 await A({op:'route',ids:['99'],base:'0',revision:current.revision},400)
 await A({op:'diagnostics',batch:99},400)
 const reports=[]
 for(let batch=0;batch<12;batch++){
  const result=await A({op:'diagnostics',batch})
  assert.equal(result.total,23)
  reports.push(...result.rows)
 }
 assert.equal(new Set(reports.map(row=>row.key)).size,23)
 await login(B,'two@example.com');await login(C,'one@example.com')
 const edit={op:'edit',room:'1',revision:(await A(read)).floor.revision,names:['Dining']}
 await A({...edit,binding:'stale'},401);await A(edit);await C(edit,409)
 assert.equal((await C(read)).floor.edits['1'].names[0],'Dining')
 assert.deepEqual((await B(read)).floor.edits,{})
 await A({op:'act',action:'Start'},400)
 await A({op:'control',action:'Stop'},403)
 await A({op:'logout'});await A(read,401);await C(read)
 time+=76000;assert.equal((await C(read)).statusAgeMs,76000)
 time+=604801000;await C(read,401)
 await login(A,'one@example.com')
 assert.equal((await A(read)).floor.edits['1'].names[0],'Dining')
 assert.deepEqual(cloud.writes(),[])
})
test('a Windows checkout with CRLF line endings builds the same page',()=>{
 const {page}=require('./web-page.cjs'),expected=page(),read=fs.readFileSync
 fs.readFileSync=(...args)=>{const v=read(...args);return typeof v==='string'?v.replace(/\r?\n/g,'\r\n'):v}
 try{assert.equal(page(),expected)}finally{fs.readFileSync=read}
})
test('hosted UI includes sign-in and editor without desktop pairing',()=>{
 const html=require('./web-page.cjs').page()
 assert.match(html,/Sign in to Yeedi/)
 assert.doesNotMatch(html,/Pairing code|sessionStorage|X-Sweep-Map|localhost|127\.0\.0\.1/)
 assert.match(html,/onpointermove/)
 assert.doesNotThrow(()=>new Function(html.split('<script>')[1].split('</script>')[0]))
 const describe=new Function('return '+html.slice(html.indexOf('function describe(row)'),html.indexOf('function reportSection')))()
 const report=(key,values)=>describe({key,values,status:'reported'})
 assert.equal(report('Battery',{value:84,isLow:'0'}),'84%')
 assert.equal(report('Charging',{reading:'charging'}),'charging')
 assert.equal(report('Consumables',{Filter:5}),'Filter 5% left · Check soon')
 assert.equal(report('Faults',{code:[]}),'None reported')
 assert.equal(describe({status:'unavailable'}),'No reply')
 assert.equal(report('Carpet',{enable:0}),'Off')
 assert.equal(report('Water',{amount:1,enable:1}),'Mid · On')
 assert.equal(report('Suction',{speed:1000}),'Quiet')
 assert.equal(report('Lifetime',{time:190000,count:61}),'53 hours · 61 runs')
 assert.match(html,/paint\(\);view\(activeView\)/)
 const demo=require('./studio.cjs').page(true)
 assert.doesNotMatch(demo,/fetch\(|password|Sign in to Yeedi/)
})

test('map taps plan routes only on Route and disarm Drive before editing',()=>{
 const html=require('./web-page.cjs').page()
 const source=html.slice(html.indexOf('pickRoom=function(room)'),html.indexOf('new MutationObserver(highlightRoute)'))
 const events=[],result={},avoided=new Set()
 const $=id=>id==='avoidList'?{querySelectorAll:()=>[{value:'0',focus:()=>events.push('avoid')}]}:id==='targets'?{children:[{click:()=>events.push('pick')}]}:result
 const pick=(activeView,previous=false)=>new Function('avoided','activeView','floor','cover','$','edit','disarm',
  'let pickRoom;'+source+';return pickRoom')(avoided,activeView,{previous},{rooms:[{id:'0'}]},$,()=>events.push('edit'),()=>events.push('disarm'))
 pick(1)({room:'0'})
 pick(1,true)({room:'0'})
 pick(1)({room:'99'})
 assert.deepEqual(events,['pick'])
 assert.match(result.textContent,/no confirmed connection/)
 pick(4)({room:'0'})
 pick(0)({room:'0'})
 assert.deepEqual(events,['pick','disarm','edit','edit'])
 avoided.add('0')
 pick(1)({room:'0'})
 assert.equal(result.open,true)
 assert.deepEqual(events,['pick','disarm','edit','edit','avoid'])
})

test('position is scoped to the selected floor and does not require a changed map revision',async t=>{
 const origin='https://test.example',dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-track-'))
 const server=create({origin,dir,key:Buffer.alloc(32,2),listen(session,active,options){
  options.onDrawing({mid:'7',at:500,lines:[{room:null,closed:false,points:[[10,20],[10,90]]}]})
  return {snapshot:()=>({status:'mock'}),close(){}}
 }})
 await new Promise(done=>server.listen(0,'127.0.0.1',done))
 t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true})})
 cloud.reset()
 cloud.data.getMapInfo_V2={mid:'7',using:1}
 cloud.data.getPos_V2={mid:'7',deebotPos:[{x:12,y:30,invalid:0,serial:'removed'}]}
 let cookie='',binding
 const post=q=>new Promise((resolve,reject)=>{
  const req=require('http').request({hostname:'127.0.0.1',port:server.address().port,path:'/floor',method:'POST',
   headers:{'x-forwarded-proto':'https',origin,cookie,host:'test.example','content-type':'application/json'}},r=>{
   cookie=r.headers['set-cookie']?.[0].split(';')[0]||cookie
   let data='';r.on('data',b=>data+=b);r.on('end',()=>resolve(JSON.parse(data)))
  })
  req.on('error',reject);req.end(JSON.stringify({...q,binding}))
 })
 binding=(await post({op:'login',country:'ca',email:'scope@example.com',password:'fake'})).binding
 await post({op:'select',index:0})
 const first=await post({op:'read'})
 assert.deepEqual(first.floor.walls[0].points,[[10,20],[10,90]])
 const next=await post({op:'read',revision:first.floor.revision,since:first.coverage.revision})
 assert.equal(next.same,true)
 assert.deepEqual(next.location,{x:12,y:30,age:next.location.age})
 assert.ok(next.location.age>=0)
 assert.deepEqual(cloud.writes(),[])
})

test('start checks distinguish missing evidence, contradictory charging and active faults',()=>{
 const start=new Function(require('node:fs').readFileSync('start-result.js','utf8')+';return startResult')()
 assert.match(start({},null,true).text,/unconfirmed/)
 const watch={}
 assert.equal(start(watch,{clean:'clean',dock:'charging'}).done,false)
 assert.match(start(watch,null,true).text,/unconfirmed.*dock/)
 const fault=start({},{clean:'error',faults:[101]},true)
 assert.match(fault.text,/did not start.*low battery.*charge/)
 assert.doesNotMatch(start({},{clean:'idle',faults:[0,100]},true).text,/fault/)
 const rooms={roomIds:['1']}
 assert.equal(start(rooms,{clean:'cleaning'}).done,false)
 assert.match(start(rooms,null,true).text,/Cleaning started.*not confirmed the rooms/)
})

test('late room IDs cannot override charging or hide an interrupted run',()=>{
 const start=new Function(require('node:fs').readFileSync('start-result.js','utf8')+';return startResult')()
 const watch={roomIds:['1']}
 const other=start(watch,{clean:'clean',dock:'charging',jobIds:['2']})
 assert.equal(other.done,false)
 assert.match(other.text,/dock.*Different room order/)
 assert.doesNotMatch(start(watch,null,true).text,/Cleaning started/)
 const running={roomIds:['1']}
 assert.equal(start(running,{clean:'working',dock:'not charging'}).done,false)
 const paused=start(running,{clean:'paused',dock:'charging',jobIds:['1']})
 assert.equal(paused.alert,true)
 assert.match(paused.text,/Cleaning started.*paused.*dock/)
 assert.equal(paused.done,true)
})
