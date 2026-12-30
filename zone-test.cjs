'use strict'
// Cleaning one rectangle, and the read-only push check. Made-up home, no account, no robot.
const {test,beforeEach}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm')
const {EventEmitter}=require('node:events')
const {cloud:mock}=require('./map-mock.cjs'),{simulation}=require('./adapters.cjs'),{controller,request}=require('./server.cjs')
const zone=require('./zone.cjs'),{job}=require('./readings.cjs'),{subscribe}=require('./map-feed.cjs'),{check}=require('./push-check.cjs'),engine=require('./map-engine.cjs'),{mapStore}=require('./map-store.cjs')
beforeEach(()=>mock.reset())
const crypt=b=>Buffer.from(b.map(v=>v^0x5a)),says=text=>e=>new RegExp(text).test(e.userMessage||'')
const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-zone-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir}
async function connect(home,{dir,readOnly=false,listen=null}={}){
 for(const [n,a] of Object.entries(home.answers))mock.data[n]=a
 const c=controller({clear(){},read(){return null},crypt},dir,readOnly,listen)
 await c.handle({op:'login',country:'ca',email:'test',password:'fake'});await c.handle({op:'select',index:0})
 const map=await c.handle({op:'rooms'});return {...c,start:(corners,extra)=>c.handle({op:'zoneStart',mid:map.mid,signature:JSON.stringify(map.rooms),corners,...extra})}
}
const screen=()=>{const ctx=vm.createContext({window:{},document:{},atob,setTimeout,Date});vm.runInContext(fs.readFileSync(path.join(__dirname,'floor.js'),'utf8'),ctx);return ctx.window.SweepFloor}

test('a rectangle is ordered, grows to one metre and stays within limits',()=>{
 assert.deepEqual(zone.rectangle([5000,1000,3000,2500]),[3000,1000,5000,2500])
 assert.deepEqual(zone.rectangle([0,0,200,3000]),[-400,0,600,3000]);assert.deepEqual(zone.rectangle([1000,1000,1000,1000]),[500,500,1500,1500])
 for(const bad of [null,[1,2,3],[0,0,NaN,1],[0,0,1e6,1],['0','0','1','1']])assert.throws(()=>zone.rectangle(bad),says('Draw the area'))
 assert.throws(()=>zone.rectangle([0,0,10001,1000]),says('longer than 10 m'))
 const {grow}=screen();for(const c of [[5000,1000,3000,2500],[0,0,200,3000],[-333,7,-333,7]])assert.deepEqual([...grow(c)],zone.rectangle(c),'the map shows exactly what is sent')
})
test('an area is sent once, with the exact corners, and only from idle',async()=>{
 const c=await connect(simulation());await assert.rejects(c.start([500,500,2500,2000]),says('Load the floor plan'));assert.deepEqual(mock.writes(),[])
 await c.handle({op:'floor'});let sent;mock.data.clean_V2=d=>{sent=d;return {}}
 assert.deepEqual(await c.start([2500,2000,500,500]),{ack:true,box:[500,500,2500,2000]});const {id,...order}=sent;assert.deepEqual(order,{act:'start',content:{type:'customArea',value:'500,500,2500,2000'}});assert.deepEqual(mock.writes(),['clean_V2'])
 for(const state of ['clean','washing','paused']){mock.data.getCleanInfo_V2={state};await assert.rejects(c.start([500,500,2500,2000]),says('become idle'))}
 assert.equal(mock.writes().length,1)
})
test('an area away from known floor, on a changed map or in a read-only session is refused',async()=>{
 const c=await connect(simulation());await c.handle({op:'floor'})
 await assert.rejects(c.start([30000,30000,32000,32000]),says('not on the known floor'));await assert.rejects(c.start([500,500,2500,2000],{mid:'9'}),says('Map changed'));await assert.rejects(c.start([500,500,2500,2000],{signature:'[]'}),says('Map changed'))
 const r=await connect(simulation(),{readOnly:true});await r.handle({op:'floor'});await assert.rejects(r.start([500,500,2500,2000]),says('Read-only'))
 assert.deepEqual(mock.writes(),[])
})
test('without outlines, learned floor decides what counts as known',async t=>{
 const dir=temp(t),me=require('node:crypto').createHash('sha256').update('fake').digest('hex'),points=[];let at=0
 for(let x=4800;x<=6000;x+=200)for(let y=200;y<=2400;y+=200)points.push({x,y:(x/200)%2?2600-y:y,at:at+=900})
 mapStore({dir,crypt}).drive(me,'100',points)
 const c=await connect(simulation({outlines:false}),{dir});await c.handle({op:'floor'})
 await assert.rejects(c.start([500,500,2500,2000]),says('not on the known floor'),'a room center alone is not known floor')
 assert.equal((await c.start([4800,500,5900,2000])).ack,true)
})
test('Stop during the checks prevents an area from starting',async()=>{
 const c=await connect(simulation());await c.handle({op:'floor'});mock.slow.getCleanInfo_V2=80
 const going=assert.rejects(c.start([500,500,2500,2000]),says('Cancelled'));await new Promise(r=>setTimeout(r,40));await c.handle({op:'act',action:'Stop'});await going
 assert.equal(mock.writes().filter(n=>n==='clean_V2').length,1,'only the Stop itself')
})
test('the reported job tells an area from rooms',()=>{
 const of=(type,value)=>job({state:'clean',cleanState:{motionState:'working',content:{type,value}}})
 assert.deepEqual(of('customArea','-1051,3204,101.5,4501').zone,[-1051,3204,101.5,4501]);assert.deepEqual(of('customArea','-1051,3204,101,4501').ids,[]);assert.equal(of('spotArea','1,2,3,4').zone,undefined,'four rooms are not a rectangle');assert.equal(of('customArea','1,2').zone,undefined)
})

