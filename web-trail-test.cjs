'use strict'
const assert=require('node:assert/strict')
const test=require('node:test')
const html=require('node:fs').readFileSync(require.resolve('./web-trail.html'),'utf8')
const js=html.split('<script>')[1].split('</script>')[0]
const recent=new Function(js.slice(js.indexOf('const lifetime='),js.indexOf('const bar='))+'return recent')()
const p={x:0,y:0,time:10000}

test('trail drops stale, malformed, future and out-of-order fixes',()=>{
 for(const sample of [null,{...p,x:NaN},{...p,y:100000},{...p,time:20001},{...p,time:0},{...p,time:NaN},{...p,time:9999}]){
  assert.deepEqual(recent([p],sample,20000),[p])
 }
 assert.deepEqual(recent([],p,25000),[])
 assert.deepEqual(recent([],p,24999),[p])
})
test('trail ages out after five minutes and stationary readings refresh one dot',()=>{
 const next={...p,time:10001}
 assert.deepEqual(recent([p],next,10010),[next])
 assert.deepEqual(recent([p],null,309999),[p])
 assert.deepEqual(recent([p],null,310000),[])
 assert.deepEqual(recent([p],null,9999),[])
 let points=[]
 for(let n=0;n<120;n++)points=recent(points,{x:n,y:0,time:n},n)
 assert.equal(points.length,100)
 assert.equal(points[0].x,20)
})
test('trail clears on a floor change, saved map, remap or sign out and ignores paused samples',()=>{
 const env={main:{hidden:false},floor:{},cover:{floorVersion:1},fix:p}
 const read=new Function('env',`
 const window={},Date={now:()=>20000},note={},button={setAttribute(){}}
 let points=[],version,survey,enabled=true
 const redraw=()=>{}
 ${js.slice(js.indexOf('const lifetime='),js.indexOf('const bar='))}
 return result=>{
  const {main,floor,cover,fix}=env
  ${js.slice(js.indexOf('window.sweepTrail='),js.indexOf('// The base maps'))}
  window.sweepTrail(result)
  return points
 }`)(env)
 const clean={state:{clean:'cleaning'}}
 assert.deepEqual(read({state:{clean:'paused'}}),[])
 assert.deepEqual(read(clean),[p])
 env.cover.floorVersion=2
 env.fix={...p,x:45,time:10001}
 assert.deepEqual(read(clean),[env.fix])
 env.floor.previous=true
 assert.deepEqual(read(clean),[])
 env.floor.previous=false
 assert.deepEqual(read(clean),[env.fix])
 env.cover.waiting=true
 assert.deepEqual(read(clean),[])
 env.cover.waiting=false
 assert.deepEqual(read(clean),[env.fix])
 assert.deepEqual(read(null),[])
})
test('server samples restore after tab refresh, rejecting expired, future and malformed fixes',()=>{
 const received=new Function(js.slice(js.indexOf('const lifetime='),js.indexOf('const bar='))+'return received')()
 const fixes=[{x:1,y:1,age:299000},{x:1,y:1,age:200000},{x:1,y:1,age:190000},
  {x:2,y:2,age:195000},{x:2,y:2,age:500},null,{x:NaN,y:1,age:10},{x:3,y:3,age:-1}]
 assert.deepEqual(received(fixes,300000,301000),[{x:1,y:1,time:110000},{x:2,y:2,time:299500}])
 assert.deepEqual(received(fixes,310000,301000),[])
 assert.deepEqual(received(null,300000,301000),[])
})
