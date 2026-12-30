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
 let time=1000,cookie='',binding,server,first=true
 const dirs=[]
 function stop(){return new Promise(ok=>server.close(ok))}
 async function launch(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-sleep-'));dirs.push(dir)
  server=create({origin,dir,key,now:()=>time,testEmail:'test@example.com',listen(session,active,options){
   if(first)options.onDrawing({mid:'1',at:100,lines:[{room:'1',closed:true,points:[[0,0],[2000,0],[2000,2000],[0,2000],[0,0]]}]})
   else void active()
   return {snapshot:()=>({}),close(){}}
  }})
  await new Promise(done=>server.listen(0,'127.0.0.1',done))
 }
 t.after(async()=>{if(server.listening)await stop();for(const dir of dirs)fs.rmSync(dir,{recursive:true,force:true})})
 cloud.data.getMapInfo_V2={mid:'1',using:1}
 const call=q=>new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port:server.address().port,path:'/floor',method:'POST',headers:{host:'pilot.example',origin,cookie,'x-forwarded-proto':'https','content-type':'application/json'}},res=>{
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
 await stop();first=false;await launch()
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
