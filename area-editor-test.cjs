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
test('name swaps undo in order with divider changes without restoring stale text',()=>{
 const html=require('./web-page.cjs').page()
 const source=html.slice(html.indexOf('function cutHistory('),html.indexOf('let splitPlan,cutSteps'))
 const actions=html.slice(html.indexOf('function swapNames('),html.indexOf("for(const k of ['one','x','y'])$(k).onclick"))
 const fields={first:{value:'Study'},second:{value:'Hall'},swapNames:{},swapNotice:{},undoCut:{},redoCut:{}}
 const cuts=[]
 const history=new Function('$','applyCut',source+`
 const axis='y',selected=true,saving=false,drag=null,draw=()=>{}
 const cutSteps=cutHistory({direction:axis,position:30})
 `+actions+';return cutSteps')(id=>fields[id],step=>cuts.push(step.position))
 fields.swapNames.onclick()
 assert.equal(fields.first.value,'Hall')
 assert.equal(history.undoSwap,true)
 fields.second.value='Kitchen'
 history.record({direction:'y',position:35})
 fields.undoCut.onclick()
 assert.deepEqual(cuts,[30])
 assert.equal(fields.first.value,'Hall')
 fields.undoCut.onclick()
 assert.equal(fields.first.value,'Kitchen')
 assert.equal(fields.second.value,'Hall')
 assert.equal(history.redoSwap,true)
 fields.redoCut.onclick()
 assert.equal(fields.second.value,'Kitchen')
 fields.swapNames.onclick()
 assert.equal(history.canRedo,false)
 assert.equal(fields.first.value,'Kitchen')
 assert.equal(history.undoSwap,true)
})
test('drag positions snap to the nearest connected split, including top-origin and ties',()=>{
 const html=require('./web-page.cjs').page()
 const source=html.slice(html.indexOf('function area('),html.indexOf('function draft('))
 const {splitOptions,snapPosition}=new Function('splitRoom',source+';return {splitOptions,snapPosition}')(splitRoom)
 const {stops}=splitOptions(room)
 assert.equal(snapPosition(stops.y,50,80),71)
 assert.equal(snapPosition(stops.y,79,71),79)
 assert.equal(snapPosition([24,26],25,26),26)
 assert.equal(snapPosition([26,24],25,24),24)
 for(const axis of ['x','y']){
  for(let p=10;p<=90;p++){
   const snapped=snapPosition(stops[axis],p,stops[axis][0])
   assert.ok(splitRoom(room,axis,axis==='x'?snapped:100-snapped))
   assert.equal(Math.abs(snapped-p),Math.min(...stops[axis].map(v=>Math.abs(v-p))))
  }
 }
})
