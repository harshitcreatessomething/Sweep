'use strict'
// Synthetic Yeedi cloud for map-test.cjs. Loading this file replaces login, the device
// list and fetch, so nothing can reach a real account or robot. All values are made up.
// Also preloaded into a child server with "node -r", configured through SWEEP_MOCK.
const lzma=require('lzma')
require('node:os').networkInterfaces=()=>({})
const {EcovacsAPI}=require('ecovacs-deebot')
EcovacsAPI.prototype.connect=async function(){this.uid='fake';this.user_access_token='test'}
EcovacsAPI.prototype.devices=async()=>[{class:'delg6a',did:'fake',resource:'r',nick:'Test Cube'}]

// data: command name -> payload, or a function of the request payload.
// down: commands that answer HTTP 500. slow: command name -> delay in ms.
// silent: commands that the robot ignores. The cloud still says ok, with no response.
// codes: command name -> the code in the answer of the robot. Anything but 0 is a refusal without effect.
const cloud={data:{},down:new Set(),silent:new Set(),slow:{},codes:{},sent:[]}
cloud.reset=()=>{
 cloud.headers={}
 cloud.data={getBattery:{value:64},getCleanInfo_V2:{state:'idle'},getChargeState:{isCharging:1}}
 cloud.down.clear();cloud.silent.clear();cloud.slow={};cloud.codes={};cloud.sent.length=0
}
// Everything that is not a read could move the robot or change a setting.
cloud.writes=()=>cloud.sent.filter(name=>!/^get/i.test(name))
cloud.reset()
if(process.env.SWEEP_MOCK){
 const {data={},slow={}}=JSON.parse(process.env.SWEEP_MOCK)
 Object.assign(cloud.data,data);cloud.slow=slow
}
global.fetch=async(url,options)=>{
 // The second cleaning log is a plain GET with its own answer.
 if(!options.body){
  const known=new URL(url).pathname.endsWith('/dln/api/log/clean_result/list')
  cloud.sent.push('GetCleanResults');cloud.asked={url:String(url),options}
  return {ok:known&&!cloud.down.has('GetCleanResults'),status:500,json:async()=>cloud.data.GetCleanResults??{code:0,data:[]}}
 }
 const packet=JSON.parse(options.body),name=packet.cmdName??packet.td
 cloud.sent.push(name)
 if(cloud.slow[name])await new Promise(resolve=>setTimeout(resolve,cloud.slow[name]))
 if(cloud.silent.has(name))return {ok:true,json:async()=>({ret:'ok',resp:null})}
 const value=cloud.codes[name]?undefined:cloud.data[name],data=typeof value==='function'?value(packet.payload?.body.data):value??{}
 // The cleaning log has an address and an envelope of its own.
 if(!packet.cmdName)return {ok:!cloud.down.has(name)&&new URL(url).pathname.endsWith('/lg/log.do'),status:500,json:async()=>data}
 return {ok:!cloud.down.has(name),status:500,json:async()=>({result:'ok',resp:{header:cloud.headers[name],body:{code:cloud.codes[name]??0,data}}})}
}

// Room rows use the wire order: id, name, type, links, index, x, y.
const chain=count=>Array.from({length:count},(_,i)=>[String(i+1),'Zone '+(i+1),'0',[i,i+2].filter(n=>n>0&&n<=count).join('-'),i,String(i*100),String(i*-50)])
// Yeedi drops four zero bytes from the standard 13-byte LZMA header.
function pack(list){
 const bytes=Buffer.from(lzma.compress(JSON.stringify(list),1))
 return Buffer.concat([bytes.subarray(0,9),bytes.subarray(13)]).toString('base64')
}
function packets(list,count=3,mid='7'){
 const text=pack(list),size=Math.ceil(text.length/count)
 return Array.from({length:count},(_,index)=>({mid,type:'ar',batid:'batch-a',serial:count,index,subsets:text.slice(index*size,(index+1)*size)}))
}
module.exports={cloud,chain,pack,packets}
