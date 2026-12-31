'use strict'
// Notices with a simulated Cube, archive and push service. No Yeedi, robot or real service.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http')
const {cloud,key,host,wait,square,d1,boot,browser,hash,boxes}=require('./archive-fixture.cjs')
const {service}=require('./notice-fixture.cjs')
const {create,switched}=require('./hosted.cjs'),{proxy}=require('./render-edge.cjs')
const rules=require('./notice-rules.cjs'),notifier=require('./notices.cjs')
const minute=60000,root=f=>fs.readFileSync(path.join(__dirname,f),'utf8')

/* ---- Rules ---- */
// Each row is [seconds, status, dock, battery, more]. Returns what would be told.
function tell(list,{m={sent:{}},watch}={}){
 const out=[]
 for(const [s,clean,dock='not charging',battery=60,more] of list){
  const state=clean===null?null:{clean,dock,battery,...more},at=1e12+s*1000
  for(const e of rules.step(m,state,at,typeof watch==='function'?watch(s):watch))out.push([s,e])
 }
 return out
}
const kinds=list=>list.map(([s,e])=>s+' '+e.kind+(e.saw?' '+e.saw:''))
test('a run is told once, when the Cube is idle again',()=>{
 assert.deepEqual(kinds(tell([[0,'idle','charging'],[60,'clean'],[120,'clean'],[180,'goCharging'],[240,'idle','charging'],[300,'idle','charging'],[360,'idle','charging']])),['240 finished'])
 // The Cube goes back to wash its mop in the middle of a job.
 assert.deepEqual(kinds(tell([[0,'idle','charging'],[60,'clean'],[120,'goCharging'],[180,'washing','charging'],[240,'clean'],[300,'goCharging'],[360,'idle','charging']])),['360 finished'])
 // One lost reading does not matter. Paused is not the end.
 assert.deepEqual(kinds(tell([[0,'clean'],[60,null],[120,'unknown'],[180,'paused'],[240,'clean'],[300,'idle','charging']])),['300 finished'])
})
test('old or missing readings tell nothing',()=>{
 assert.deepEqual(tell([[0,'idle','charging'],[60,'idle','charging']]),[])
 assert.deepEqual(tell([[0,'error']]),[],'the first reading may be old')
 assert.deepEqual(tell([[0,'clean'],[400,'idle','charging']]),[],'nobody saw when it ended')
 assert.deepEqual(tell([[0,'clean'],[400,'error'],[460,'error']]),[])
 assert.deepEqual(tell([[0,'clean'],[60,null],[120,null],[180,null],[240,null],[300,null],[360,'idle']]),[])
 assert.deepEqual(tell([[100,'clean'],[40,'idle']]),[],'a clock that went back')
 assert.deepEqual(tell([[0,'clean','charging'],[60,'idle','charging']]),[],'it never left the dock')
})
test('a run that the owner ended from Sweep is not told',()=>{
 for(const action of ['Stop','StopAll','Dock']){
  const m={sent:{}}
  tell([[0,'idle','charging'],[60,'clean']],{m});rules.ordered(m,action,1e12+70000)
  assert.deepEqual(tell([[75,'clean'],[120,'idle','charging']],{m}),[],action)
  // It did not work and the Cube goes on. Then the end is news again.
  rules.ordered(m,action,1e12+200000)
  assert.deepEqual(kinds(tell([[190,'clean'],[260,'clean'],[320,'idle','charging']],{m})),['320 finished'])
 }
})
test('a fault is told once with a step for each known code',()=>{
 const seen=tell([[0,'clean'],[60,'error','not charging',60,{faults:[105]}],[120,'error'],[180,null],[240,'error'],[300,'idle']])
 assert.deepEqual(kinds(seen),['60 fault'])
 assert.deepEqual(rules.notice(seen[0][1]),{title:'The Cube is stuck',body:'It reported: Cube stuck (105). Free the Cube and put it on open floor.'})
 const plain=tell([[0,'clean'],[60,'error']])[0][1]
 assert.deepEqual(rules.notice(plain),{title:'The Cube needs help',body:'It reported a fault. Look at the Cube, then open Checks in Sweep.'})
 assert.match(rules.notice({...plain,codes:[777]}).body,/code 777/)
 // Freed, cleaning again, stuck again: that is a second event.
 assert.deepEqual(kinds(tell([[0,'clean'],[60,'error'],[120,'clean'],[180,'clean'],[240,'error'],[300,'clean'],[360,'idle','charging']])),['60 fault','240 fault','360 finished'])
 // Every code that the page can name has a step here, under the same name.
 const table=Object.fromEntries([...root('start-result.js').split('const faultNames={')[1].split('}')[0].matchAll(/(\d+):'([^']+)'/g)].map(m=>[m[1],m[2]]))
 assert.ok(Object.keys(table).length>15)
 assert.deepEqual(Object.fromEntries(Object.entries(rules.fixes).map(([n,[name]])=>[n,name])),table)
 for(const [,step] of Object.values(rules.fixes))assert.match(step,/^[A-Z].*\.$/)
})
test('a low battery replaces the end of the run and says that the job may be open',()=>{
 const seen=tell([[0,'clean','not charging',25],[60,'clean','not charging',14],[120,'goCharging','not charging',13],[180,'idle','charging',15]])
 assert.deepEqual(kinds(seen),['180 battery'])
 assert.deepEqual(rules.notice(seen[0][1]),{title:'Battery too low to continue',body:'The Cube stopped. Battery 13%. The job may not be complete. Let it charge, then check Sweep.'})
 assert.deepEqual(kinds(tell([[0,'clean','not charging',18],[60,'paused','charging',18],[120,'paused','charging',22],[180,'clean','not charging',80],[240,'idle','charging',70]])),['60 battery','240 finished'])
 const code=tell([[0,'clean','not charging',9],[60,'error','not charging',4,{faults:[101]}],[120,'idle','not charging',3]])
 assert.deepEqual(kinds(code),['60 battery']);assert.match(rules.notice(code[0][1]).body,/Put it on its dock/)
 assert.deepEqual(kinds(tell([[0,'clean','not charging',20],[60,'idle','charging',20]])),['60 finished'])
})
test('a start that did not work is told once, and only after its 25 seconds',()=>{
 const watch={until:1e12+25000,codes:new Set()},say=(list,w=watch)=>{const x=tell(list,{watch:w});return [kinds(x),x.map(([,e])=>rules.notice(e))]}
 let [k,n]=say([[1,'idle','charging'],[4,'idle','charging'],[22,'idle','charging'],[60,'idle','charging'],[120,'idle','charging']])
 assert.deepEqual(k,['60 start docked']);assert.deepEqual(n,[{title:'Cleaning did not start',body:'It stayed idle on its dock. Check that the way off the dock is clear.'}])
 assert.deepEqual(say([[1,'idle','charging'],[8,'clean','charging'],[60,'clean'],[120,'idle','charging']])[0],['120 finished'])
 ;[k,n]=say([[1,'idle','charging'],[60,'error','not charging',60,{startFaults:[108]}],[120,'error']])
 assert.deepEqual(k,['60 start error'],'one notice, not a second one for the fault');assert.match(n[0].body,/side brush tangled \(108\).*clear the side brush/)
 // A brief fault that cleared before the last reading.
 ;[k,n]=say([[1,'idle','charging'],[60,'idle','charging']],{until:1e12+25000,codes:new Set([110])});assert.match(n[0].body,/dust bin missing/)
 assert.deepEqual(say([[1,'paused','charging'],[60,'paused','charging']])[0],['60 start paused'])
 ;[k,n]=say([[1,null],[60,null],[121,null],[180,null]]);assert.deepEqual(k,['121 start silent']);assert.equal(n[0].title,'Start not confirmed')
 assert.deepEqual(say([[1,'clean','charging'],[60,'clean','charging'],[120,'idle','charging']])[0],['120 start dock'])
 // Washing the mop first is not a failure.
 assert.deepEqual(say([[1,'washing','charging'],[60,'washing','charging'],[120,'clean'],[180,'idle','charging']])[0],['180 finished'])
 // Stop or another command replaced the start.
 assert.deepEqual(kinds(tell([[1,'idle','charging'],[60,'idle','charging']],{watch:s=>s<10?watch:null})),[])
})
test('a worn part is told once until it was replaced',()=>{
 const m={sent:{}},wear=(v,at)=>{const e=rules.wear(m,v,at).filter(x=>!rules.told(m.sent,x));for(const x of e)m.sent[x.group]={at};return e}
 assert.deepEqual(wear({'Main brush':6,Filter:40,'Unit care':0,constructor:1},1).length,0)
 const [e]=wear({'Main brush':5},2);assert.deepEqual(rules.notice(e),{title:'Main brush: 5% left',body:'Replace the brush if the bristles are bent or worn. Turn the Cube off first.'})
 assert.equal(wear({'Main brush':3},3).length,0);assert.equal(wear({'Main brush':8},4).length,0);assert.equal(wear({'Main brush':4},5).length,0)
 assert.equal(wear({'Main brush':100},6).length,0);assert.equal(wear({'Main brush':5},7).length,1)
})
test('no notice claims a clean home, and all stay short',()=>{
 const base={battery:50,docked:true,codes:[],names:Array(9).fill('A room with quite a long name indeed, 40c')}
 const every=[...['finished','battery','fault'].map(kind=>({...base,kind})),...Object.keys(rules.fixes).map(n=>({...base,kind:'fault',codes:[+n]})),...['docked','idle','paused','dock','silent','error','other'].map(saw=>({...base,kind:'start',saw})),...['Main brush','Side brush','Filter','Mop pad','Air freshener'].map(part=>({kind:'part',part,left:2}))]
 for(const e of every)for(const show of [true,false]){
  const n=rules.notice(e,show),text=n.title+' '+n.body
  assert.ok(n.title.length<=50&&n.body.length<=300,text);assert.doesNotMatch(text,/undefined|null|NaN|\bis clean\b|cleaned|  /,text)
  assert.equal(/A room/.test(text),show&&['finished','battery'].includes(e.kind))
 }
})

/* ---- Service ---- */
async function home(t,{archive=true,options={},net=service(),store,...more}={}){
 cloud.reset()
 const h={net,time:Date.now(),store:archive?store||await d1(t):null}
 h.start=(o={})=>boot(t,h.store?.archive()??null,{now:()=>h.time,...more,...o,app:x=>create({...x,notices:{send:net.send},...options,...o.options})})
 h.proc=await h.start()
 h.set=(clean,dock='not charging',battery=60,ids)=>{cloud.data.getCleanInfo_V2={state:clean,...(ids&&{cleanState:{content:{type:'spotArea',value:ids}}})};cloud.data.getChargeState={isCharging:dock==='charging'?1:0};cloud.data.getBattery={value:battery}}
 h.see=async(clean,dock,battery,{proc=h.proc,ids,after=minute}={})=>{h.set(clean,dock,battery,ids);h.time+=after;proc.tick();await wait(45)}
 h.set('idle','charging')
 h.device=async(name,{proc=h.proc,remember=false,names=false,host:service}={})=>{
  const b=browser();b.push=net.browser(name,service);await b.open(proc,remember);await wait(20)
  b.on=(p=proc,extra={})=>b.call(p,{op:'notices',do:'on',subscription:b.push,names,...extra})
  b.state=(p=proc,extra={})=>b.call(p,{op:'notices',do:'state',endpoint:b.push.endpoint,...extra})
  const r=await b.on();assert.equal(r.status,200,JSON.stringify(r));b.mark={account:r.account,at:r.at}
  return b
 }
 h.run=async(p={})=>{await h.see('idle','charging',90,p);await h.see('clean','not charging',80,p);await h.see('clean','not charging',70,p);await h.see('idle','charging',65,p)}
 h.rows=()=>h.store.rows().filter(r=>notifier.archiveIds(hash,'ca','fake').includes(r.id))
 return h
}
test('one run gives one notice per device, whatever the number of tabs',async t=>{
 const h=await home(t),a=await h.device('phone'),b=await h.device('laptop',{host:'web.push.apple.com'})
 for(let i=0;i<3;i++){const tab=browser();tab.cookie=a.cookie;tab.binding=a.binding;assert.equal((await tab.read(h.proc)).status,200);assert.equal((await tab.call(h.proc,{op:'notices',do:'on',subscription:a.push})).status,200)}
 await h.run();for(let i=0;i<4;i++)await h.see('idle','charging')
 assert.deepEqual(h.net.log.map(n=>n.to).sort(),['laptop','phone'])
 assert.deepEqual(h.net.log[0].title,'Cleaning ended');assert.equal(h.net.log[0].body,'The Cube is idle on its dock. Battery 70%.')
 // Nothing about the account, the Cube or the map, and no two events share a tag.
 assert.doesNotMatch(JSON.stringify(h.net.log),/owner|example\.invalid|fake|Test Cube|"mid"/)
 await h.run();assert.equal(h.net.log.length,4);assert.equal(new Set(h.net.log.map(n=>n.tag)).size,2)
 assert.equal((await b.state()).on,true)
})
test('each sealed subscription retains its own language across restarts and test notices',async t=>{
 const h=await home(t),a=await h.device('phone',{remember:true}),b=await h.device('tablet'),c=await h.device('other')
 const words=require('./ios/Sweep.swiftpm/SweepText.json')
 for(const [sub,language] of [[a,'gu'],[b,'fr'],[c,'constructor']])assert.equal((await sub.on(h.proc,{language})).status,200)
 await h.proc.server.sync();await h.proc.stop();h.proc=await h.start()
 await a.call(h.proc,{op:'session'});await a.call(h.proc,{op:'select',index:0});await wait(40)
 assert.equal((await a.call(h.proc,{op:'notices',do:'test',endpoint:a.push.endpoint})).status,200)
 assert.equal(h.net.log.at(-1).title,words['Test notice from Sweep'][4])
 await h.run()
 const titles=Object.fromEntries(h.net.log.slice(1).map(n=>[n.to,n.title]))
 assert.deepEqual(titles,{phone:words['Cleaning ended'][4],tablet:words['Cleaning ended'][0],other:'Cleaning ended'})
 assert.deepEqual(cloud.writes(),[])
})
test('a restart in the middle of a run or after a notice repeats nothing',async t=>{
 const h=await home(t),a=await h.device('phone',{remember:true})
 await h.see('idle','charging');await h.see('clean')
 const next=async()=>{await h.proc.server.sync();await h.proc.stop();h.proc=await h.start();await a.call(h.proc,{op:'session'});await a.call(h.proc,{op:'select',index:0});await wait(40)}
 await next();assert.equal((await a.state(h.proc)).on,true,'the subscription survives')
 await h.see('clean');await h.see('idle','charging');assert.equal(h.net.log.length,1)
 await next();await h.see('idle','charging');await h.see('idle','charging');assert.equal(h.net.log.length,1)
 await h.see('clean');await h.see('error');assert.equal(h.net.log.length,2)
 await next();await h.see('error');await h.see('error');assert.equal(h.net.log.length,2,'the same fault')
 // The server slept through the end. It does not guess.
 await h.see('clean');await h.see('clean');await next();h.time+=40*minute;await h.see('idle','charging');await h.see('idle','charging')
 assert.equal(h.net.log.length,2)
})
test('two servers side by side tell one event once',async t=>{
 const h=await home(t);await h.device('phone')
 const second=await h.start(),b=browser();await b.open(second);await wait(30)
 for(const [s,d] of [['idle','charging'],['clean'],['clean'],['idle','charging'],['idle','charging']]){await h.see(s,d);await h.see(s,d,60,{proc:second,after:20000})}
 assert.equal(h.net.log.length,1)
})
test('without the archive nothing is sent twice: it waits, then sends or gives up',async t=>{
 const h=await home(t);await h.device('phone')
 await h.see('idle','charging');await h.see('clean')
 h.store.mode='down';await h.see('idle','charging');assert.equal(h.net.log.length,0)
 h.store.mode=null;await h.see('idle','charging');assert.equal(h.net.log.length,1)
 await h.see('clean');h.store.mode='down';await h.see('idle','charging');for(let i=0;i<11;i++)await h.see('idle','charging')
 h.store.mode=null;await h.see('idle','charging');assert.equal(h.net.log.length,1,'eleven minutes later it is old')
})
test('an answer of the push service decides: gone removes, busy tries again, the rest is final',async t=>{
 const h=await home(t),a=await h.device('gone'),b=await h.device('missing'),c=await h.device('busy'),d=await h.device('broken');await h.device('lost')
 h.net.answers={gone:410,missing:404,busy:429,broken:500,lost:0}
 await h.run();assert.equal(h.rows().length,4,'three devices and the memory')
 assert.equal((await a.state()).on,false);assert.equal((await b.state()).on,false);assert.equal((await c.state()).on,true);assert.equal((await d.state()).on,true)
 h.net.answers={};await h.see('idle','charging');await h.see('idle','charging')
 assert.deepEqual(h.net.log.map(n=>n.to+' '+n.status).sort(),['broken 500','busy 201','busy 429','gone 410','lost 0','missing 404'])
})
test('turning off, signing out and too many devices',async t=>{
 const h=await home(t),list=[]
 for(let i=0;i<notifier.most;i++)list.push(await h.device('d'+i))
 h.time+=11*minute // Past the limit on sign-ins.
 const extra=browser();await extra.open(h.proc)
 const full=await extra.call(h.proc,{op:'notices',do:'on',subscription:h.net.browser('sixth')})
 assert.equal(full.status,400);assert.match(full.error,/already on for 5 devices/)
 assert.equal((await list[0].call(h.proc,{op:'notices',do:'off'})).on,false)
 // The same browser with a new address takes its own place, not a second one.
 list[1].push=h.net.browser('renewed');assert.equal((await list[1].on()).status,200);assert.equal(h.rows().length,4)
 assert.equal((await list[2].call(h.proc,{op:'logout'})).status,200)
 await h.run();assert.deepEqual(h.net.log.map(n=>n.to).sort(),['d3','d4','renewed'])
 for(const i of [1,3,4])await list[i].call(h.proc,{op:'notices',do:'off'})
 assert.deepEqual(h.rows(),[],'the last device takes everything along')
 // No recovery copy keeps an address either.
 const ids=notifier.archiveIds(hash,'ca','fake')
 for(const table of ['sweep_previous','sweep_history'])assert.equal(h.store.db.prepare('SELECT id FROM '+table).all().filter(r=>ids.includes(r.id)).length,0)
})
test('a sign-out counts even when the server restarted and knows only the cookie',async t=>{
 const h=await home(t),a=await h.device('phone',{remember:true}),b=await h.device('laptop',{remember:true})
 await h.proc.stop();h.proc=await h.start()
 assert.equal((await a.call(h.proc,{op:'logout'})).status,200)
 // Another process after that one, which never heard of the sign-out itself.
 await h.proc.stop();h.proc=await h.start();await b.call(h.proc,{op:'session'});await b.call(h.proc,{op:'select',index:0});await wait(40)
 await h.run();assert.deepEqual(h.net.log.map(n=>n.to),['laptop']);assert.equal(h.rows().length,2)
})
test('signing out while the switch is off also counts, with an archive and without one',async t=>{
 for(const archive of [true,false]){
  const disk=archive?undefined:fs.mkdtempSync(path.join(os.tmpdir(),'sweep-disk-'))
  if(disk)t.after(()=>fs.rmSync(disk,{recursive:true,force:true}))
  const h=await home(t,{archive,disk}),a=await h.device('shared',{remember:true}),b=await h.device('mine',{remember:true})
  await h.proc.stop();h.proc=await h.start({options:{notices:null}})
  await a.call(h.proc,{op:'session'});assert.equal((await a.call(h.proc,{op:'logout'})).status,200)
  await h.proc.stop();h.proc=await h.start()
  await b.call(h.proc,{op:'session'});await b.call(h.proc,{op:'select',index:0});await wait(40)
  await h.run();assert.deepEqual(h.net.log.map(n=>n.to),['mine'],'archive '+archive)
  await h.proc.stop()
 }
})
test('Delete my Sweep data removes every device, also while the switch is off, and nothing brings them back',async t=>{
 const h=await home(t),a=await h.device('phone'),b=await h.device('laptop');await h.run();assert.equal(h.rows().length,3)
 h.net.log.length=0;h.time+=1000
 assert.equal((await a.call(h.proc,{op:'erase',confirm:true})).erased,true);assert.deepEqual(h.rows(),[])
 assert.equal((await b.state()).status,401)
 h.time+=1000;const again=browser();await again.open(h.proc);await wait(30)
 const answer=await again.call(h.proc,{op:'notices',do:'state',endpoint:b.push.endpoint,mark:b.mark})
 assert.equal(answer.on,false);assert.equal(answer.again,false);await h.run();assert.deepEqual(h.net.log,[])
 // Turned on again, then the operator switches notices off. Deleting still reaches the rows.
 again.push=h.net.browser('new');assert.equal((await again.call(h.proc,{op:'notices',do:'on',subscription:again.push})).status,200);assert.ok(h.rows().length)
 await h.proc.stop();h.proc=await h.start({options:{notices:null}});h.time+=1000;const last=browser();await last.open(h.proc)
 assert.equal((await last.call(h.proc,{op:'erase',confirm:true})).erased,true);assert.deepEqual(h.rows(),[])
})
test('a failed deletion keeps notices working',async t=>{
 const h=await home(t),a=await h.device('phone');h.store.mode='down'
 assert.equal((await a.call(h.proc,{op:'erase',confirm:true})).status,409)
 h.store.mode=null;await h.run();assert.equal(h.net.log.length,1)
})
test('an address is stored sealed and the key never leaves the server',async t=>{
 const said=[],real={};for(const k of ['log','warn','error','info']){real[k]=console[k];console[k]=(...x)=>said.push(x.join(' '))}
 t.after(()=>Object.assign(console,real))
 const h=await home(t),a=await h.device('phone');await h.run()
 const answers=JSON.stringify([await a.state(),await a.on(),await a.call(h.proc,{op:'notices',do:'test'}),await a.read(h.proc)])
 const stored=JSON.stringify(h.store.db.prepare('SELECT * FROM sweep_floors').all())+h.store.log.map(l=>l.body).join()
 const secrets=[key.toString('hex'),key.toString('base64url'),key.toString('base64')]
 for(const secret of secrets)for(const text of [answers,stored,said.join()])assert.ok(!text.includes(secret))
 for(const plain of ['googleapis',a.push.keys.auth,a.push.keys.p256dh,'owner@example'])assert.ok(!stored.includes(plain),plain)
 assert.deepEqual(said,[])
 const sealed=h.rows().map(r=>boxes.open(r.id,r.value));assert.ok(sealed.some(x=>x.endpoint===a.push.endpoint))
 assert.doesNotMatch(JSON.stringify(sealed),/owner|Den|fake/)
 assert.equal(h.net.log.at(-1).title,'Test notice from Sweep')
})
test('a server without an archive keeps them on its disk, sealed, and deletes them there',async t=>{
 const disk=fs.mkdtempSync(path.join(os.tmpdir(),'notice-disk-'));t.after(()=>fs.rmSync(disk,{recursive:true,force:true}))
 const h=await home(t,{archive:false,disk}),a=await h.device('phone')
 await h.run();await h.proc.stop();h.proc=await h.start()
 const b=browser();await b.open(h.proc);await wait(30);await h.run()
 assert.deepEqual(h.net.titles(),['Cleaning ended','Cleaning ended'])
 const files=()=>fs.readdirSync(disk).map(f=>fs.readFileSync(path.join(disk,f),'latin1')).join()
 assert.ok(!files().includes('googleapis'))
 const before=fs.readdirSync(disk).length;h.time+=1000;assert.equal((await b.call(h.proc,{op:'erase',confirm:true})).erased,true);assert.ok(fs.readdirSync(disk).length<before)
 h.time+=1000;const c=browser();await c.open(h.proc);await wait(30);assert.equal((await c.call(h.proc,{op:'notices',do:'state',endpoint:a.push.endpoint})).on,false)
})
test('room names only leave for the device that allowed them',async t=>{
 const h=await home(t),a=await h.device('named',{names:true});await h.device('plain')
 h.proc.draw([square('1'),square('2',2000)]);await a.read(h.proc);await a.name(h.proc,'1',['Den'])
 await h.see('idle','charging');await h.see('clean','not charging',80,{ids:'1,2'});await h.see('idle','charging')
 const by=Object.fromEntries(h.net.log.map(n=>[n.to,n.body]))
 assert.match(by.named,/Rooms in the job: Den, Room 2\.$/);assert.equal(by.plain,'The Cube is idle on its dock. Battery 80%.')
 assert.equal((await a.state()).names,true);await a.on(h.proc,{names:'yes'});assert.equal((await a.state()).names,false)
})
test('no reading is added unless the operator allows the two extra ones',async t=>{
 const count=async options=>{
  const h=await home(t,{options})
  if(options.notices===null)await browser().open(h.proc);else await h.device('phone')
  cloud.data.getError={code:[105]};cloud.data.getLifeSpan=[{type:'brush',left:3,total:100}];cloud.sent.length=0
  await h.run();await h.run();await h.see('clean');for(let i=0;i<4;i++)await h.see('error')
  const sent=Object.fromEntries(['getError','getLifeSpan','getBattery','getChargeState'].map(n=>[n,cloud.sent.filter(x=>x===n).length]))
  assert.deepEqual(cloud.writes(),[]);await h.proc.stop();return {sent,log:h.net.log.map(n=>n.title)}
 }
 const off=await count({notices:null}),on=await count({})
 assert.deepEqual(on.sent,off.sent);assert.equal(on.sent.getError,0);assert.equal(on.sent.getLifeSpan,0)
 assert.deepEqual(on.log,['Cleaning ended','Cleaning ended','The Cube needs help'])
 const h=await home(t),more=await (async()=>{
  const net=h.net;await h.proc.stop();h.proc=await h.start({options:{notices:{send:net.send,extraReads:true}}});await h.device('phone')
  cloud.data.getError={code:[105]};cloud.data.getLifeSpan=[{type:'brush',left:3,total:100}];cloud.sent.length=0
  await h.run();await h.run();await h.see('clean');for(let i=0;i<4;i++)await h.see('error')
  return {errors:cloud.sent.filter(x=>x==='getError').length,parts:cloud.sent.filter(x=>x==='getLifeSpan').length,log:net.titles().sort()}
 })()
 assert.deepEqual(more,{errors:1,parts:1,log:['Cleaning ended','Cleaning ended','Main brush: 3% left','The Cube is stuck']})
})
test('a start from Sweep that did not work, and part life from Checks',async t=>{
 const h=await home(t,{options:{testEmail:'owner@example.invalid',enableRemote:true}}),a=await h.device('phone')
 await h.see('idle','charging')
 const start=async()=>{const {ticket}=await a.read(h.proc);const r=await a.call(h.proc,{op:'control',action:'Start',ticket});assert.equal(r.ack,true,JSON.stringify(r));await wait(950)}
 await start();await h.see('idle','charging');await h.see('idle','charging')
 assert.deepEqual(h.net.titles(),['Cleaning did not start'])
 await start();await h.see('clean');assert.equal(h.net.log.length,1)
 // The owner presses Stop. They know that it ended.
 assert.equal((await a.call(h.proc,{op:'control',action:'Stop'})).ack,true);await h.see('idle','charging');await h.see('idle','charging')
 assert.equal(h.net.log.length,1)
 cloud.data.getLifeSpan=[{type:'sideBrush',left:2,total:100},{type:'unitCare',left:0,total:100}]
 for(let n=0;n<2;n++){assert.equal((await a.call(h.proc,{op:'diagnostics',batch:10})).status,200);await wait(40)}
 assert.deepEqual(h.net.titles().slice(1),['Side brush: 2% left'])
})
test('wrong input and strangers get nothing',async t=>{
 const h=await home(t),a=await h.device('phone'),b=browser()
 for(const subscription of [undefined,null,'x',{},{...a.push,endpoint:'https://evil.example/x'},{...a.push,endpoint:'http://127.0.0.1/x'},{...a.push,keys:{p256dh:'A'.repeat(87),auth:a.push.keys.auth}}])assert.equal((await a.call(h.proc,{op:'notices',do:'on',subscription})).status,400)
 for(const what of [undefined,'','constructor',{}])assert.equal((await a.call(h.proc,{op:'notices',do:what})).status,400)
 assert.equal((await b.call(h.proc,{op:'notices',do:'state'})).status,401)
 assert.equal((await a.call(h.proc,{op:'notices',do:'state',binding:'other'})).status,401)
 let last;for(let i=0;i<70;i++)last=await a.call(h.proc,{op:'notices',do:'state'});assert.equal(last.status,429)
})

/* ---- Switch, files and page ---- */
const names=['web-push.cjs','notice-rules.cjs','notice-files.cjs','notices.cjs','notice-worker.js','web-notices.html']
async function site(t,options={},edgeOn=false,aliases=[]){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'notice-site-')),origin='https://'+host
 const app=create({origin,dir,key,aliases,...options}),listen=s=>new Promise(ok=>s.listen(0,'127.0.0.1',ok))
 await listen(app);const edge=proxy(host,app.address().port,'floor.example.org',edgeOn);await listen(edge)
 t.after(()=>{edge.close();app.close();fs.rmSync(dir,{recursive:true,force:true})})
 return (url,{method='GET',direct=false,headers={}}={})=>new Promise((ok,no)=>{
  const q=http.request({host:'127.0.0.1',port:(direct?app:edge).address().port,path:url,method,headers:{host,'x-forwarded-proto':'https',...headers}},r=>{let body='';r.setEncoding('latin1');r.on('data',x=>body+=x);r.on('end',()=>ok({status:r.statusCode,headers:r.headers,body}))})
  q.on('error',no);q.end()
 })
}
// Verify the server's build label over the entire delivered page before
// comparing the generated template, with and without the opt-in controls.
function unmarked(r){
 const text=Buffer.from(r.body,'latin1').toString()
 const [,label]=/const pageBuild='([0-9a-f]{12})'/.exec(text)
 const template=text.replace("const pageBuild='"+label+"'","const pageBuild='SWEEP_BUILD'")
 assert.equal(hash('page',template).slice(0,12),label)
 return template
}
const old="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; worker-src blob:; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
const added=['/notice-worker.js','/sweep.webmanifest']
test('off is the default, and then nothing about notices is there',async t=>{
 assert.equal(switched({}),null);assert.equal(switched({SWEEP_NOTICES:'0'}),null);assert.equal(switched({SWEEP_NOTICES:'true',SWEEP_NOTICE_READS:'1'}),null)
 assert.deepEqual(switched({SWEEP_NOTICES:'1'}),{extraReads:false});assert.deepEqual(switched({SWEEP_NOTICES:'1',SWEEP_NOTICE_READS:'1'}),{extraReads:true})
 const get=await site(t),r=await get('/')
 assert.equal(unmarked(r),require('./web-page.cjs').page(),'the page is the same as before')
 assert.equal(r.headers['content-security-policy'],old);assert.doesNotMatch(r.body,/notice-worker|webmanifest|Turn on notices|serviceWorker/)
 for(const url of added){assert.equal((await get(url)).status,404);assert.equal((await get(url,{direct:true})).status,403)}
 assert.doesNotMatch((await get('/privacy')).body,/<strong>Notices/)
 const h=await home(t,{options:{notices:null}}),b=browser();await b.open(h.proc)
 for(const what of ['state','on','off','test'])assert.deepEqual(await b.call(h.proc,{op:'notices',do:what}),{status:400})
 await h.run();assert.deepEqual(h.rows(),[]);assert.deepEqual(h.net.log,[])
})
test('on: the content policy gains two exact addresses and nothing else',async t=>{
 const custom='https://floor.example.org',get=await site(t,{notices:true},true,[custom]),r=await get('/'),at=f=>'https://'+host+f+' '+custom+f
 assert.equal(r.headers['content-security-policy'],old.replace('worker-src blob:','worker-src blob: '+at('/notice-worker.js')+'; manifest-src '+at('/sweep.webmanifest')))
 for(const url of ['/privacy','/support'])assert.doesNotMatch((await get(url)).headers['content-security-policy'],/worker|manifest|script|connect/)
 assert.match((await get('/privacy')).body,/<strong>Notices/)
 assert.throws(()=>require('./notice-files.cjs').policy("default-src 'self'",['https://a.b']),/policy/)
 // The page is otherwise what it was.
 const body=unmarked(r),plain=require('./web-page.cjs').page({notices:true}),end=plain.lastIndexOf('</html>'),start=plain.indexOf('<title>')
 assert.ok(body.startsWith(plain.slice(0,start)));assert.ok(body.includes(plain.slice(start,end)));assert.equal(body.split('</html>').length,2)
 assert.doesNotMatch(body,/\/\*(SLEEPS|READS)\*\//)
})
test('the two files are public, uncached and need the exact address',async t=>{
 const get=await site(t,{notices:true},true)
 for(const direct of [false,true])for(const [i,type] of ['text/javascript; charset=utf-8','application/manifest+json'].entries()){
  const r=await get(added[i],{direct,headers:{cookie:'__Host-sweep='+'a'.repeat(64)}})
  assert.equal(r.status,200);assert.equal(r.headers['content-type'],type);assert.match(r.headers['cache-control'],/no-store/);assert.equal(r.headers['set-cookie'],undefined)
  assert.equal(r.headers['content-security-policy'],"default-src 'none'; frame-ancestors 'none'")
  assert.equal((await get(added[i],{direct,method:'HEAD'})).body,'')
  for(const [url,o] of [[added[i],{method:'POST'}],[added[i]+'?x=1',{}],[added[i]+'/x',{}]])assert.equal((await get(url,{direct,...o})).status,direct?403:404)
  assert.equal((await get(added[i],{direct,headers:{host:'other.example.org'}})).status,403);assert.equal((await get(added[i],{direct,headers:{'x-forwarded-proto':'http'}})).status,403)
 }
 const manifest=JSON.parse((await get(added[1])).body);assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/');assert.equal(manifest.scope,'/')
 assert.ok(manifest.icons.every(i=>i.src.startsWith('data:image/png;base64,')));assert.equal(Buffer.from(manifest.icons[0].src.split(',')[1],'base64').readUInt32BE(16),192)
})
test('the service worker only shows notices: no fetch handler, cache or request',async()=>{
 const code=root('notice-worker.js'),on={},shown=[],opened=[]
 assert.doesNotMatch(code.replace(/^\s*\/\/.*$/gm,''),/caches|fetch|importScripts|indexedDB|XMLHttp/)
 let windows=[]
 const self={addEventListener:(k,f)=>on[k]=f,registration:{showNotification:async(...a)=>shown.push(a)},clients:{matchAll:async()=>windows,openWindow:async u=>opened.push(u)}}
 new Function('self',code)(self)
 assert.deepEqual(Object.keys(on).sort(),['notificationclick','push'])
 const push=async data=>{let p;on.push({data,waitUntil:x=>p=x});await p}
 await push({json:()=>({title:'T',body:'B',tag:'x'})});await push({json(){throw Error()}});await push(null)
 assert.deepEqual(shown,[['T',{body:'B',tag:'x'}],['Sweep',{body:'Open Sweep to see your Cube.',tag:'sweep'}],['Sweep',{body:'Open Sweep to see your Cube.',tag:'sweep'}]])
 const click=async()=>{let p,closed;on.notificationclick({notification:{close(){closed=true}},waitUntil:x=>p=x});await p;assert.ok(closed)}
 await click();assert.deepEqual(opened,['/']);let focused=0;windows=[{focus:()=>focused++}];await click();assert.equal(focused,1);assert.equal(opened.length,1)
})
test('the new files ship in the container and the key label is documented',()=>{
 const copy=root('Dockerfile').match(/^COPY .*hosted\.cjs.*$/m)[0].split(' '),kept=root('.dockerignore').split(/\r?\n/)
 for(const f of names){assert.ok(copy.includes(f),f);assert.ok(kept.includes('!'+f),f)}
 assert.ok(!copy.includes('notice-fixture.cjs'));assert.ok(root('HOSTING.md').includes(require('./web-push.cjs').vapidLabel))
})
