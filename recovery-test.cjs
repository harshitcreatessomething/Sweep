'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
os.networkInterfaces=()=>({})
const {EcovacsAPI:A}=require('ecovacs-deebot')
const {controller}=require('./server.cjs')
A.prototype.connect=async function(){this.uid='fake';this.user_access_token='test'}
A.prototype.devices=async()=>[{class:'delg6a',did:'fake',resource:'r',nick:'Mock'}]
let floor='1',missing=true
const sent=[]
global.fetch=async(url,o)=>{
 const key=JSON.parse(o.body).cmdName
 sent.push(key)
 if(missing&&key.startsWith('getMap'))throw Error('offline')
 const data=({getMapInfo_V2:{mid:floor,using:1},getMapSet_V2:{mid:floor,type:'ar',subsets:[[1,'A',0,'2'],[2,'B',0,'1']]},getSpeed:{speed:0},getWorkMode:{mode:1},getChargeState:{isCharging:1}})[key]||{value:80,state:'idle'}
 return {ok:true,json:async()=>({result:'ok',resp:{body:{code:0,data}}})}
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-test-'))
;(async()=>{
 const {handle:h}=controller({clear(){},crypt:b=>b},dir)
 await h({op:'login',email:'mock',password:'fake',country:'ca'})
 await h({op:'select',index:0})
 await assert.rejects(h({op:'rooms'}))
 assert.equal((await h({op:'read'})).battery,80)
 assert.equal((await h({op:'settings'})).Mode.mode,1)
 assert(sent.every(k=>k.startsWith('get')))
 assert.ok((await h({op:'act',action:'Start'})).ack)
 assert.equal(sent.filter(k=>k==='clean_V2').length,1)
 missing=false
 const {plan}=await h({op:'rooms'})
 const fav={op:'favorite',signature:plan.signature,ids:['1','2'],base:'2'}
 for(const ids of [['1','1'],['1','3'],[1]])await assert.rejects(h({...fav,ids}))
 await h(fav)
 assert.deepEqual((await h({op:'rooms'})).plan.favorite.ids,fav.ids)
 floor='2'
 assert.equal((await h({op:'rooms'})).plan.favorite,null)
 await assert.rejects(h(fav))
 floor='1'
 await h({op:'rooms'})
 await h({...fav,ids:[],base:''})
 assert.equal((await h({op:'rooms'})).plan.favorite,null)
 assert.equal(sent.filter(k=>k==='clean_V2').length,1)
 console.log('Basic controls after missing map, settings and favorite isolation passed')
})().finally(()=>fs.rmSync(dir,{recursive:true,force:true}))
