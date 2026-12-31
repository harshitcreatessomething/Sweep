'use strict'
// In memory only. The Cube owns its rows even after every browser closes.
// The fake has no clock that starts jobs and no way to contact a device.
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')

function syntheticCube(rows=[]){
 const cube={
  rows:structuredClone(rows),calls:[],
  map:{mid:'1',rooms:[{id:'0',name:'Hall'},{id:'3',name:'Study'}]},
  async exchange(command){
   const {name,data}=structuredClone(command)
   cube.calls.push({name,data})
   await cube.before?.(name,data)
   if(name==='getSched_V2'){
    assert.deepEqual(data,{type:1})
    const snapshot=structuredClone(cube.rows)
    await cube.after?.(name,data)
    return snapshot
   }
   assert.equal(name,'setSched_V2')
   const {act,...row}=data
   assert.match(row.sid,/^\d{14}$/)
   const n=cube.rows.findIndex(x=>x.sid===row.sid)
   if(act==='del'){
    assert.deepEqual(data,{act:'del',sid:row.sid})
    assert.notEqual(n,-1)
    cube.rows.splice(n,1)
   }else{
    assert.ok(act==='add'||act==='mod')
    assert.match(row.repeat,/^[01]{7}$/)
    assert.ok([0,1].includes(row.enable))
    assert.equal(row.content.name,'clean')
    const plan=JSON.parse(row.content.jsonStr)
    assert.equal(plan.router,'plan')
    if(plan.content.type==='spotArea')assert.match(plan.content.value,/^\d+(,\d+)*$/)
    else assert.equal(plan.content.type,'auto')
    if(act==='add'){
     assert.equal(n,-1)
     assert.equal(row.enable,1)
     assert.equal(row.state,0)
     assert.equal(row.trigger,'app')
     assert.equal(row.mid,cube.map.mid)
     cube.rows.push({...row,index:cube.rows.length,mapNickName:'Sample'})
    }else{
     assert.notEqual(n,-1)
     cube.rows[n]=row
    }
   }
   await cube.after?.(name,data)
   return {code:0,msg:'ok'}
  }
 }
 return cube
}

// Test adapter for the intended host contract. One active page version per
// session and selected Cube. Only the server sees the full row fingerprint.
// This process can serialize its own changes. There is no device-side CAS.
function fakeHost({enabled=false}={}){
 const schedules=require('../cube-schedule.cjs')
 const busy=new WeakSet()
 let nextSid=18000000000000
 return function session(cube,role){
  let closed=false,shown
  function check(){
   if(enabled!==true||role!=='owner'||closed)throw Error('Unavailable')
  }
  function present(view){
   check()
   if(!view.version)return view
   shown={token:randomUUID(),fingerprint:view.version}
   return {...view,version:shown.token}
  }
  const read=()=>cube.exchange(schedules.read())
  async function call(request){
   check()
   const {op='cubeSchedule',...q}=structuredClone(request),prior=shown
   if(op!=='cubeSchedule')throw Error('Unavailable')
   shown=undefined
   const listing=q.do==='list'
   if(listing&&Object.keys(q).length!==1)throw Error('Unavailable')
   if(!listing&&(!prior||q.version!==prior.token))throw Error('Refresh')
   if(busy.has(cube))throw Error('Busy')
   busy.add(cube)
   try{
    const rows=await read()
    check()
    if(listing)return present(schedules.list(rows,cube.map))
    let command
    try{
     command=schedules.build(rows,cube.map,{...q,version:prior.fingerprint},String(nextSid++))
    }catch(e){
     if(e.code!=='STALE')throw e
     return present({...schedules.list(rows,cube.map),outcome:'stale'})
    }
    // A lost acknowledgement does not establish whether the Cube saved it.
    try{await cube.exchange(command)}catch(e){if(e.code==='ERR_ASSERTION')throw e}
    let reported
    try{reported=await read()}catch(e){if(e.code==='ERR_ASSERTION')throw e}
    return present(schedules.result(command,reported,cube.map))
   }finally{busy.delete(cube)}
  }
  return {call,list:()=>call({do:'list'}),close(){closed=true;shown=undefined}}
 }
}
module.exports={syntheticCube,fakeHost}
