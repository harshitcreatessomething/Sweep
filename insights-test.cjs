'use strict'
process.env.TZ='America/Toronto'
const test=require('node:test'),assert=require('node:assert/strict')
const rules=require('./insights.cjs')
// Local time. Months count from 1 here.
const at=(month,day,hour=10,year=2026)=>new Date(year,month-1,day,hour).getTime()
const run=(time,rooms=['1'],more={})=>({at:time,seconds:600,area:10,rooms,partial:false,observed:false,...more})

test('days follow the calendar across both clock changes',()=>{
 // Clocks go forward on 8 March 2026 and back on 1 November.
 assert.equal(at(3,9,0)-at(3,8,0),23*3600000)
 assert.equal(at(11,2,0)-at(11,1,0),25*3600000)
 assert.equal(rules.daysSince(at(3,7,23),at(3,9,0)),2)
 assert.equal(rules.daysSince(at(10,31,0),at(11,2,23)),2)
 assert.equal(rules.daysSince(at(12,31,23,2025),at(1,1,0)),1)
 assert.equal(rules.daysSince(at(3,9),at(3,8)),0)
 assert.deepEqual([0,1,2].map(rules.ago),['today','yesterday','2 days ago'])
 // A weekly room is not due early or late because a day had 23 or 25 hours.
 for(const [a,b,c,d] of [[[2,22],[3,1],[3,8],[3,15]],[[10,18],[10,25],[11,1],[11,8]]]){
  const history=[a,b,c].map(x=>run(at(...x,23)))
  assert.equal(rules.roomRecord(history,'1',at(...d,23)).due,false)
  assert.equal(rules.roomRecord(history,'1',at(d[0],d[1]+1,0)).due,true)
 }
})

test('empty history says so and suggests nothing',()=>{
 const found=rules.today([],['1','2'],at(5,1))
 assert.deepEqual(found,{state:'empty',due:[],unseen:['1','2']})
 assert.equal(rules.lastText(rules.roomRecord([],'1',at(5,1))),'Not seen yet')
 assert.equal(rules.estimate([],[10]).state,'few')
 assert.ok(rules.weeks([],at(5,1)).every(w=>w.known&&!w.runs))
})

test('one run uses the gentle default, and an unseen room is never called due',()=>{
 const history=[run(at(5,1))]
 assert.equal(rules.today(history,['1','2'],at(5,8)).state,'none')
 const found=rules.today(history,['1','2'],at(5,9))
 assert.deepEqual([found.state,found.due.map(r=>r.id),found.unseen],['due',['1'],['2']])
 assert.equal(found.due[0].own,false)
})

test('a room keeps its own gap, counted in days of visits',()=>{
 // Visits every 2 and 4 days: the usual gap is 3. A second record on one day adds nothing.
 const history=[run(at(5,1)),run(at(5,3)),run(at(5,7)),run(at(5,7,11))]
 assert.equal(rules.roomRecord(history,'1',at(5,10)).usual,3)
 assert.equal(rules.roomRecord(history,'1',at(5,10)).due,false)
 assert.equal(rules.roomRecord(history,'1',at(5,11)).due,true)
 // One gap is not a pattern yet.
 assert.equal(rules.roomRecord([run(at(5,1)),run(at(5,2))],'1',at(5,8)).usual,7)
 // The most overdue against its own gap comes first.
 const both=[...history,run(at(4,1),['2']),run(at(4,11),['2']),run(at(4,21),['2'])]
 assert.deepEqual(rules.today(both,['2','1'],at(5,14)).due.map(r=>r.id),['1','2'])
})

test('a run without room numbers counts as whole home and says so',()=>{
 const history=[run(at(5,1)),run(at(5,6),[])]
 assert.equal(rules.lastText(rules.roomRecord(history,'1',at(5,8))),'Last run 2 days ago · whole home, rooms not reported')
 assert.equal(rules.lastText(rules.roomRecord(history,'9',at(5,6))),'Last run today · whole home, rooms not reported')
 // A named run on the same day is the clearer record, whichever came later.
 assert.equal(rules.lastText(rules.roomRecord([...history,run(at(5,6,8))],'1',at(5,6))),'Last run today')
})

test('partial runs still count as a last run, observed time never sets the rate',()=>{
 const partial=run(at(5,1),['1'],{partial:true,observed:true,seconds:30,area:40})
 assert.equal(rules.roomRecord([partial],'1',at(5,2)).days,1)
 assert.deepEqual(rules.rates([partial,run(1,['1'],{seconds:null}),run(2,['1'],{area:null}),run(3,['1'],{area:0}),run(4,['1'],{seconds:5})]),[])
 assert.equal(rules.rates([run(1,['1'],{partial:true})]).length,1)
})

test('rooms that are gone from the map are ignored',()=>{
 const history=[run(at(4,1),['99']),run(at(5,1),['1','99'])]
 const found=rules.today(history,['1'],at(5,20))
 assert.deepEqual(found.due.map(r=>r.id),['1'])
 assert.deepEqual(rules.today(history,[],at(5,20)).due,[])
 assert.equal(rules.today([run(at(4,1),['99'])],['1'],at(5,20)).state,'empty')
})

