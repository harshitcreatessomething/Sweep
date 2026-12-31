'use strict'
// The last cleanings from the log that Yeedi keeps for the Cube. Read only. The log has
// no rooms and no path. Its IDs and picture addresses stay on the server.
// Format seen in the pinned library and in public issue reports for other models:
// {ret:'ok',logs:[{ts:<start, seconds>,last:<seconds>,area:<m²>,type,stopReason,id,imageUrl}]}
// Newer models leave that list empty and have a second one on another address. The pinned
// library asks it with the same signed query and gets {code:0,data:[<the same rows>]}.
const crypto=require('node:crypto'),known=require('ecovacs-deebot/library/constants')
const LIMIT=30
async function results(bot,signal){
 const at=Date.now(),token=bot.user_access_token,sha=text=>crypto.createHash('sha256').update(text).digest('hex')
 const url=new URL(known.APP_ECOUSER_API.replace('{continent}',bot.continent)+'/'+known.CLEAN_RESULT_API)
 if(url.protocol!=='https:'||!url.hostname.endsWith('.ecouser.net'))throw Error()
 url.search=new URLSearchParams({auth:JSON.stringify({realm:known.REALM,with:'users',userid:bot.uid,token,resource:bot.resource??bot.res}),
  channel:'google_play',did:bot.did,et1:at,defaultLang:'EN',logType:'clean',reqid:crypto.randomUUID(),res:bot.res,size:LIMIT,version:'v2'})
 // The address holds the sign-in, so it must not reach an error, a log or the page.
 const note=bot.sweepNote?.('GetCleanResults',{})
 try{
  const r=await fetch(url,{redirect:'error',signal,headers:{Authorization:'Bearer '+token,token,appid:known.APP_ID,plat:'android',userid:bot.uid,v:'2.3.7',country:bot.country,sign:sha(known.APP_ID+known.APP_SK+at),signType:'sha256'}})
  if(!r.ok)throw Object.assign(Error('log'),{userMessage:'HTTP '+r.status})
  const reply=await r.json()
  note?.(reply)
  return reply?.code===0&&Array.isArray(reply.data)?{ret:'ok',logs:reply.data}:null
 }catch(e){const plain=Object.assign(Error('log'),{name:e.name,userMessage:e.userMessage});note?.(null,plain);throw plain}
}
const amount=(v,high)=>{const n=typeof v==='string'&&/^\d{1,7}$/.test(v)?Number(v):v;return Number.isFinite(n)&&n>=0&&n<=high?n:null}
const kinds={auto:'home',spotArea:'rooms',customArea:'spot',spot:'spot'}
const ends={1:'finished',2:'stopped',3:'warning'}
function parse(reply,now=Date.now()){
 const list=reply?.logs??reply?.log
 if(reply?.ret!=='ok'||!Array.isArray(list))return null
 const rows=new Map()
 for(const raw of list.slice(0,200)){
  // Some logs count the start in milliseconds.
  const start=amount(raw?.ts>1e11?Math.floor(raw.ts/1000):raw?.ts,4102444800)
  if(!start||start*1000>now+60000)continue
  rows.set(start,{at:start*1000,seconds:amount(raw.last,172800),area:amount(raw.area,5000),
   kind:Object.hasOwn(kinds,raw.type)?kinds[raw.type]:null,end:Object.hasOwn(ends,raw.stopReason)?ends[raw.stopReason]:null})
 }
 return [...rows.values()].sort((a,b)=>b.at-a.at).slice(0,LIMIT)
}
// The second list only fills an empty first one. If it fails, the first answer stands.
async function read(first,second){
 const rows=parse(await first())
 return rows?.length===0?parse(await second().catch(()=>null))??rows:rows
}
module.exports={parse,read,results}
