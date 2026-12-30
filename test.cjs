const assert=require('node:assert/strict')
require('os').networkInterfaces=()=>({})
const {EcovacsAPI:A}=require('ecovacs-deebot')
const {actions,controller}=require('./server.cjs')
// Exercise the pinned client's Yeedi login conversion, replacing all network operations.
A.prototype.getVerificationPublicKey=async()=>{throw Error('Unexpected login flow')}
A.prototype.callUserAuthApi=async function(path,body){
 assert.equal(this.authDomain,'yeedi.com')
 assert.equal(body.password,A.md5('fake'))
 return {uid:'fake',accessToken:'test'}
}
A.prototype.loginWithAccountToken=async function(uid,token){this.uid=uid;this.user_access_token=token}
A.prototype.devices=async()=>[{class:'other'},{class:'delg6a',did:'fake',resource:'r',nick:'Test Cube'},{class:'6r6dbt',did:'fake',resource:'r'}]
let sent=[],bad=false,last,roomData={}
global.fetch=async(url,o)=>{
 const p=JSON.parse(o.body);sent.push(p.cmdName);last=p
 assert.equal(p.toType,'delg6a');assert.equal(p.toId,'fake');assert.ok(url.startsWith('https://'))
 return {ok:true,json:async()=>({result:'ok',resp:{body:{code:bad?1:0,data:roomData[p.cmdName]??{value:51,state:'idle'}}}})}
}
;(async()=>{
const {handle:h,monitor}=controller({clear(){}})
const list=await h({op:'login',country:'ca',email:'test',password:'fake'})
assert.deepEqual(list.devices.map(d=>d.allowed),[false,true,true])
await assert.rejects(h({op:'act',action:'Start'}))
await assert.rejects(h({op:'select',index:0}))
assert.equal((await h({op:'select',index:1})).battery,51)
assert.deepEqual(sent,['getBattery','getCleanInfo_V2','getChargeState'])
const {checks,charging,project}=require('./sensors.cjs')
assert.equal(charging({isCharging:1}),'charging')
assert.equal(charging({isCharging:0}),'not charging')
assert.equal(charging({}),undefined)
assert.deepEqual(project('Position',{deebotPos:{x:1,y:2},serial:'test'}),{'deebotPos.x':1,'deebotPos.y':2})
assert.deepEqual(project('Trace',{info:'abc',mid:777}),{traceCharacters:3})
assert.deepEqual(project('Faults',{code:[]}),{code:[]})
assert.equal(project('Pattern',{enable:1}).setting,'Full')
await assert.rejects(h({op:'sensors',batch:-1}))
let rows=[]
for(let batch=0;batch<12;batch++){
 const r=await h({op:'sensors',batch});rows.push(...r.rows)
 if(!r.more)break
}
assert.equal(rows.length,23)
assert.deepEqual(project('Lifetime',{area:20,time:42,count:2,private:'ignored'}),{area:20,time:42,count:2})
assert.deepEqual(sent.slice(3),Object.values(checks).map(a=>a[0]))
assert.ok(sent.every(t=>t.startsWith('get')))
bad=true;assert.equal((await h({op:'sensors',batch:0})).rows[0].status,'unavailable');bad=false
console.log('Read-only sensor tests passed')
await assert.rejects(h({op:'act',action:'Wash'}))
roomData.getChargeState={isCharging:1}
assert.deepEqual(actions.Dry,['setAirDring',{act:'start'}]);assert.deepEqual(actions['Stop drying'],['setAirDring',{act:'stop'}])
for(let action in actions){assert.ok((await h({op:'act',action})).ack);assert.equal(sent.at(-1),actions[action][0])}
await assert.rejects(h({op:'act',action:'fake'}))
bad=true;await assert.rejects(h({op:'act',action:'Dock'}))
bad=false
roomData={getMapInfo_V2:{mid:'1',using:1},getMapSet_V2:{mid:'1',type:'ar',subsets:[[1,'Den',0,'2'],[2,'Hall',0,'1']]}}
roomData.getPos_V2={mid:1,deebotPos:{x:0,y:-80}}
assert.deepEqual(await h({op:'position'}),{mid:'1',position:{'deebotPos.x':0,'deebotPos.y':-80}})
const m=await h({op:'rooms'})
const job={op:'roomStart',ids:['2','1'],mid:m.mid,signature:JSON.stringify(m.rooms)}
await assert.rejects(h({...job,ids:['99']}))
await assert.rejects(h({...job,mid:'9'}))
assert.ok((await h(job)).ack)
assert.equal(last.cmdName,'clean_V2')
assert.equal(last.payload.body.data.content.value,'2,1')
roomData.getMapState={state:'built',progress:100}
roomData.getRelocationState={state:'ok'}
const start=sent.length
assert.equal((await monitor()).monitor.localized,true)
assert.deepEqual(sent.slice(start),['getBattery','getCleanInfo_V2','getChargeState','getMapState','getRelocationState'])
const auditStart=sent.length
await assert.rejects(h({...job,op:'audit',signature:'stale'}))
const a=await h({...job,op:'audit'})
assert.equal(a.walls,undefined)
assert.equal(a.wet,undefined)
assert.equal(a.Map.state,'built')
assert.ok(sent.slice(auditStart).every(x=>x.startsWith('get')))
const {journal,accessAudit}=require('./server.cjs')
const fs=require('fs'),path=require('path')
const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'sweep-journal-'))
try{
 let t=1700000000000
 const file=path.join(dir,'test.json'),open=()=>journal(file,()=>t)
 const log=open()
 log.add('complete','charging');assert.equal(open().summary().charging,t);t+=300000;log.add('partial');t+=480000;log.add('failed')
 assert.deepEqual(open().summary().counts,{complete:1,partial:1,failed:1,busy:0,waiting:0})
 assert.equal(open().summary().gaps,1)
 assert.throws(()=>log.add('invalid'))
 t+=604800000;assert.equal(open().summary().total,0)
 fs.writeFileSync(file,'bad');assert.ok(open().summary().warning)
}finally{fs.rmSync(dir,{recursive:true,force:true})}
const read=async(cmd,d)=>cmd==='getMinorMap'?{mid:'1',pieceIndex:27,pieceValue:'test'}:d?.type==='vw'?{mid:'1',type:'vw',subsets:[],serial:1}:d?.type==='mw'?{mid:'1',type:'mw',subsets:[[1]],serial:1}:roomData[cmd]||{}
const audit=await accessAudit(read,m)
assert.equal(audit.tile,'Received');assert.equal(audit.walls,0);assert.equal(audit.wet,1)
await assert.rejects(accessAudit(read,{...m,mid:'2'}))
console.log('History, gaps, retention, invalid history, read-only access and map-change checks passed')
await h({op:'logout'});await assert.rejects(h({op:'act',action:'Start'}))
console.log('Mocked cloud checks passed')
})()
