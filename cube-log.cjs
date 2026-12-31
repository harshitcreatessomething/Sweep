'use strict'
// The last cleanings from the log that Yeedi keeps for the Cube. Read only. The log has
// no rooms and no path. Its IDs and picture addresses stay on the server.
// Format seen in the pinned library and in public issue reports for other models:
// {ret:'ok',logs:[{ts:<start, seconds>,last:<seconds>,area:<m²>,type,stopReason,id,imageUrl}]}
const LIMIT=30
const amount=(v,high)=>{const n=typeof v==='string'&&/^\d{1,7}$/.test(v)?Number(v):v;return Number.isFinite(n)&&n>=0&&n<=high?n:null}
const kinds={auto:'home',spotArea:'rooms',customArea:'spot',spot:'spot'}
const ends={1:'finished',2:'stopped',3:'warning'}
function parse(reply,now=Date.now()){
 const list=reply?.logs??reply?.log
 if(reply?.ret!=='ok'||!Array.isArray(list))return null
 const rows=new Map()
 for(const raw of list.slice(0,200)){
  const start=amount(raw?.ts,4102444800)
  if(!start||start*1000>now+60000)continue
  rows.set(start,{at:start*1000,seconds:amount(raw.last,172800),area:amount(raw.area,5000),
   kind:Object.hasOwn(kinds,raw.type)?kinds[raw.type]:null,end:Object.hasOwn(ends,raw.stopReason)?ends[raw.stopReason]:null})
 }
 return [...rows.values()].sort((a,b)=>b.at-a.at).slice(0,LIMIT)
}
module.exports={parse}
