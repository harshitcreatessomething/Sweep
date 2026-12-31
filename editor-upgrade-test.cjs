'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {splitRoom}=require('./model.cjs')
const html=require('./web-page.cjs').page()
const source=html.slice(html.indexOf('function area('),html.indexOf('function draft('))
const {splitOptions,cutHistory,area}=new Function('splitRoom',source+';return {splitOptions,cutHistory,area}')(splitRoom)
const box=(x,y)=>[[0,0],[x,0],[x,y],[0,y],[0,0]]
test('balanced preview prefers the shorter cut when both axes split evenly',()=>{
 for(const [points,direction] of [[box(6000,2000),'x'],[box(2000,6000),'y']]){
  const before=structuredClone(points)
  const choice=splitOptions(points).best
  assert.equal(choice.direction,direction)
  assert.equal(choice.length,2000)
  assert.deepEqual(choice.sizes,[6,6])
  assert.equal(choice.position,50)
  assert.deepEqual(points,before)
 }
})
test('preview skips disconnected cuts and reports top area before bottom area',()=>{
 const u=[[0,0],[4000,0],[4000,4000],[2800,4000],[2800,200],[1200,200],[1200,4000],[0,4000],[0,0]]
 assert.equal(splitOptions(u).y,null)
 assert.equal(splitOptions(u).best.direction,'x')
 const tall=[[0,0],[2000,0],[2000,3600],[1200,3600],[1200,6000],[0,6000],[0,0]]
 const best=splitOptions(tall).best
 assert.equal(best.direction,'y')
 assert.deepEqual(best.sizes,splitRoom(tall,'y',100-best.position).map(area).reverse())
 assert.equal(best.sizes[0]+best.sizes[1],area(tall))
 assert.equal(splitOptions(box(0,2000)).best,null)
})
test('draft divider history skips duplicates, forks on a new choice and is bounded',()=>{
 const a={direction:'',position:50},b={direction:'y',position:60},c={direction:'x',position:40}
 const steps=cutHistory(a)
 assert.equal(steps.canUndo,false)
 steps.record(b);steps.record({...b})
 assert.deepEqual(steps.move(-1),a)
 assert.equal(steps.canRedo,true)
 assert.deepEqual(steps.move(1),b)
 steps.move(-1);steps.record(c)
 assert.equal(steps.canRedo,false)
 assert.deepEqual(steps.move(1),c)
 for(let n=10;n<=90;n++)steps.record({direction:'x',position:n})
 for(let n=0;n<40;n++)steps.move(-1)
 assert.equal(steps.canUndo,false)
 assert.equal(steps.move(-1).position,50)
})
