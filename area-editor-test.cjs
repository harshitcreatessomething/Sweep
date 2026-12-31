'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {splitRoom}=require('./model.cjs')
const room=[[0,0],[4000,0],[4000,4000],[2800,4000],[2800,1200],[1200,1200],[1200,4000],[0,4000],[0,0]]
for(const view of ['studio','web-page']){
 const html=require('./'+view+'.cjs').page()
 const source=html.slice(html.indexOf('function area('),html.indexOf('function draft('))
 const {areaTarget,balancedSplit,dividerPercent,area}=new Function('splitRoom',source+';return {areaTarget,balancedSplit,dividerPercent,area}')(splitRoom)
 test(view+' accepts comma decimals and rejects invalid or impossible areas',()=>{
  assert.match(html,/id="targetArea" inputmode="decimal"/)
  assert.equal(areaTarget(' 1,25 ',4),1.25)
  assert.equal(areaTarget('.25',4),0.25)
  for(const val of ['','a','5.1','4','0','-2','1e0','1.2.3','Infinity'])assert.equal(areaTarget(val,4),null)
 })
 test(view+' targets left and top in screen order, avoiding disconnected cuts',()=>{
  const before=structuredClone(room)
  assert.equal(balancedSplit(room,'x',3.2),20)
  assert.equal(dividerPercent('y',balancedSplit(room,'y',1)),71)
  assert.equal(balancedSplit(room,'y',8.32),20)
  assert.equal(balancedSplit(room.map(([x,y])=>[x,y===1200?50:y]),'y',4),null)
  for(const dir of ['x','y']){
   const sizes=Array.from({length:81},(_,i)=>splitRoom(room,dir,i+10)?.[dir==='x'?0:1]).map(poly=>poly?area(poly):Infinity)
   for(let i=1;i<46;i++){
    const target=i/4,percent=balancedSplit(room,dir,target)
    assert.equal(Math.abs(sizes[percent-10]-target),Math.min(...sizes.map(n=>Math.abs(n-target))))
   }
  }
  assert.deepEqual(room,before)
 })
}
