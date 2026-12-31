'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {cloud}=require('./map-mock.cjs')
const {EcovacsAPI}=require('ecovacs-deebot')
let resumed=0,failed=false
EcovacsAPI.prototype.connect=async function(){
 this.accountUid=this.uid='owner';this.loginAccessToken='fake-ticket';this.user_access_token='test'
}
EcovacsAPI.prototype.loginWithAccountSession=async function(){
 if(failed)throw Error()
 assert.equal(this.loginAccessToken,'fake-ticket')
 this.uid=this.accountUid;this.user_access_token='test';resumed++
}
const {create}=require('./hosted.cjs'),{envelopes}=require('./sleep.cjs')
const origin='https://pilot.example',key=Buffer.alloc(32,7)
test('authenticated backups keep edits and tracks isolated by robot, key, floor and origin',()=>{
 const a=envelopes(key,origin),fresh=()=>{const m=new Map();return {read:i=>m.get(i),write:(i,v)=>m.set(i,v)}}
 const first=a.cache('robot',fresh())
 first.write('1',{at:100,edits:{name:'Office'}})
 first.write('track:1',{last:42})
 const b=first.export()
 assert.equal(first.export(b.version),undefined)
 assert.ok(!b.value.includes('Office'))
 const restored=a.cache('robot',fresh(),b.value)
 assert.equal(restored.preview().previous,true)
 assert.equal(restored.preview().edits.name,'Office')
 assert.equal(restored.read('1').edits.name,'Office')
 assert.equal(restored.read('track:1').last,42)
 assert.equal(restored.read('2'),null);assert.equal(restored.preview(),null)
 for(const bad of [a.cache('different',fresh(),b.value),envelopes(key,'elsewhere').cache('robot',fresh(),b.value),envelopes(Buffer.alloc(32),origin).cache('robot',fresh(),b.value),a.cache('robot',fresh(),'xx'+b.value)])assert.equal(bad.read('1'),null)
})
test('restart on empty disk restores login and map without password or new outlines',async t=>{
 let time=1000,cookie='',binding,server,edge,first=true,host='pilot.example'
 const dirs=[]
 function stop(){return new Promise(ok=>edge.close(()=>server.close(ok)))}
 async function launch(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-sleep-'));dirs.push(dir)
  server=create({origin,dir,key,now:()=>time,testEmail:'test@example.com',listen(session,active,options){
   if(first)options.onDrawing({mid:'1',at:100,lines:[{room:'1',closed:true,points:[[0,0],[2000,0],[2000,2000],[0,2000],[0,0]]}]})
   else void active()
   return {snapshot:()=>({}),close(){}}
  }})
  await new Promise(done=>server.listen(0,'127.0.0.1',done))
  edge=require('./render-edge.cjs').proxy('pilot.example',server.address().port,'second.example')
  await new Promise(done=>edge.listen(0,'127.0.0.1',done))
 }
 t.after(async()=>{if(server.listening)await stop();for(const dir of dirs)fs.rmSync(dir,{recursive:true,force:true})})
 cloud.data.getMapInfo_V2={mid:'1',using:1}
 const call=q=>new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port:edge.address().port,path:'/floor',method:'POST',headers:{host,origin:'https://'+host,cookie,'x-forwarded-proto':'https','content-type':'application/json'}},res=>{
   let raw='';res.on('data',b=>raw+=b);res.on('end',()=>{
    const data=JSON.parse(raw)
    if(res.headers['set-cookie'])cookie=res.headers['set-cookie'][0].split(';')[0]
    if(data.binding)binding=data.binding
    if(res.statusCode!==200)return reject(Error(res.statusCode+' '+raw))
    resolve(data)
   })
  })
  req.on('error',reject);req.end(JSON.stringify({...q,binding}))
 })
 await launch()
 const login={op:'login',country:'ca',email:'test@example.com',password:'fake-password',remember:true}
 const auth=await call(login)
 assert.equal(auth.resumable,true)
 assert.doesNotMatch(cookie+JSON.stringify(auth),/fake-ticket|fake-password/)
 const original=cookie
 await call({op:'select',index:0})
 const read=await call({op:'read'})
 const edit=await call({op:'edit',revision:read.floor.revision,room:'1',names:['Office']})
 assert.ok(edit.backup.value)
 await stop();await launch()
 // The new hostname has no cookie or backup and connects first.
 host='second.example';cookie='';binding=undefined
 await call({...login,remember:false})
 await call({op:'select',index:0})
 const freshSession={cookie,binding}
 assert.deepEqual((await call({op:'read'})).floor.edits,{})
 host='pilot.example';cookie=original;binding=undefined
 await call({op:'session'})
 await call({op:'select',index:0,backup:edit.backup.value})
 const merged=await call({op:'read'})
 assert.equal(merged.floor.edits['1']?.names[0],'Office')
 host='second.example';cookie=freshSession.cookie;binding=freshSession.binding
 assert.equal((await call({op:'read'})).floor.edits['1']?.names[0],'Office')
 await call({op:'restoreMap',backup:'damaged'})
 const protectedRead=await call({op:'read'})
 assert.deepEqual(protectedRead.backup,{held:true})
 assert.equal(protectedRead.floor.edits['1'].names[0],'Office')
 await call({op:'restoreMap',backup:merged.backup.value})
 assert.ok((await call({op:'read'})).backup.value)
 const cleared=await call({op:'edit',revision:merged.floor.revision,room:'1',reset:true})
 assert.deepEqual(cleared.floor.edits,{})
 await call({op:'restoreMap',backup:edit.backup.value})
 assert.deepEqual((await call({op:'read'})).floor.edits,{})
 await stop();first=false;await launch()
 host='pilot.example';cookie=original;binding=undefined;resumed=0
 const result=await call({op:'session'})
 assert.equal(resumed,1);assert.equal(result.devices[0].cacheId,auth.devices[0].cacheId)
 await call({op:'select',index:0,backup:edit.backup.value})
 const restored=await call({op:'read'})
 assert.equal(restored.floor.edits['1'].names[0],'Office')
 await call({op:'logout'});assert.equal(cookie,'__Host-sweep=')
 assert.equal((await call({op:'session'})).login,true)
 cookie=original.slice(0,-8)+'AAAAAAAA'
 assert.equal((await call({op:'session'})).login,true)
 cookie=original;failed=true
 assert.equal((await call({op:'session'})).expired,true)
 failed=false;time+=604800001
 assert.equal((await call({op:'session'})).login,true)
 assert.equal(resumed,1)
 assert.equal((await call({...login,remember:false})).resumable,false)
 await stop();await launch()
 assert.equal((await call({op:'session'})).login,true)
 assert.deepEqual(cloud.writes(),[])
})
test('merge legacy names and split rooms, keep independent edits and reject incompatible geometry',()=>{
 const {book}=require('./floor-book.cjs')
 const floor=book({read:()=>null,write(){}})
 const line=(room,x)=>({room,closed:true,points:[[x,0],[x+2000,0],[x+2000,2000],[x,2000],[x,0]]})
 floor.observe({mid:'5',at:101,lines:[line('1',0),line('2',2000)]})
 floor.edit({revision:floor.snapshot().revision,room:'2',names:['Study']})
 const old={rooms:[line('1',0),line('3',4000)],walls:[],runs:3,at:99,edits:{'1':{axis:'x',percent:50,names:['West','East']},'3':{names:['Hall']}}}
 assert.equal(floor.reconcile(old),true)
 const combined=floor.snapshot()
 assert.equal(combined.rooms.length,3)
 assert.equal(combined.runs,3)
 assert.equal(combined.at,101)
 assert.deepEqual(combined.edits['1'],old.edits['1'])
 assert.deepEqual(combined.edits['2'].names,['Study'])
 assert.equal(floor.reconcile(old),true)
 assert.equal(floor.snapshot().revision,combined.revision)
 const conflicting=structuredClone(old)
 conflicting.edits['3'].names=['Kitchen']
 assert.equal(floor.reconcile(conflicting),false)
 assert.deepEqual(floor.snapshot(),combined)
 const moved=structuredClone(old)
 moved.rooms[0]=line('1',9000);moved.editTimes={'1':20}
 // The label is kept with its own outline. It is not applied to the room now using the ID.
 assert.equal(floor.reconcile(moved),true)
 const {parked,revision,...rest}=floor.snapshot()
 assert.deepEqual({...rest,revision:combined.revision},combined)
 assert.equal(parked['1'].stamp,20)
 assert.equal(floor.reconcile(moved),true)
 assert.equal(floor.snapshot().revision,revision)
 floor.edit({revision,room:'1',names:['Kitchen']})
 assert.equal(floor.reconcile(old),true)
 assert.deepEqual(floor.snapshot().edits['1'].names,['Kitchen'])
})
test('travel history from a second browser adds cells without double counting or crossing floors',()=>{
 const {coverage}=require('./travel.cjs')
 const saved={cell:100,cells:{'1,1':[2,1],'1,2':[1,1]},last:25,drive:1}
 const t=coverage(async()=>{throw Error()},{read:()=>structuredClone(saved),write:(id,g)=>{assert.equal(id,'track:5');Object.assign(saved,g)}})
 t.activate('5','idle')
 const other={cell:100,cells:{'1,1':[1,1],'1,3':[1,1]},last:20,drive:1}
 assert.equal(t.reconcile('4',other),false)
 assert.equal(t.reconcile('5',other),true)
 assert.equal(t.reconcile('5',other),true)
 assert.equal(Object.keys(saved.cells).length,3)
 assert.equal(saved.cells['1,1'][0],2)
 assert.equal(saved.last,25)
 t.close()
})
test('cold start retries only a session lookup, never credentials, edits or robot commands',async()=>{
 const html=require('./web-page.cjs').page()
 const source=html.slice(html.indexOf('async function requestFloor'),html.indexOf('async function api(q)'))
 const welcome={}
 let sent=[],responses=[]
 const request=new Function('fetch','setTimeout','$','tabBinding',source+';return requestFloor')(
  async(path,options)=>{
   assert.equal(path,'/floor')
   sent.push(JSON.parse(options.body))
   const response=responses.shift()
   if(response instanceof Error)throw response
   return response
  },done=>done(),()=>welcome,'test')
 for(const failure of [{status:502},{status:503},{status:504},Error('timeout')]){
  sent=[];responses=[failure,{status:200}]
  assert.equal((await request({op:'session'},'test')).status,200)
  assert.equal(welcome.textContent,'Waking Sweep…')
  assert.deepEqual(sent,Array(2).fill({op:'session',binding:'test'}))
 }
 for(const op of ['login','verify','edit','select','restoreMap','control','logout']){
  sent=[];responses=[Error('timeout'),{status:200}]
  await assert.rejects(request({op},'test'),/timeout/)
  assert.equal(sent.length,1)
 }
 sent=[];responses=[{status:429}]
 assert.equal((await request({op:'session'},'test')).status,429)
 assert.equal(sent.length,1)
 sent=[];responses=[Error('timeout'),Error('offline')]
 await assert.rejects(request({op:'session'},'test'),/offline/)
 assert.equal(sent.length,2)
})
test('unreadable browser storage cannot overwrite the saved map or another Cube’s backup',()=>{
 const html=require('./web-page.cjs').page()
 const source=html.slice(html.indexOf('let tabBinding,cacheKey'),html.indexOf("const account=$('account')"))
 let blocked=false
 const store=new Map([['sweep.map.v1.a','saved-a'],['sweep.map.v1.b','saved-b']])
 const {readBackup,saveBackup}=new Function('localStorage','$',source+';return {readBackup,saveBackup}')({
  getItem(key){if(blocked)throw Error('unavailable');return store.get(key)},
  setItem:(key,value)=>store.set(key,value)
 },()=>({}))
 assert.equal(readBackup('a'),'saved-a')
 blocked=true
 assert.equal(readBackup('b'),undefined)
 blocked=false
 saveBackup({value:'incomplete',version:1})
 assert.equal(store.get('sweep.map.v1.a'),'saved-a')
 assert.equal(store.get('sweep.map.v1.b'),'saved-b')
 assert.equal(readBackup('b'),'saved-b')
 saveBackup({value:'merged-b',version:2})
 assert.equal(store.get('sweep.map.v1.b'),'merged-b')
})
test('a browser that cannot store the map does not download it again on every read',()=>{
 const html=require('./web-page.cjs').page()
 const source=html.slice(html.indexOf('let tabBinding,cacheKey'),html.indexOf("const account=$('account')"))
 for(const storage of [
  {getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}},
  {getItem:()=>null,setItem(){throw Error('QuotaExceededError')}}
 ]){
  const {readBackup,saveBackup,since}=new Function('localStorage','$',source+';return {readBackup,saveBackup,since:()=>backupVersion}')(storage,()=>({}))
  readBackup('a')
  saveBackup({value:'map',version:'v1'})
  assert.equal(since(),'v1')
  saveBackup({held:true})
  saveBackup({failed:true})
  assert.equal(since(),'v1')
 }
})

