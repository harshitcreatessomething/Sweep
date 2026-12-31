'use strict'
// Changing the zones that live on the Cube. Synthetic Cube only: the write has never been
// tried on a real one. Loading map-mock.cjs blocks all real accounts and robots.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {cloud}=require('./map-mock.cjs')
require('ecovacs-deebot').EcovacsAPI.prototype.connect=async function(email){this.uid=email;this.user_access_token='test'}
const {create}=require('./hosted.cjs'),{reach}=require('./zone-edit.cjs')

const rect=(a,b,c,d)=>[a,b,a,d,c,d,c,b],pairs=flat=>flat.flatMap((v,i)=>i%2?[]:[[v,flat[i+1]]])
const zone=(id,flat,edit=true)=>({id,points:pairs(flat),edit})
// A fake Cube with one floor that keeps the zones it is told.
function robot(){
 const kept={vw:[['1',...rect(3000,2000,4000,3000)],['2',200,3500,1800,3500]],mw:[['5',...rect(3000,200,4500,1200)],['6',500,2000,1500,2500,500,3000]]}
 const state={kept,writes:[],mid:'7',next:10,ignore:null,round:0,dock:{x:500,y:500,invalid:0}}
 cloud.data.getMapInfo_V2=()=>({mid:state.mid,using:1})
 cloud.data.getPos_V2=()=>({mid:state.mid,chargePos:[state.dock],deebotPos:state.dock})
 cloud.data.getMapSet_V2=({type})=>({mid:state.mid,type,subsets:type==='ar'?[['1','Den',0,'',0,0,0]]:kept[type].map(row=>[...row])})
 cloud.data.setMapSubSet=({id,...d})=>{
  state.writes.push(d)
  if(state.ignore===d.act)return {}
  if(d.act==='add')kept[d.type].push([String(state.next++),...JSON.parse(d.value).map(v=>v+state.round)])
  else kept[d.type]=kept[d.type].filter(row=>row[0]!==d.mssid)
  return {}
 }
 return state
}
async function home(t,options={},email='one@example.com'){
 cloud.reset();t.after(()=>cloud.reset())
 const state=robot(),origin='https://test.example',dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-zone-edit-'))
 const lines=[{room:'1',closed:true,points:[[0,0],[5000,0],[5000,4000],[0,4000],[0,0]]}]
 const server=create({origin,dir,key:Buffer.alloc(32,8),now:()=>100000,enableRemote:true,cubeSettings:true,testEmail:'one@example.com',controllers:['two@example.com'],guests:['three@example.com'],
  listen(session,active,feed){feed.onDrawing({mid:'7',at:100,lines});return {snapshot:()=>({status:'mock'}),close(){}}},...options})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true})})
 let cookie='',binding
 const ask=(q,expected=200)=>new Promise((resolve,reject)=>{
  const req=http.request({port:server.address().port,host:'127.0.0.1',method:'POST',path:'/floor',headers:{'x-forwarded-proto':'https',host:'test.example',origin,cookie,'content-type':'application/json'}},r=>{
   cookie=r.headers['set-cookie']?.[0].split(';')[0]||cookie
   let text='';r.setEncoding('utf8');r.on('data',b=>text+=b);r.on('end',()=>{try{assert.equal(r.statusCode,expected,text);const data=JSON.parse(text||'{}');binding=data.binding||binding;resolve(data)}catch(e){reject(e)}})
  })
  req.on('error',reject);req.end(JSON.stringify({binding,...q}))
 })
 await ask({op:'login',country:'ca',email,password:'fake'});await ask({op:'select',index:0})
 // One change, as the page asks for it after reading the zones.
 async function change(q,expected,seen){
  const {view,go,mop}=seen||await ask({op:'cubeZones'})
  return ask({op:'cubeZone',view,was:q.kind==='mop'?mop:go,confirm:true,...q},expected)
 }
 return {ask,change,state}
}
const first=[zone('1',rect(3000,2000,4000,3000)),zone('2',[200,3500,1800,3500])]

