'use strict'
// Loopback fixture for upgrade_rehearsal.py. Each build loads its own production
// modules, edge and recorder. Only the simulated account, Cube and D1 are shared.
const assert=require('node:assert/strict'),path=require('node:path')
const readline=require('node:readline'),{createRequire}=require('node:module')
const old=createRequire(path.join(process.argv[2],'package.json'))
const current=require('../archive-fixture.cjs')
require.cache[old.resolve('./map-mock.cjs')]=require.cache[require.resolve('../map-mock.cjs')]
const live=old('./archive-fixture.cjs')
const {square,cloud,unpack,id}=current
assert.equal(live.cloud,cloud)
assert.notEqual(old('./hosted.cjs'),require('../hosted.cjs'))
const rooms=[square('1'),square('2',2000),square('3',4000)]
const cleanups=[],t={after:fn=>cleanups.push(fn)}
async function run(){
 const net=await current.d1(t)
 const archive=()=>old('./cloud-store.cjs').storage({
  SWEEP_ARCHIVE_URL:'https://mock.example.workers.dev',SWEEP_ARCHIVE_TOKEN:'f'.repeat(64)
 },net.send)
 let proc,build,walk=0
 async function step({op,version,backup}){
  if(op==='start'){
   if(proc){await proc.server.sync();await proc.stop()}
   build=version==='live'?live:current
   proc=await build.boot(t,build===live?archive():net.archive())
   return {port:proc.port,host:build.host}
  }
  if(op==='draw'){
   proc.draw(rooms)
  }else if(op==='drive'){
   // Finish before the current wall time, even on a slow machine.
   const y=[450,1450,950][walk]
   await build.drive(proc,Array.from({length:24},(_,i)=>[200+i*220,y]),
    Date.now()-[720000,360000,120000][walk++])
   await proc.server.sync()
  }else if(op==='snapshot'){
   const sealed=backup??net.rows().find(row=>row.id===id('1'))?.value
   if(!sealed)return null
   const {floor,grid}=unpack(sealed)
   return {edits:floor.edits,cells:grid?.cells,history:floor.history?.length||0,paths:grid?.paths?.length||0}
  }else if(op==='check'){
   assert.ok(net.log.some(q=>q.op==='save'&&q.status===200))
   assert.ok(net.log.every(q=>q.status===200))
   assert.deepEqual(cloud.writes(),[])
  }else throw Error('Unexpected test step')
  return true
 }
 const input=readline.createInterface({input:process.stdin})
 for await(const line of input){
  const request=JSON.parse(line)
  let timer
  const timeout=new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error('Fixture timeout during '+request.op)),15000)
  })
  try{
   const response=await Promise.race([step(request),timeout])
   console.log('STEP '+JSON.stringify(response))
  }finally{clearTimeout(timer)}
 }
}
run().finally(async()=>{for(const cleanup of cleanups.reverse())await cleanup()}).catch(err=>{
 console.error(err);process.exitCode=1
})
