'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
const source=()=>new Function(fs.readFileSync(require.resolve('./web-zone.js'),'utf8')+';return {zonePoint,zoneBox}')()
// Same projection as studio.draw(). Coordinates in millimetres increase upwards.
const project=([x,y])=>[280+(x-1100)*.052,193-(y+500)*.052]
function transform(a,d,e,f){
 return {
  screen:([x,y])=>[x*a+e,y*d+f],
  inverse:()=>({a:1/a,b:0,c:0,d:1/d,e:-e/a,f:-f/d})
 }
}
test('screen points round-trip after letterboxing, scrolling, zoom and unequal scales',()=>{
 const {zonePoint}=source()
 for(const matrix of [transform(.48,.48,24,112),transform(2.25,2.25,-330,-70),transform(.65,2,120,-214)]){
  for(const raw of [[-2992,1208],[0,0],[3214,-1595]]){
   const actual=zonePoint(matrix,project,...matrix.screen(project(raw)))
   assert.ok(actual.every((v,i)=>Math.abs(v-raw[i])<1e-6))
  }
 }
})
test('reverse corners and fractional coordinates round inward without growing short sides',()=>{
 const {zoneBox}=source()
 const near=[-1240.3,-922.7],far=[-674.75,1610.25]
 for(const pair of [[near,far],[far,near],[[-1240.3,1610.25],[-674.75,-922.7]]]){
  assert.deepEqual(zoneBox(...pair),[-1240,-922,-675,1610])
 }
 assert.deepEqual(zoneBox([5,20],[14,40]),[5,20,14,40])
})
test('invalid or collapsed maps and empty selections never produce a usable zone',()=>{
 const {zonePoint,zoneBox}=source(),identity=transform(1,1,0,0)
 for(const matrix of [null,transform(0,1,0,0),{inverse(){throw Error()}}]){
  assert.equal(zonePoint(matrix,project,10,15),null)
 }
 for(const fn of [null,()=>[1,2],()=>[Infinity,0]]){
  assert.equal(zonePoint(identity,fn,10,15),null)
 }
 assert.equal(zonePoint(identity,project,NaN,0),null)
 for(const next of [[0,9],[1,0],[NaN,12],[12,Infinity],[.5,.8],null]){
  assert.equal(zoneBox([0,0],next),null)
 }
})

test('an acknowledged spot needs fresh, matching area coordinates',()=>{
 const result=new Function(fs.readFileSync(require.resolve('./start-result.js'),'utf8')+';return startResult')()
 const run={box:[10,20,1410,2420]}
 const state={clean:'working',dock:'not charging'}
 const pending=result(run,state)
 assert.equal(pending.done,false)
 assert.match(pending.text,/not confirmed the spot/)
 const changed=result(run,{...state,zone:[10,20,2000,3000]})
 assert.equal(changed.alert,true)
 assert.match(changed.text,/Different area/)
 const confirmed=result(run,{...state,zone:run.box})
 assert.equal(confirmed.done,true)
 assert.equal(confirmed.alert,false)
 assert.match(result({box:run.box},{...state,jobIds:['1']}).text,/Different area/)
})