test('the owner reads the zones with the ID and whether Sweep can move them',async t=>{
 const {ask,state}=await home(t),{view,...found}=await ask({op:'cubeZones'})
 assert.deepEqual(found,{go:first,mop:[zone('5',rect(3000,200,4500,1200)),zone('6',[500,2000,1500,2500,500,3000],false)],dock:true})
 assert.match(view,/^[0-9a-f]{64}$/)
 state.kept.mw=[['5',1]];state.dock={invalid:1,x:0,y:0}
 const broken=await ask({op:'cubeZones'})
 assert.equal(broken.mop,null);assert.equal(broken.dock,false);assert.deepEqual(broken.go,first)
 assert.deepEqual(cloud.writes(),[])
})

test('each change sends exact payloads and shows what the Cube then reports',async t=>{
 const {ask,change,state}=await home(t)
 assert.deepEqual(await change({act:'add',kind:'go',corners:[2000,1000,2600,1700]}),{result:'saved',list:[...first,zone('10',rect(2000,1000,2600,1700))]})
 assert.deepEqual(state.writes.splice(0),[{act:'add',mid:'7',type:'vw',value:'[2000,1000,2000,1700,2600,1700,2600,1000]'}])
 assert.equal((await change({act:'add',kind:'go',line:[4500,3900,2500,3500]})).result,'saved')
 assert.deepEqual(state.writes.splice(0),[{act:'add',mid:'7',type:'vw',value:'[4500,3900,2500,3500]'}])
 assert.equal((await change({act:'add',kind:'mop',corners:[0,0,900,900]})).result,'saved','a no-mop area may cover the dock')
 assert.deepEqual(state.writes.splice(0),[{act:'add',mid:'7',type:'mw',value:'[0,0,0,900,900,900,900,0]'}])
 assert.equal((await change({act:'move',kind:'go',id:'1',corners:[3000,2100,4000,3100]})).result,'saved')
 assert.deepEqual(state.writes.splice(0),[{act:'add',mid:'7',type:'vw',value:'[3000,2100,3000,3100,4000,3100,4000,2100]'},{act:'del',mid:'7',mssid:'1',type:'vw'}])
 assert.deepEqual((await change({act:'remove',kind:'mop',id:'6'})).list.map(z=>z.id),['5','12'])
 assert.deepEqual(state.writes.splice(0),[{act:'del',mid:'7',mssid:'6',type:'mw'}])
 // The map, the routes and the plans use the new zones without a visit to Checks.
 for(let i=0;;i++){
  const {floor}=await ask({op:'read'})
  if(floor.zones?.go.list.length===4&&floor.zones.mop.list.length===2)break
  assert.ok(i<100,'the stored zones were not read again');await new Promise(ok=>setTimeout(ok,20))
 }
})

test('a list that is out of date, or another floor, sends nothing',async t=>{
 const {ask,change,state}=await home(t),{view}=await ask({op:'cubeZones'})
 state.kept.vw[0]=['1',...rect(3000,2000,4000,3100)]
 for(const q of [{act:'add',corners:[2000,1000,2600,1700]},{act:'move',id:'1',corners:[2000,1000,2600,1700]},{act:'remove',id:'1'}]){
  const answer=await ask({op:'cubeZone',kind:'go',view,was:first,confirm:true,...q})
  assert.equal(answer.result,'changed');assert.equal(answer.list[0].points[1][1],3100)
 }
 for(const was of [undefined,null,'x',[],[null]])assert.equal((await change({act:'remove',kind:'go',id:'1',was})).result,'changed')
 assert.match((await change({act:'remove',kind:'go',id:'1',view:'other'},400)).error,/map changed/)
 state.mid='8'
 assert.match((await ask({op:'cubeZone',act:'remove',kind:'go',id:'1',view,was:first,confirm:true},400)).error,/map changed/)
 assert.deepEqual(cloud.writes(),[])
})

test('a write without an answer counts only when the Cube then reports it, and is never repeated',async t=>{
 const {change,state}=await home(t),add={act:'add',kind:'go',corners:[2000,1000,2600,1700]}
 cloud.silent.add('setMapSubSet')
 assert.deepEqual(await change(add),{result:'unsure',list:first})
 assert.deepEqual(await change({act:'remove',kind:'go',id:'1'}),{result:'unsure',list:first})
 assert.deepEqual(cloud.writes(),['setMapSubSet','setMapSubSet'])
 // The other way round: the cloud reports an error, but the Cube has the zone.
 cloud.silent.clear();cloud.down.add('setMapSubSet');cloud.sent.length=0
 assert.equal((await change(add)).result,'saved')
 assert.deepEqual(cloud.writes(),['setMapSubSet'])
 // The read afterwards fails, so nobody knows.
 cloud.down.clear();const read=cloud.data.getMapSet_V2,write=cloud.data.setMapSubSet
 cloud.data.setMapSubSet=d=>{cloud.data.getMapSet_V2={};return write(d)}
 const lost=await change({act:'remove',kind:'go',id:'1'})
 assert.deepEqual(lost,{result:'unsure',list:null})
 cloud.data.getMapSet_V2=read
 assert.equal(state.writes.length,2)
})

