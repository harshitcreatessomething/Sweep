'use strict'
// The rules alone: time zones, clock changes, claims, quiet hours, pause and skip.
const {test}=require('node:test'),assert=require('node:assert/strict')
const R=require('./schedule.cjs')
const minute=60000,hour=60*minute,day=24*hour,zone='America/Toronto'
const at=text=>Date.parse(text)
const every=[0,1,2,3,4,5,6]
const item=(extra={})=>({id:'a',days:every,time:'10:00',rooms:null,due:false,robot:'r',cube:'c',floor:'f',since:0,claimed:0,skip:null,run:null,last:null,cred:{n:0,nonce:'x',until:Infinity},...extra})
const plan=(items,extra={})=>({...R.blank('me'),zone,items,...extra})
const cube=c=>({cubes:{c:{cancel:0,stopAt:0,attempt:null,...c}}})
const iso=list=>list.map(t=>new Date(t).toISOString().slice(0,16))
test('a daily time keeps its wall clock across both clock changes',()=>{
 assert.deepEqual(iso(R.slots(item(),zone,at('2027-03-13T00:00Z'),at('2027-03-16T00:00Z'))),['2027-03-13T15:00','2027-03-14T14:00','2027-03-15T14:00'])
 assert.deepEqual(iso(R.slots(item(),zone,at('2026-10-31T00:00Z'),at('2026-11-03T00:00Z'))),['2026-10-31T14:00','2026-11-01T15:00','2026-11-02T15:00'])
})
test('a time that happens twice runs once, and a time that is left out runs an hour later',()=>{
 // 01:30 comes at 05:30Z and again at 06:30Z on 1 November 2026.
 assert.deepEqual(iso(R.slots(item({time:'01:30'}),zone,at('2026-11-01T00:00Z'),at('2026-11-02T00:00Z'))),['2026-11-01T05:30'])
 // 02:30 does not exist on 14 March 2027.
 const [t]=R.slots(item({time:'02:30'}),zone,at('2027-03-14T00:00Z'),at('2027-03-15T00:00Z'))
 assert.equal(new Date(t).toISOString().slice(0,16),'2027-03-14T07:30');assert.deepEqual([R.wall(t,zone).h,R.wall(t,zone).i],[3,30])
 for(const [z,date,time,want] of [['Australia/Lord_Howe','2026-10-04','02:15','2026-10-03T15:45'],['Asia/Kolkata','2026-06-01','06:30','2026-06-01T01:00'],['Pacific/Kiritimati','2026-06-01','00:10','2026-05-31T10:10']]){
  const [y,m,d]=date.split('-').map(Number),[h,i]=time.split(':').map(Number)
  assert.equal(new Date(R.instant(z,y,m,d,h,i)).toISOString().slice(0,16),want,z)
 }
})
test('the autumn hour is claimed once, whichever pass the server sees',()=>{
 const first=at('2026-11-01T05:30Z'),p=plan([item({time:'01:30',since:first-day/2})])
 const one=R.settle(p,first+1000,'one')
 assert.equal(one.job.id,'a')
 one.plan.items[0].run=null
 for(const later of [hour,hour+1000,2*hour])assert.equal(R.settle(one.plan,first+later,'two').job,null)
})
test('days of the week follow the owner, not UTC',()=>{
 // Monday 22:00 in Toronto is Tuesday in UTC.
 assert.deepEqual(iso(R.slots(item({days:[1],time:'22:00'}),zone,at('2026-12-27T00:00Z'),at('2027-01-03T00:00Z'))),['2026-12-29T03:00'])
})
test('one job per due time, never early, never late, never after the clock went back',()=>{
 const due=at('2026-12-30T15:00Z'),p=plan([item({since:due-hour})])
 assert.equal(R.settle(p,due-1,'x').changed,false)
 const now=R.settle(p,due,'x')
 assert.deepEqual(now.job.run,{id:'x',slot:due,at:due,phase:'checking',cancel:'0.0'})
 // Claimed: the same time never returns, also not after the clock was set back.
 for(const t of [due,due+minute,due-hour,due+9*minute,due-3*day])assert.equal(R.settle(now.plan,t,'y').job,null)
 assert.ok(R.settle(p,due+R.grace,'x').job)
 const late=R.settle(p,due+R.grace+1,'x')
 assert.equal(late.job,null);assert.equal(late.plan.items[0].last.kind,'missed')
 assert.equal(late.plan.items[0].claimed,due)
 // A long sleep reports the latest miss once and does not catch up.
 const week=R.settle(p,due+3*day+hour,'x')
 assert.equal(week.job,null);assert.equal(week.plan.items[0].last.slot,due+3*day)
 assert.equal(R.settle(week.plan,due+3*day+2*hour,'x').changed,false)
})
test('two schedules at one time or close together give one start',()=>{
 const due=at('2026-12-30T15:00Z'),since=due-hour
 const both=R.settle(plan([item({since}),item({id:'b',since})]),due,'x')
 assert.equal(both.job.id,'a');assert.match(both.plan.items[1].last.text,/Another schedule/)
 const next=R.settle(plan([item({since:due,claimed:due}),item({id:'b',time:'10:05',since})],cube({attempt:{at:due,by:'schedule',id:'x'}})),due+5*minute,'x')
 assert.equal(next.job,null);assert.match(next.plan.items[1].last.text,/Another schedule/)
})
test('a claim that nobody finished is reported, and only a sent one as unclear',()=>{
 const due=at('2026-12-30T15:00Z')
 for(const [phase,kind,text] of [['checking','skipped',/Nothing was sent/],['sending','unclear',/may be cleaning/]]){
  const p=plan([item({since:due-hour,claimed:due,run:{id:'x',slot:due,at:due,phase}})])
  assert.equal(R.settle(p,due+2*minute,'y').changed,false)
  const r=R.settle(p,due+4*minute,'y')
  assert.equal(r.job,null);assert.equal(r.plan.items[0].run,null);assert.equal(r.plan.items[0].last.kind,kind);assert.match(r.plan.items[0].last.text,text)
 }
})
test('Stop holds due times just before it and for six hours after it',()=>{
 const due=at('2026-12-30T15:00Z')
 for(const [stop,held] of [[due+minute,true],[due-1,true],[due-6*hour+1,true],[due-6*hour,false]]){
  const r=R.settle(plan([item({since:due-day/2})],cube({stopAt:stop})),due+2*minute,'x')
  assert.equal(!r.job,held);if(held)assert.match(r.plan.items[0].last.text,/Stop/)
 }
 assert.equal(R.next(plan([item({since:due-day/2})],cube({stopAt:due-minute})),item({since:due-day/2}),due-1000),due+day)
})
test('an attempt on the same Cube counts whoever made it and whatever happened to its schedule',()=>{
 const due=at('2026-12-30T15:00Z'),since=due-hour
 for(const [by,ago,text] of [['hand',24999,/Another start/],['hand',25000,null],['schedule',10*minute-1,/Another schedule/],['schedule',10*minute,null]]){
  const r=R.settle(plan([item({since})],cube({attempt:{at:due-ago,by,id:'gone'}})),due,'x')
  assert.equal(!r.job,!!text,by+ago);if(text)assert.match(r.plan.items[0].last.text,text)
  assert.ok(R.settle(plan([item({since,cube:'another'})],cube({attempt:{at:due-ago,by,id:'gone'}})),due,'x').job)
 }
})
test('a room schedule does not run while the server allows no room runs',()=>{
 const due=at('2026-12-30T15:00Z'),r=R.settle(plan([item({since:due-hour,rooms:['1']})]),due,'x',{roomRuns:false})
 assert.equal(r.job,null);assert.match(r.plan.items[0].last.text,/switched off on this server/)
 const [seen]=R.view(plan([item({since:due-hour,rooms:['1'],cred:{until:due+9*day}})]),due-minute,{roomRuns:false}).items
 assert.equal(seen.next,null);assert.equal(seen.roomsOff,true)
})
test('the preview has the same ends as the start: the last moment of grace, not the expiry',()=>{
 const due=at('2026-12-30T15:00Z'),one=item({since:due-hour,cred:{n:0,until:due}})
 assert.equal(R.next(plan([one]),one,due-1000),null);assert.equal(R.settle(plan([one]),due,'x').job,null)
 const long=item({since:due-hour,cred:{n:0,until:due+3*day}})
 assert.equal(R.next(plan([long]),long,due+R.grace),due);assert.ok(R.settle(plan([long]),due+R.grace,'x').job)
 assert.equal(R.next(plan([long]),long,due+R.grace+1),due+day);assert.equal(R.settle(plan([long]),due+R.grace+1,'x').job,null)
})
test('quiet hours can span midnight and also bind a start that comes late',()=>{
 const quiet={from:'22:00',to:'07:00'}
 for(const [time,inside] of [['21:59',false],['22:00',true],['23:30',true],['00:10',true],['06:59',true],['07:00',false]]){
  assert.equal(R.quietAt(quiet,time),inside)
  const one=item({time,since:at('2026-12-29T12:00Z')}),p=plan([one],{quiet}),slot=R.slots(one,zone,one.since,one.since+day)[0]
  assert.equal(!R.settle(p,slot,'x').job,inside,time)
  assert.equal(R.next(plan([one],{quiet}),{...one,cred:{until:one.since+9*day}},one.since)===null,inside)
 }
 const edge=item({time:'21:59',since:at('2026-12-29T12:00Z')}),slot=R.slots(edge,zone,edge.since,edge.since+day)[0]
 const r=R.settle(plan([edge],{quiet}),slot+2*minute,'x')
 assert.equal(r.job,null);assert.match(r.plan.items[0].last.text,/quiet/)
})
test('a pause ends at midnight of its date, and lifting it does not start an older time',()=>{
 const one=item({since:at('2026-12-29T00:00Z'),cred:{until:at('2027-02-01T00:00Z')}}),p=plan([one],{pause:'2027-01-02'})
 assert.equal(new Date(R.next(p,one,at('2026-12-29T00:00Z'))).toISOString(),'2027-01-02T15:00:00.000Z')
 const due=at('2026-12-30T15:00Z'),r=R.settle(p,due,'x')
 assert.equal(r.job,null);assert.equal(r.plan.items[0].last,null)
 const lifted=structuredClone(p);lifted.pause=null;R.touch(lifted,lifted.items[0],due+minute)
 assert.equal(R.settle(lifted,due+2*minute,'x').job,null)
 assert.throws(()=>R.pauseDate('2026-12-30',zone,due),/after today/)
 assert.throws(()=>R.pauseDate('2027-02-30',zone,due),/Choose a date/)
})
test('skip next leaves out one run only',()=>{
 const due=at('2026-12-30T15:00Z'),one=item({since:due-hour,skip:due,cred:{until:due+9*day}}),p=plan([one])
 assert.equal(R.next(p,one,due-minute),due+day)
 const r=R.settle(p,due,'x')
 assert.equal(r.job,null);assert.match(r.plan.items[0].last.text,/asked to skip/);assert.equal(r.plan.items[0].skip,null)
 assert.ok(R.settle(r.plan,due+day,'x').job)
})
test('an expired sign-in switches its schedule off, and wakes the server to remove it',()=>{
 const due=at('2026-12-30T15:00Z'),one=item({since:due-hour,cred:{n:4,until:due-minute}})
 assert.equal(R.wakeAt(plan([one]),due-hour),due-minute)
 const r=R.settle(plan([one]),due,'x')
 assert.equal(r.job,null);assert.deepEqual(r.expired,[4]);assert.equal(r.plan.items[0].cred,null);assert.match(r.plan.items[0].last.text,/expired/)
 assert.equal(R.wakeAt(r.plan,due),null)
})
test('only plain, complete requests are accepted',()=>{
 const rooms=['1','2'],ok={days:[1],time:'10:00',rooms:['2']}
 assert.deepEqual(R.shape({...ok,extra:1},rooms),{days:[1],time:'10:00',rooms:['2'],due:false})
 for(const bad of [{days:[]},{days:[1,1]},{days:[7]},{days:['1']},{time:'24:00'},{time:'9:00'},{time:null},{rooms:[]},{rooms:['3']},{rooms:[1]},{rooms:['1','1']},{rooms:'1'}])assert.throws(()=>R.shape({...ok,...bad},rooms),e=>!!e.userMessage)
 for(const z of ['America/Toronto','UTC','Etc/GMT+5','America/Argentina/Buenos_Aires'])assert.ok(R.validZone(z),z)
 for(const z of ['Nowhere/City','',null,'../etc','A'.repeat(70)])assert.ok(!R.validZone(z),String(z))
 for(const q of [{from:'22:00',to:'22:00'},{from:'x',to:'07:00'},{}])assert.throws(()=>R.quietHours(q))
})
test('a browser never sees the robot key, the floor or the stored sign-in',()=>{
 const text=JSON.stringify(R.view(plan([item({robot:'SECRETROBOT',floor:'SECRETFLOOR',cred:{n:3,nonce:'SECRETNONCE',until:9e15},run:{id:'SECRETRUN',slot:1,at:1,phase:'checking'}})]),1000,{alias:'SECRETROBOT',signature:'other'}))
 assert.doesNotMatch(text,/SECRET/);assert.match(text,/"changed":true/)
})
test('every sentence of the schedules exists in all languages, with its numbers in place',()=>{
 const table=require('./ios/Sweep.swiftpm/SweepText.json'),{words}=require('./schedule-words.cjs'),all=words()
 assert.ok(all.length>140)
 for(const key of all){
  assert.equal(table[key]?.length,5,key)
  for(const text of table[key]){assert.ok(text.trim(),key);assert.deepEqual((text.match(/\{\d\}/g)||[]).sort(),(key.match(/\{\d\}/g)||[]).sort(),text)}
 }
})
test('a page without schedules carries none of their texts, and loses no other text',()=>{
 const table=require('./ios/Sweep.swiftpm/SweepText.json'),{page}=require('./web-page.cjs'),{words}=require('./schedule-words.cjs')
 const rows=html=>new Set(Object.keys(table).filter(key=>html.includes(JSON.stringify(key).replaceAll('<','\\u003c')+':[')))
 const off=rows(page()),on=rows(page({schedules:true})),gone=[...on].filter(key=>!off.has(key)),all=new Set(words())
 assert.ok(gone.length>140,String(gone.length))
 // Only sentences that the schedules themselves show may be left out.
 assert.deepEqual(gone.filter(key=>!all.has(key)),[])
 for(const key of ['Stop','On','Off','Sign in again.','Weekly reminder','Clean all'])assert.ok(off.has(key),key)
 assert.deepEqual([...off].filter(key=>/schedule/i.test(key)),[])
})