test('the time estimate needs three usable runs and a size for every room',()=>{
 const history=[run(1,['1'],{seconds:600}),run(2,['1'],{seconds:700}),run(3,['1'],{seconds:800})]
 assert.deepEqual(rules.estimate(history.slice(1),[10]),{state:'few',runs:2})
 assert.deepEqual(rules.estimate(history,[10,5]),{state:'ok',runs:3,low:16,high:19})
 assert.equal(rules.estimateText(rules.estimate(history,[10,5])),'About 16 to 19 minutes, based on 3 runs.')
 assert.equal(rules.estimate(history,[10,null]).state,'area')
 assert.equal(rules.estimate(history,[]).state,'area')
 const same=[history[0],history[0],history[0]]
 assert.equal(rules.estimateText(rules.estimate(same,[1])),'About 1 minute, based on 3 runs.')
})

test('weeks start at local midnight and survive clock changes',()=>{
 const now=at(3,11),all=rules.weeks([run(at(3,8,23)),run(at(3,9,0)),run(at(3,2,0),['1'],{seconds:null,area:null})],now,1)
 assert.equal(all.length,8)
 assert.deepEqual(all.map(w=>new Date(w.start).getDay()+':'+new Date(w.start).getHours()),Array(8).fill('1:0'))
 assert.deepEqual([all[7].runs,all[6].runs],[1,2])
 assert.equal(rules.weekText(all[6]),'2 runs · 10 min (1 without time) · 10 m² (1 without area)')
 assert.equal(rules.weekText(all[5]),'no runs seen')
 // A Sunday start moves the Sunday run into the newer week.
 assert.equal(rules.weeks([run(at(3,8,23))],now,0)[7].runs,1)
 const autumn=rules.weeks([run(at(11,1,23))],at(11,3),1)
 assert.equal(autumn[6].runs,1)
})

test('a full list leaves older weeks unknown, not empty',()=>{
 const history=Array.from({length:30},(_,i)=>run(at(5,20,i%20)))
 const all=rules.weeks(history,at(5,21),1)
 assert.deepEqual(all.map(w=>w.known),[false,false,false,false,false,false,false,true])
 assert.equal(rules.weekText(all[6]),'no record')
})

test('names are listed in plain words and care is ordered by what is left',()=>{
 assert.equal(rules.listText(['Kitchen','Hallway']),'Kitchen and Hallway')
 assert.equal(rules.listText(['A','B','C']),'A, B and C')
 assert.equal(rules.listText(['A','B','C','D','E','F']),'A, B, C and 3 more')
 const parts=rules.care({'Filter':43,'Main brush':5,'Unknown':1,'Mop pad':0})
 assert.deepEqual(parts.map(p=>[p.name,p.soon]),[['Mop pad',true],['Main brush',true],['Filter',false]])
 assert.ok(parts.every(p=>p.text&&!/http|week|month|hour/.test(p.text)))
 assert.deepEqual(rules.care(null),[])
 // Every part the Cube can report has an instruction.
 const types=['brush','sideBrush','heap','filter','roundMop','unitCare','dModule']
 for(const type of types)assert.equal(rules.care(require('./readings.cjs').parts([{type,left:1,total:2}])).length,1,type)
})

test('cleaning a spot leaves every room as due as it was',()=>{
 const now=at(6,20),old=[run(at(6,1),['1'])]
 const spot=run(at(6,20,8),[],{spot:true}),home=run(at(6,20,8),[])
 assert.equal(rules.roomRecord([...old,spot],'1',now).due,true)
 assert.equal(rules.roomRecord([spot],'2',now).last,null)
 assert.equal(rules.roomRecord([...old,home],'1',now).due,false)
 assert.equal(rules.rates([spot]).length,0)
 // It is still a run in the week summary.
 assert.equal(rules.weeks([spot],now).at(-1).runs,1)
})

test('a whole-home start that was stopped at once does not count as a run of every room',()=>{
 const now=at(6,20,12),old=run(at(6,10),['1','2'])
 for(const seconds of [null,5,179])for(const observed of [true,false]){
  const aborted=run(at(6,20),[],{seconds,observed})
  assert.deepEqual(rules.today([aborted,old],['1','2'],now).due.map(r=>r.id),['1','2'],String(seconds))
  assert.equal(rules.lastText(rules.roomRecord([aborted,old],'1',now)),'Last run 10 days ago')
 }
 // A long run counts, and so does one whose length is unknown because readings are missing.
 for(const more of [{seconds:180},{seconds:20,observed:true,partial:true},{seconds:null,partial:true}])
  assert.equal(rules.today([run(at(6,20),[],more),old],['1','2'],now).state,'none')
 // A run that names its rooms is taken at its word.
 assert.equal(rules.roomRecord([run(at(6,20),['1'],{seconds:60}),old],'1',now).days,0)
})