test('encrypted history does not expose a drawing, invalidate edits or accept delayed floor readings',t=>{
 const {book,privateStore}=require('./floor-book.cjs')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-summary-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const boxes=envelopes(key,origin)
 const disk=privateStore('fake',dir,key)
 const cache=boxes.cache('fake',disk)
 let at=10000
 const floor=book(cache,()=>at)
 floor.load('7')
 const report=(state,ids=[])=>{at+=1000;floor.captureJob()({state,ids})}
 report('idle')
 report('clean',['12345678'])
 const stale=floor.captureJob()
 report('working',['3'])
 stale({state:'idle'})
 const stats=floor.captureStats()
 report('idle')
 assert.equal(floor.snapshot(),null)
 const sealed=cache.export()
 assert.equal(boxes.unpack('other',sealed.value),null)
 const prior=boxes.unpack('fake',sealed.value).floor
 assert.equal(prior.history.length,1)
 assert.equal(prior.history[0].seconds,1)
 assert.equal(prior.history[0].partial,false)
 assert.equal(fs.readdirSync(dir).length,1)
 assert.ok(!fs.readFileSync(path.join(dir,fs.readdirSync(dir)[0])).includes('12345678'))
 floor.observe({mid:'7',at,lines:[]})
 const revision=floor.snapshot().revision
 report('clean')
 stats({time:100,area:50})
 report('idle')
 assert.equal(floor.snapshot().revision,revision)
 assert.equal(floor.snapshot().history,undefined)
 assert.equal(floor.history()[0].area,null)
 floor.reconcile(prior)
 assert.equal(floor.history().length,2)
 const delayed=floor.captureJob()
 floor.load('8')
 delayed({state:'clean',ids:['3']})
 report('idle')
 assert.deepEqual(floor.history(),[])
 floor.load('7')
 assert.equal(floor.history().length,2)
})

test('a delayed first backup cannot return after erase, even before the storage event or after signing in again',()=>{
 const html=require('./web-page.cjs').page()
 const source=html.slice(html.indexOf('let tabBinding,cacheKey'),html.indexOf("const account=$('account')"))
 const store=new Map(),key='sweep.map.v1.one'
 const tab=()=>new Function('localStorage','$',source+';return {readBackup,saveBackup}')({
  getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)
 },()=>({}))
 const old=tab(),fresh=tab(),other=tab()
 old.readBackup('one')
 other.readBackup('two')
 store.delete(key+'.writer')
 old.saveBackup({value:'erased'})
 assert.equal(store.has(key),false)
 old.readBackup('one')
 store.delete(key+'.writer')
 fresh.readBackup('one')
 fresh.saveBackup({value:'new'})
 old.saveBackup({value:'erased'})
 other.saveBackup({value:'unrelated'})
 assert.equal(store.get(key),'new')
 assert.equal(store.get('sweep.map.v1.two'),'unrelated')
})
