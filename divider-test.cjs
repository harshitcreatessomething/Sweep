'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const html=require('./web-page.cjs').page()
const geometry=html.slice(html.indexOf('function area('),html.indexOf('function draft('))
const {dividerPercent,balancedSplit}=vm.runInNewContext(geometry+'\n;({dividerPercent,balancedSplit})',{splitRoom:require('./model.cjs').splitRoom})
test('screen percentages round-trip existing top and left edits without changing storage',()=>{
 for(let p=10;p<=90;p++){
  assert.equal(dividerPercent('x',p),p)
  assert.equal(dividerPercent('y',p),100-p)
  assert.equal(dividerPercent('y',dividerPercent('y',p)),p)
 }
})
test('balanced cuts use area instead of the middle of the bounding box',()=>{
 const l=[[0,0],[4000,0],[4000,2400],[2400,2400],[2400,4000],[0,4000],[0,0]]
 assert.equal(balancedSplit(l,'x'),42)
 assert.equal(balancedSplit(l,'y'),42)
})
test('disconnected and collinear cuts are skipped, and impossible directions return null',()=>{
 const u=h=>[[0,0],[4000,0],[4000,4000],[2800,4000],[2800,h],[1200,h],[1200,4000],[0,4000],[0,0]]
 assert.equal(balancedSplit(u(1200),'y'),29)
 assert.equal(balancedSplit(u(1200),'x'),50)
 assert.equal(balancedSplit(u(200),'y'),null)
})
