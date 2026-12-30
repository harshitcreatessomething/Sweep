const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')

const {cloud}=require('./map-mock.cjs')
require('ecovacs-deebot').EcovacsAPI.prototype.connect=async function(email){this.uid=email;this.user_access_token='test'}
const {create}=require('./hosted.cjs')
test('remote controls are bound to one session, expire, stop and never replay',async t=>{
 const origin='https://test.example',dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-test-'))
 let time=100000
 const server=create({origin,dir,enableRemote:true,testEmail:"one@example.com",key:Buffer.alloc(32,8),now:()=>time,listen(session,active,options){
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
 const a=browser(),b=browser(),read={op:'read'}
 const login=async c=>{
  await c({op:'login',country:'ca',email:'one@example.com',password:'fake'})
  await c({op:'select',index:0})
 }
 const cmd=async(action,extra={})=>({op:'control',action,ticket:(await a(read)).ticket,...extra})
 await a({op:'control',action:'Stop'},401)
 await login(a);await login(b)
 await a({op:'act',action:'Start'},400)
 await a(await cmd('setMapSet_V2'),400)
 const stale=await cmd('Start');time+=16000;await a(stale,400)
 const first=await cmd('Start',{survey:true})
 await b(first,400);await a({...first,binding:'bad'},401)
 assert.deepEqual(cloud.writes(),[])
 await a(first);await a(first,400)
 assert.deepEqual(cloud.writes(),['clean_V2'])
 assert.ok((await a(read)).coverage.waiting)
 time+=1000
 await a(await cmd('Forward'),400)
 await a(await cmd('Forward',{nearby:true}),400)
 cloud.data.getChargeState={isCharging:0}
 const moves=[]
 cloud.data.move=d=>{moves.push(d.act);return {}}
 for(const action of ['Left','Right','Forward','Back']){
  time+=1000
  await a(await cmd(action,{nearby:true}))
 }
 assert.deepEqual(moves,['SpinLeft','stop','SpinRight','stop','forward','stop','backward','stop'])
 cloud.silent.add('move');time+=1000
 const before=cloud.writes().length
 await a(await cmd('Forward',{nearby:true}),400)
 assert.equal(cloud.writes().length,before+2)
 time+=1000
 cloud.slow.getBattery=180
 const calls=[]
 cloud.data.clean_V2=d=>{calls.push(d.act);return {}}
 const late=a(await cmd('Start'),400)
 await new Promise(r=>setTimeout(r,50))
 await b({op:'control',action:'Stop'})
 await late
 assert.deepEqual(calls,['stop'])
 cloud.slow={}
 cloud.data.getCleanInfo_V2={state:'clean',cleanState:{motionState:'paused'}}
 time+=1000
 await a(await cmd('Start'),400)
 time+=1000
 await a(await cmd('Resume'))
 await a({op:'control',action:'Pause'})
 time+=1000
 await a(await cmd('Dock'))
 assert.deepEqual(calls,['stop','resume','pause'])
 assert.equal(cloud.writes().at(-1),'charge')
})