test('a move deletes the old zone only after the new one is really there',async t=>{
 const {change,state}=await home(t),move={act:'move',kind:'go',id:'1',corners:[3000,2200,4000,3200]}
 state.ignore='add'
 assert.deepEqual(await change(move),{result:'unsure',list:first})
 assert.deepEqual(state.writes.splice(0).map(w=>w.act),['add'])
 state.ignore=null;state.round=400
 assert.equal((await change(move)).result,'unsure','a zone in another place is not the new one')
 assert.deepEqual(state.writes.splice(0).map(w=>w.act),['add'])
 state.round=20;state.ignore='del'
 const both=await change(move)
 assert.equal(both.result,'both');assert.ok(both.list.some(z=>z.id==='1'))
 assert.deepEqual(state.writes.splice(0).map(w=>w.act),['add','del'])
})

test('an ID that means another zone after the first write is not deleted',async t=>{
 const {change,state}=await home(t)
 const write=cloud.data.setMapSubSet
 cloud.data.setMapSubSet=d=>{const out=write(d);state.kept.vw[0]=['1',...rect(100,2000,900,3000)];return out}
 assert.equal((await change({act:'move',kind:'go',id:'1',corners:[3000,2200,4000,3200]})).result,'unsure')
 assert.deepEqual(state.writes.map(w=>w.act),['add'])
})

// Hold one request on its way, press Stop, then let it go on.
function hold(t,matches){
 const mock=global.fetch,entered=Promise.withResolvers(),release=Promise.withResolvers()
 t.after(()=>{release.resolve();global.fetch=mock})
 global.fetch=async(url,o)=>{
  const {cmdName,payload}=JSON.parse(o.body)
  if(matches(cmdName,payload.body.data)){global.fetch=mock;const answer=await mock(url,o);entered.resolve();await release.promise;return answer}
  return mock(url,o)
 }
 return {entered:entered.promise,release:release.resolve}
}
test('Stop overtakes a change that is still being checked, and the change is dropped',async t=>{
 const {ask,change}=await home(t),{view,go}=await ask({op:'cubeZones'})
 const held=hold(t,(name,d)=>name==='getMapSet_V2'&&d.type==='vw')
 const pending=ask({op:'cubeZone',act:'remove',kind:'go',id:'1',view,was:go,confirm:true},400)
 await held.entered
 await ask({op:'cubeZones'},409)
 assert.equal((await ask({op:'control',action:'Stop'})).ack,true)
 held.release()
 assert.match((await pending).error,/Cancelled. Nothing was sent/)
 assert.deepEqual(cloud.writes(),['clean_V2'])
 assert.equal((await change({act:'remove',kind:'go',id:'1'})).result,'saved')
})
test('Stop between the two writes of a move keeps both zones and says so',async t=>{
 const {ask,state}=await home(t),{view,go}=await ask({op:'cubeZones'})
 const held=hold(t,name=>name==='setMapSubSet')
 const pending=ask({op:'cubeZone',act:'move',kind:'go',id:'1',corners:[3000,2200,4000,3200],view,was:go,confirm:true})
 await held.entered
 await ask({op:'control',action:'Stop'});held.release()
 const {result,list}=await pending
 assert.equal(result,'both');assert.equal(list.length,3)
 assert.deepEqual(state.writes.map(w=>w.act),['add'])
})
test('signing out cancels a change that was not sent',async t=>{
 const {ask}=await home(t),{view,go}=await ask({op:'cubeZones'})
 const held=hold(t,(name,d)=>name==='getMapSet_V2'&&d.type==='vw')
 const pending=ask({op:'cubeZone',act:'remove',kind:'go',id:'1',view,was:go,confirm:true},400)
 await held.entered
 await ask({op:'logout'});held.release()
 assert.match((await pending).error,/Cancelled/)
 assert.deepEqual(cloud.writes(),[])
})

