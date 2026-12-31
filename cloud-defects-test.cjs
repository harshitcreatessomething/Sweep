'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {cloud,host,custom,wait,square,d1,boot,browser,drive,unpack,id,backup}=require('./archive-fixture.cjs')
const rooms=[square('1'),square('2',2000)]
const row=(net,mid='1')=>{const r=net.rows().find(r=>r.id===id(mid));return r&&unpack(r.value)}
// One process, one browser, two named rooms, one of them divided, saved in the cloud.
async function home(t,options){
 cloud.reset()
 const net=await d1(t),shift={ms:0},now=()=>Date.now()+shift.ms
 const start=o=>boot(t,net.archive(),{now,...o})
 const proc=await start(options),b=browser()
 await b.open(proc);proc.draw(rooms);await b.read(proc)
 await b.name(proc,'1',['Den']);await b.name(proc,'2',['L','R'],{axis:'x',percent:50})
 assert.deepEqual(b.names(),{1:'Den',2:'L/R'})
 return {net,proc,b,start,later:()=>{shift.ms+=61000}}
}
test('a save that commits but loses its reply is recognised as saved, without another write',async t=>{
 const {net,proc,b,later}=await home(t)
 net.mode='lose'
 assert.equal((await b.name(proc,'1',['Study'])).cloud,'unavailable')
 net.mode=null
 const writes=net.log.filter(x=>x.op==='save').length
 for(let i=0;i<3;i++){later();assert.equal((await b.read(proc)).cloud,'saved')}
 assert.equal(net.log.filter(x=>x.op==='save').length,writes)
 assert.deepEqual(row(net).floor.edits['1'].names,['Study'])
})