// ---------------------------------------------------------------- push

function broker(){
 const client=new EventEmitter();client.topics=[];client.end=()=>{client.ended=true};client.subscribe=(topic,_,done)=>{client.topics.push(topic);done(null,[{qos:0}])}
 const send=(name,data)=>client.emit('message','iot/atr/'+name+'/fake/delg6a/r/j',Buffer.from(JSON.stringify({header:{ts:Date.now()},body:{data}})),{retain:false})
 const listen=(session,floor,options)=>subscribe(session,floor,{...options,interval:1,trust:()=>'made up',connect:(_,o)=>{client.options=o;setTimeout(()=>client.emit('connect'),5);return client}})
 return {client,send,listen}
}
const session={read:()=>({country:'ca'}),clear(){assert.fail('cleared the session')},save(){assert.fail('saved a session')},crypt}
async function saved(f){
 const {EcovacsAPI}=require('ecovacs-deebot'),original=EcovacsAPI.prototype.restoreAccountSession;EcovacsAPI.prototype.restoreAccountSession=async function(){this.uid='fake';this.user_access_token='test'}
 try{return await f()}finally{EcovacsAPI.prototype.restoreAccountSession=original}
}
test('the push check asks for the map, counts what arrives and leaks nothing',()=>saved(async()=>{
 const home=simulation({outlines:false}),full=simulation().answers.getMapInfo_V2({mid:'100',type:'0'}),{client,send,listen}=broker()
 for(const [n,a] of Object.entries(home.answers))mock.data[n]=a
 mock.data.getMapInfo_V2=q=>{if(q.mid)setTimeout(()=>{send('onMapTrace_V2',{x:1});send('onMapInfo_V2',full)},5);return {mid:'100',serial:1}}
 const report=await check({api:controller(session,undefined,true,null),request,ca:'made up',listen,seconds:5}),text=JSON.stringify(report)
 assert.equal(report.result,'outlines received');assert.equal(report.map.level,'floor plan');assert.equal(report.map.outlines.measured,4);assert.deepEqual(Object.keys(report.pushes).sort(),['onMapInfo_V2','onMapTrace_V2'])
 assert.deepEqual(client.topics,['iot/atr/+/fake/delg6a/r/j']);assert.equal(client.options.rejectUnauthorized,true);assert.ok(client.ended)
 assert.doesNotMatch(text,/Living|Kitchen|4500|"100"|fake/);assert.deepEqual(mock.writes(),[])
}))
test('the push check says plainly when nothing comes, and needs a certificate',()=>saved(async()=>{
 const {listen}=broker();for(const [n,a] of Object.entries(simulation({outlines:false}).answers))mock.data[n]=a
 const quiet=await check({api:controller(session,undefined,true,null),request,ca:'made up',listen,seconds:.6,every:.2});assert.equal(quiet.result,'connected, no outline');assert.ok(quiet.asked>=2)
 // Another message name can carry the same fields. It is counted, never drawn.
 const full=simulation().answers.getMapInfo_V2({mid:'100',type:'0'}),other=broker();mock.data.getMapInfo_V2=q=>{if(q.mid)setTimeout(()=>other.send('onOther_V2',full),5);return {mid:'100',serial:1}}
 const odd=await check({api:controller(session,undefined,true,null),request,ca:'made up',listen:other.listen,seconds:.6,every:.2});assert.equal(odd.result,'connected, no outline');assert.ok(odd.pushes.onOther_V2.count>=1)
 let touched=false;const none=await check({api:{handle(){touched=true}},request,ca:undefined});assert.equal(none.result,'no certificate');assert.equal(touched,false)
}))
test('the installed app saves a pushed outline and shows it later without the robot',async t=>{
 const dir=temp(t),{send,listen}=broker(),full=simulation().answers.getMapInfo_V2({mid:'100',type:'0'}),home=simulation({outlines:false});home.answers.getMapInfo_V2=q=>{if(q.mid)setTimeout(()=>send('onMapInfo_V2',full),20);return {mid:'100',serial:1}}
 const c=await connect(home,{dir,listen});await new Promise(r=>setTimeout(r,20))
 const live=await c.handle({op:'floor'});assert.equal(live.model.status.outlines,'pushed');assert.equal(live.model.level,'floor plan')
 const later=await controller({clear(){},read(){return null},crypt},dir).handle({op:'savedFloor'});assert.equal(later.model.rooms.filter(r=>r.quality==='measured').length,4);assert.deepEqual(mock.writes(),[]);c.disconnect()
})