test('it is off by default and closed to everyone but the owner',async t=>{
 for(const [options,email] of [[{cubeSettings:undefined},'one@example.com'],[{enableRemote:false},'one@example.com'],[{},'two@example.com'],[{},'three@example.com']])await t.test(email+JSON.stringify(options),async t=>{
  const {ask}=await home(t,options,email)
  assert.equal('cubeEnabled' in await ask({op:'read'}),false)
  await ask({op:'cubeZones'},403)
  await ask({op:'cubeZone',act:'remove',kind:'go',id:'1',was:first,view:"x",confirm:true},403)
  assert.deepEqual(cloud.writes(),[])
 })
})

test('the reachable floor is measured from the dock and stays quick on a large home',()=>{
 const room=(a,b,c,d)=>({room:'1',closed:true,points:[[a,b],[c,b],[c,d],[a,d],[a,b]]}),den=room(0,0,5000,4000)
 // The middle of the Cube cannot come closer to an outer wall than its own body.
 const alone=reach([500,500],[],[den])
 assert.ok(alone>16&&alone<18,String(alone))
 assert.equal(reach([500,-300],[],[den]),alone)
 assert.equal(reach([9000,9000],[],[den]),0)
 assert.equal(reach([500,500],[],[]),null)
 // Rooms that touch are open to each other. A gap between them is a wall.
 assert.ok(reach([500,500],[],[den,room(5000,0,8000,4000)])>27)
 assert.equal(reach([500,500],[],[den,room(6000,0,8000,4000)]),alone)
 const zones=Array.from({length:40},(_,i)=>({points:[[i*400,3000],[i*400,3300],[i*400+200,3300],[i*400+200,3000]]})),began=performance.now()
 assert.ok(reach([500,500],zones,Array.from({length:12},(_,i)=>room(i%4*5000,Math.floor(i/4)*5000,i%4*5000+5000,Math.floor(i/4)*5000+5000)))>200)
 assert.ok(performance.now()-began<1500)
})

test('zones that close in the dock together are refused, a blocked room is not',async t=>{
 const {change,state}=await home(t),shut=/close in the dock/
 // The dock stands in the corner at 500, 500. One line leaves a way around it.
 assert.equal((await change({act:'add',kind:'go',line:[1200,0,1200,1300]})).result,'saved')
 assert.match((await change({act:'add',kind:'go',line:[0,1200,1300,1200]},400)).error,shut)
 assert.match((await change({act:'move',kind:'go',id:'2',line:[0,1200,1300,1200]},400)).error,shut)
 // A gap that the Cube does not fit through counts as closed, a wide one does not.
 assert.match((await change({act:'add',kind:'go',line:[0,1200,900,1200]},400)).error,shut)
 assert.equal((await change({act:'add',kind:'go',line:[0,1200,600,1200]})).result,'saved')
 // Cutting off a large part of the home on purpose stays possible.
 assert.equal((await change({act:'add',kind:'go',line:[2500,0,2500,4000]})).result,'saved')
 // No-mop areas never hold the Cube back.
 assert.equal((await change({act:'add',kind:'mop',corners:[0,0,2400,2400]})).result,'saved')
 assert.equal(state.writes.filter(w=>w.type==='vw').length,3)
})

test('a no-go zone keeps 50 cm from the dock and from the Cube',async t=>{
 const {change,state}=await home(t)
 state.dock={x:2000,y:2000,invalid:0}
 const close=[{corners:[2499,1500,2900,2500]},{corners:[1000,1000,2900,2900]},{line:[2499,0,2499,3900]},{line:[1700,1700,2300,2300]},{corners:[2350,2350,2900,2900]}]
 for(const shape of close)assert.match((await change({act:'add',kind:'go',...shape},400)).error,/too close to the dock or the Cube/,JSON.stringify(shape))
 assert.match((await change({act:'move',kind:'go',id:'1',corners:[2499,1500,2900,2500]},400)).error,/too close/)
 // The Cube stands somewhere else than its dock.
 const far={x:4800,y:3800,invalid:0}
 cloud.data.getPos_V2=()=>({mid:'7',chargePos:[far],deebotPos:state.dock})
 assert.match((await change({act:'add',kind:'go',...close[0]},400)).error,/too close/)
 cloud.data.getPos_V2=()=>({mid:'7',chargePos:[state.dock],deebotPos:far})
 assert.match((await change({act:'add',kind:'go',...close[0]},400)).error,/too close/)
 assert.deepEqual(state.writes,[])
 assert.equal((await change({act:'add',kind:'go',corners:[2500,1500,2900,2500]})).result,'saved')
 // Without a known dock nobody can tell whether a no-go zone traps it. A no-mop area cannot.
 for(const lost of [{mid:'8',chargePos:[state.dock],deebotPos:state.dock},{mid:'7',deebotPos:state.dock},{}]){
  cloud.data.getPos_V2=lost
  assert.match((await change({act:'add',kind:'go',corners:[200,200,700,700]},400)).error,/position of the dock/)
 }
 assert.equal((await change({act:'add',kind:'mop',corners:[200,200,700,700]})).result,'saved')
})

