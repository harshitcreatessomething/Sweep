const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
const load=name=>new Function(fs.readFileSync(__dirname+'/connection-doctor.js','utf8')+';return '+name)()
const diagnose=load('diagnose'),record=load('doctorRecord'),session=load('doctorSession'),seen=load('doctorRead')
const report=load('doctorReport'),mapNote=load('doctorMapNote')
const now=1800000000000
const reply=(op,status,json=true,error)=>({op,status,json,error})
// A signed-in page whose last read brought a fresh status.
function healthy(extra={}){
 const facts={online:true}
 record(facts,reply('read',200),now)
 seen(facts,{state:{clean:'idle'},statusAgeMs:5000,receiver:'Receiving outlines'},now)
 return Object.assign(facts,extra)
}
function failed(op,status,json,at=now){
 const facts=healthy()
 record(facts,reply(op,status,json),at)
 return facts
}
const W='working',B='broken',U='unknown'
function expect(facts,code,links,problem=true,at=now){
 const got=diagnose(facts,at)
 assert.equal(got.code,code)
 assert.deepEqual(got.links,links,code)
 assert.equal(got.problem,problem,code)
 assert.ok(got.title&&got.text&&got.next,code)
 return got
}
test('all four links are working only with a fresh status',()=>{
 expect(healthy(),'ok',[W,W,W,W],false)
 assert.match(expect(healthy({waiting:true}),'ok',[W,W,W,W],false).text,/waiting/)
 // An answer from a minute ago no longer shows the cloud and the Cube.
 expect(healthy(),'ok',[W,W,U,U],false,now+61000)
})
test('nothing is claimed before there is a status',()=>{
 expect({online:true},'checking',[U,U,U,U],false)
 const out={online:true}
 record(out,reply('session',200),now);session(out,{login:true})
 expect(out,'checking',[W,W,U,U],false)
 session(out,{verify:true})
 assert.equal(out.session,'none')
})
test('an offline phone says nothing about the other links',()=>{
 expect(healthy({online:false}),'offline',[B,U,U,U])
})
test('no reply cannot tell the internet from the server',()=>{
 const got=expect(failed('read',0),'unreachable',[U,U,U,U])
 assert.match(got.text,/can’t tell/)
})
test('a cold start is waking, and not answering after ninety seconds',()=>{
 for(const status of [502,503,504]){
  const facts=failed('session',status,false)
  assert.equal(expect(facts,'waking',[W,B,U,U]).title,'Sweep is waking up')
  // Further failures keep the first time.
  record(facts,reply('session',status,false),now+80000)
  expect(facts,'waking',[W,B,U,U],true,now+89000)
  expect(facts,'down',[W,B,U,U],true,now+90000)
  record(facts,reply('read',200),now+91000)
  assert.equal(facts.request.since,0)
 }
})
test('a long wait for the first reply reads as waking, a later one as waiting',()=>{
 const boot={online:true,pending:{op:'session',at:now}}
 expect(boot,'checking',[U,U,U,U],false,now+7000)
 assert.equal(expect(boot,'slow',[U,U,U,U],true,now+9000).title,'Sweep is waking up')
 assert.equal(expect(healthy({pending:{op:'read',at:now}}),'slow',[U,U,U,U],true,now+9000).title,'Waiting for Sweep')
})
test('a server error and a refused read are different',()=>{
 expect(failed('read',500,true),'server',[W,B,U,U])
 expect(failed('session',503,true),'server',[W,B,U,U])
 for(const status of [400,403,409])expect(failed('read',status,true),'refused',[W,W,U,U])
 // Other requests refused by the app are not a connection problem.
 for(const op of ['edit','route','login'])expect(failed(op,400,true),'ok',[W,W,W,W],false)
})
test('an ended sign-in is reported, and a restored one is not',()=>{
 const facts=healthy()
 record(facts,reply('read',401),now)
 assert.equal(facts.session,'ready')
 session(facts,{login:true})
 const got=expect(facts,'expired',[W,W,U,U])
 assert.equal(got.immediate,true)
 session(facts,{selected:true})
 assert.equal(facts.session,'ready')
 const other=healthy();record(other,reply('control',401),now)
 expect(other,'expired',[W,W,U,U])
 const resumed={online:true};record(resumed,reply('session',200),now);session(resumed,{login:true,expired:true})
 expect(resumed,'expired',[W,W,U,U])
})
test('too many requests clears when the same request works, or after ten minutes',()=>{
 const facts=failed('settings',429,true)
 expect(facts,'rate',[W,W,W,W])
 record(facts,reply('read',200),now+1000)
 assert.equal(diagnose(facts,now+1000).code,'rate')
 assert.equal(diagnose(facts,now+600000).code,'ok')
 record(facts,reply('settings',200),now+2000)
 assert.equal(diagnose(facts,now+2000).code,'ok')
})
test('a Cube that does not answer is never blamed on one side',()=>{
 const facts=healthy()
 seen(facts,{state:null,statusAgeMs:1000},now)
 const got=expect(facts,'silent',[W,W,U,U])
 assert.match(got.text,/Yeedi’s cloud or the Cube/)
 assert.match(got.next,/power button/)
 facts.waiting=true
 assert.match(diagnose(facts,now).next,/Don’t send/)
 // Opening the Cube fails in the same way, before there is any read.
 const opening={online:true}
 record(opening,reply('session',200),now);session(opening,{devices:[]})
 record(opening,reply('select',400,true,'No current battery reading. Check Yeedi.'),now)
 expect(opening,'silent',[W,W,U,U])
 record(opening,reply('select',200),now+1)
 expect(opening,'checking',[W,W,U,U],false)
})
test('an old status is not treated as working',()=>{
 const facts=healthy()
 seen(facts,{state:{},statusAgeMs:150000},now)
 expect(facts,'ok',[W,W,W,W],false)
 seen(facts,{state:{},statusAgeMs:150001},now)
 expect(facts,'stale',[W,W,U,U])
})
test('an unconfirmed command or setting is named until it is old or works',()=>{
 for(const [op,status,error,word] of [
  ['control',400,'No confirmation. Check the Cube before trying again.','command'],
  ['control',400,'Command cancelled. Check robot status.','command'],
  ['settings',503,'Settings unavailable. Check your Cube.','settings request'],
  ['firmware',503,'No update details received.','firmware check']]){
  const facts=healthy()
  record(facts,reply(op,status,true,error),now+1000)
  const got=expect(facts,'command',[W,W,U,U],true,now+1000)
  assert.equal(got.title,'Your last '+word+' wasn’t confirmed')
  // A status sampled after the failure shows the links again.
  seen(facts,{state:{},statusAgeMs:500},now+5000)
  expect(facts,'command',[W,W,W,W],true,now+5000)
  assert.equal(diagnose(facts,now+121000).code,'ok')
  record(facts,reply(op,200),now+6000)
  assert.equal(diagnose(facts,now+6000).code,'ok')
 }
 // Ordinary refusals are explained next to the button already.
 for(const error of ['Controls expired. Wait for a fresh status.','Robot status changed. Check the current job.']){
  const facts=healthy();record(facts,reply('control',400,true,error),now)
  assert.equal(diagnose(facts,now).code,'ok')
 }
})
test('a lost map receiver is a note, not a broken link',()=>{
 assert.equal(mapNote(healthy()),'')
 const facts=healthy()
 seen(facts,{state:{},statusAgeMs:0,receiver:'Broker unavailable'},now)
 assert.match(mapNote(facts),/Live map/)
 expect(facts,'ok',[W,W,W,W],false)
})
test('the report holds no private data',()=>{
 const secrets=['me@example.com','did-SECRET123','Bedroom','tokenSECRET','192.168.1.20','12 Example Street','bindingSECRET']
 const all=secrets.join(' ')
 const facts=healthy()
 record(facts,{op:'control',status:400,json:true,error:'No confirmation '+all,email:secrets[0]},now)
 record(facts,{op:all,status:429,json:true,error:all},now)
 seen(facts,{state:{room:'Bedroom',zone:[1,2,3,4]},statusAgeMs:4000,receiver:all,binding:'bindingSECRET',cacheId:'did-SECRET123',
  floor:{rooms:[{name:'Bedroom'}]},location:{x:12345,y:6789},ticket:'tokenSECRET'},now)
 session(facts,{selected:true,cacheId:'did-SECRET123',binding:'bindingSECRET'})
 Object.assign(facts,{email:secrets[0],session:'ready'})
 const text=report(facts,diagnose(facts,now),now)
 for(const secret of [...secrets,'SECRET','@','12345','6789'])assert.ok(!text.includes(secret),secret)
 assert.match(text,/^Sweep connection report\nTime: 2027-/)
 assert.match(text,/This phone: Working\nSweep server: Working/)
 assert.match(text,/Live map: not known/)
 assert.match(text,/Request limit reached: other/)
 assert.ok(text.length<700,String(text.length))
 assert.match(report({online:false},diagnose({online:false},now),now),/Phone says online: no[\s\S]*Cube status: none yet/)
})
test('the page and the server image carry the file, and it sends nothing',()=>{
 const source=fs.readFileSync(__dirname+'/connection-doctor.js','utf8')
 assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|eval\(|new Function|innerHTML/.test(source))
 const page=require('./web-page.cjs').page()
 assert.ok(page.includes('function connectionDoctor('))
 assert.ok(require('./manager.cjs').files.includes('connection-doctor.js'))
 assert.match(fs.readFileSync(__dirname+'/Dockerfile','utf8'),/ connection-doctor\.js /)
})
