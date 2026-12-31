'use strict'
// The test record: complete enough to repair a wrong format, and free of anything private.
const {test}=require('node:test'),assert=require('node:assert/strict')
const {visit,shape}=require('./visit.cjs')
const fs=require('node:fs'),os=require('node:os'),http=require('node:http'),path=require('node:path')
const {cloud}=require('./map-mock.cjs'),{create}=require('./hosted.cjs')
test('a shape keeps the form and small states, never names, places or IDs',()=>{
 assert.equal(shape({enable:1,start:'22:00',name:'Kitchen',did:'E0001234567890',x:1234}),'{enable: 1, start: text, name: text, did: text, x: number}')
 assert.equal(shape([['0',1200,300,'Den']]),'[1 × [digits, number, number, text]]')
 assert.equal(shape({'someone@example.com':1,'12345678':{state:'idle'}}),'{key: {state: "idle"}, key: number}')
 assert.equal(shape({state:'someone@example.com',type:'E00012',mode:123456}),'{state: text, type: text, mode: number}')
 assert.equal(shape({command:'{"content":{"type":"spotArea","value":"3,4"}}'}),'{command: text of {content: {type: "spotArea", value: text}}}')
 assert.equal(shape({state:'Harshit',type:'Kitchen',Kitchen:1,E000123:{on:1},goCharging:0}),'{state: text, type: text, key: number, key: {on: 1}, goCharging: number}')
 assert.equal(shape(null),'null');assert.equal(shape([]),'[]');assert.equal(shape({}),'{}')
 let deep={};for(let i=0;i<40;i++)deep={deep}
 assert.ok(shape(deep).length<100)
})
test('writes always count, an unchanged reading is one line, and the record has an end',()=>{
 let time=0
 const v=visit(()=>time)
 const answer=(name,msg,error)=>{const done=v.wire(name,{act:'stop'});time+=50;done(msg,error)}
 for(let i=0;i<5;i++)answer('getBattery',{ret:'ok',resp:{body:{code:0,data:{value:64}}}})
 answer('clean_V2',{ret:'ok',resp:{body:{code:0,data:{}}}});answer('clean_V2',{ret:'ok',resp:null})
 answer('clean_V2',null,Object.assign(Error(),{name:'TimeoutError'}));answer('clean_V2',null,{userMessage:'Cloud returned HTTP 500. Check'});answer('clean_V2',null,Error('getaddrinfo secret-host'))
 v.page({op:'control',action:'Stop'},200,{ack:true});v.page({op:'cubeSet',key:'volume'},400,{error:'No confirmation.'})
 const lines=v.text().split('\n')
 assert.equal(lines.filter(l=>l.includes('getBattery')).length,1)
 assert.equal(lines.filter(l=>l.includes('SENT   clean_V2 {act: "stop"}')).length,5)
 for(const said of ['clean_V2 code 0 {}','the Cube did not answer','no answer in time','HTTP 500','no connection','PAGE   Stop: ack true','PAGE   cubeSet volume: 400 No confirmation.'])assert.ok(v.text().includes(said),said)
 assert.doesNotMatch(v.text(),/secret/)
 for(let i=0;i<900;i++)answer('playSound',{ret:'ok',resp:null})
 assert.ok(v.full()&&v.text().split('\n').length===400)
})
test('a broken record never breaks a command',()=>{
 const v=visit(()=>0),bad={get act(){throw Error()}}
 assert.equal(v.wire('clean_V2',bad),undefined)
 assert.equal(v.page({op:'control',action:'Stop'},200,{get ack(){throw Error()}}),undefined)
})
test('only the owner starts, reads and deletes the hosted record',async t=>{
 cloud.reset()
 let time=Date.now()
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-visit-')),origin='https://test.invalid',email='one@example.com'
 const server=create({origin,dir,key:Buffer.alloc(32,5),enableRemote:true,cubeSettings:true,testEmail:email,now:()=>time,listen:()=>({snapshot:()=>({status:'mock'}),close(){}})})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(async()=>{await new Promise(ok=>server.close(ok));cloud.reset();fs.rmSync(dir,{recursive:true,force:true})})
 let cookie='',binding
 const ask=q=>new Promise((ok,no)=>{
  const req=http.request({host:'127.0.0.1',port:server.address().port,method:'POST',path:'/floor',headers:{host:'test.invalid',origin,cookie,'content-type':'application/json','x-forwarded-proto':'https'}},r=>{
   let text='';r.on('data',v=>text+=v).on('end',()=>{const data=JSON.parse(text||'{}');cookie=r.headers['set-cookie']?.[0].split(';')[0]??cookie;binding=data.binding??binding;ok({status:r.statusCode,...data})})
  });req.on('error',no);req.end(JSON.stringify({binding,...q}))
 })
 assert.equal((await ask({op:'visit',do:'start'})).status,401)
 await ask({op:'login',email,country:'ca',password:'fake-password'});await ask({op:'select',index:0})
 assert.deepEqual([(await ask({op:'visit',do:'read'})).on,(await ask({op:'visit',do:'erase'})).status],[false,400])
 assert.equal((await ask({op:'visit',do:'start'})).on,true)
 assert.equal((await ask({op:'control',action:'Stop'})).ack,true)
 const {pass}=await ask({op:'cube'})
 cloud.silent.add('playSound')
 await ask({op:'cubeDo',action:'Find',confirm:true,pass})
 const {text}=await ask({op:'visit',do:'read'})
 for(const said of ['SENT   clean_V2 {act: "stop"}','ANSWER clean_V2 code 0 {}','PAGE   Stop: ack true','READ   getBlock code 0','ANSWER playSound the Cube did not answer','PAGE   cubeDo Find: 400 No confirmation'])assert.ok(text.includes(said),said+'\n'+text)
 assert.doesNotMatch(text,/fake|example|Test Cube/)
 assert.deepEqual(cloud.writes(),['clean_V2','playSound'])
 time+=2*36e5+1
 assert.equal((await ask({op:'visit',do:'read'})).on,false)
 await ask({op:'visit',do:'start'});assert.equal((await ask({op:'visit',do:'end'})).on,false)
 await ask({op:'control',action:'Stop'})
 assert.equal((await ask({op:'visit',do:'read'})).text,undefined)
})