test('bad input, a full list, a double and a busy Cube send nothing',async t=>{
 const {ask,change,state}=await home(t),ok=[2000,1000,2600,1700],seen=await ask({op:'cubeZones'})
 for(const q of [{act:'add',kind:'ar',corners:ok},{act:'add',kind:'constructor',corners:ok},{act:'reset',kind:'go'},{act:'add',kind:'go'},{act:'add',kind:'go',corners:ok,line:ok},
  {act:'add',kind:'go',corners:ok,id:'1'},{act:'move',kind:'go',corners:ok},{act:'move',kind:'go',id:1,corners:ok},{act:'remove',kind:'go',id:'1;2'},{act:'remove',kind:'go',id:'1',corners:ok},
  {act:'add',kind:'go',corners:['2000',1000,2600,1700]},{act:'add',kind:'go',corners:[2000.5,1000,2600,1700]},{act:'add',kind:'go',corners:[null,1000,2600,1700]},{act:'add',kind:'go',corners:[...ok,1]},{act:'add',kind:'go',corners:'2000'},
  {act:'add',kind:'go',corners:[2600,1000,2000,1700]},{act:'add',kind:'go',corners:[2000,1000,2299,1700]},{act:'add',kind:'go',line:[2000,1000,2200,1200]},{act:'add',kind:'mop',line:[2000,1000,3000,1000]},
  {act:'add',kind:'go',corners:[4000,1000,6001,1700]},{act:'add',kind:'mop',corners:[-1001,1000,2000,1700]},{act:'add',kind:'go',corners:[2000,1000,1e6,1700]},
  {act:'move',kind:'go',id:'2',corners:ok},{act:'move',kind:'mop',id:'6',corners:ok},{act:'remove',kind:'go',id:'99'}])
  assert.ok((await change(q,400,seen)).error,JSON.stringify(q))
 await change({act:'add',kind:'go',corners:ok,confirm:false},400)
 await change({act:'add',kind:'go',corners:ok,value:'[0,0]'},400)
 assert.deepEqual(await change({act:'add',kind:'go',corners:[3010,2000,4000,3000]}),{list:first,result:'same'})
 state.kept.mw=Array.from({length:40},(_,i)=>[String(i),...rect(0,i*50,400,i*50+400)])
 assert.match((await change({act:'add',kind:'mop',corners:[2000,1000,3000,2000]},400)).error,/no room/)
 for(const [name,data] of [['getChargeState',{isCharging:0}],['getCleanInfo_V2',{state:'clean',cleanState:{motionState:'working'}}]]){
  const before=cloud.data[name];cloud.data[name]=data;await ask({op:'read'})
  assert.match((await change({act:'add',kind:'go',corners:ok},400)).error,/idle on its dock/)
  cloud.data[name]=before
 }
 assert.deepEqual(cloud.writes(),[])
})

test('the live page and the sample home have the editor, and the image gets both files',()=>{
 const {page,demo}=require('./web-page.cjs')
 assert.match(page(),/op:'cubeZone'/)
 // The sample answers from its own memory. It has no address and no session.
 assert.match(demo(),/case 'cubeZone':return zoneChange/)
 assert.doesNotMatch(demo(),/noticeVersion|getVersion/)
 for(const list of ['Dockerfile','.dockerignore'])for(const file of ['zone-edit.cjs','web-zone-edit.js'])assert.ok(fs.readFileSync(path.join(__dirname,list),'utf8').includes(file),list+' '+file)
})
