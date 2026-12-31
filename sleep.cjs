'use strict'
const crypto=require('node:crypto'),zlib=require('node:zlib')
// Auth tickets and map backups are separate. Only the HttpOnly ticket can resume login.
function envelopes(key,origin){
 function seal(scope,data){
  const iv=crypto.randomBytes(12)
  const c=crypto.createCipheriv('aes-256-gcm',key,iv)
  c.setAAD(Buffer.from(JSON.stringify([origin,scope])))
  const bytes=Buffer.concat([c.update(JSON.stringify(data)),c.final()])
  return Buffer.concat([iv,c.getAuthTag(),bytes]).toString('base64url')
 }
 function open(scope,text){
  try{
   const b=Buffer.from(text,'base64url')
   const c=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12))
   c.setAAD(Buffer.from(JSON.stringify([origin,scope])))
   c.setAuthTag(b.subarray(12,28))
   return JSON.parse(Buffer.concat([c.update(b.subarray(28)),c.final()]))
  }catch{return null}
 }
 function unpack(alias,backup){
  if(typeof backup!=='string'||backup.length>1900000)return null
  try{
   const bytes=open('map-v1/'+alias,backup)
   if(bytes)return JSON.parse(zlib.inflateSync(Buffer.from(bytes,'base64'),{maxOutputLength:5000000}))
  }catch{}
  return null
 }
 function pack(alias,mid,floor,grid){
  const raw=Buffer.from(JSON.stringify({mid,floor,grid}))
  const value=raw.length<=5000000&&seal('map-v1/'+alias,zlib.deflateSync(raw,{level:3}).toString('base64'))
  if(value&&value.length<=1900000)return value
  // Replays are the only part that may go. Leave out the oldest one and try again.
  const paths=grid?.paths
  if(!paths?.length)throw Error()
  return pack(alias,mid,floor,{...grid,paths:paths.slice(0,-1)})
 }
 function cache(alias,source,backup){
  const broken=new Set() // Never present an older stored part as the latest map.
  let saved,mid,version=crypto.randomUUID(),packet
  saved=unpack(alias,backup)
  function select(id){
   const next=id.replace(/^track:/,'')
   if(next!==mid){mid=next;broken.clear();version=crypto.randomUUID();packet=null}
  }
  return {
   preview(){
    if(mid||!saved?.floor?.at)return null
    return {...saved.floor,history:undefined,revision:'previous',saved:true,previous:true}
   },
   read(id){
    select(id)
    const existing=source.read(id)
    if(existing)return existing
    const item=saved?.mid===mid?saved[id===mid?'floor':'grid']:null
    if(item)source.write(id,item)
    return item
   },
   write(id,value){
    select(id);version=crypto.randomUUID();packet=null
    try{source.write(id,value);broken.delete(id)}catch(e){broken.add(id);throw e}
   },
   export(since){
    if(!mid||since===version)return
    if(packet)return packet
    if(broken.size)return {failed:true}
    try{
     const floor=source.read(mid),grid=source.read('track:'+mid)
     if(!floor?.at&&!floor?.history?.length&&!grid?.last)return
     return packet={version,value:pack(alias,mid,floor,grid)}
    }catch{return {failed:true}}
   }
  }
 }
 return {seal,open,cache,pack,unpack}
}
// The in-memory controller still expires after seven days. Renew only the
// encrypted browser ticket so a fresh controller can revalidate with Yeedi.
const day=86400000
function ticketWindow(now,previous){
 const absolute=previous?(previous.absolute??previous.until):now+30*day
 if(!Number.isSafeInteger(absolute)||absolute<=now)return null
 if(previous&&(!Number.isSafeInteger(previous.until)||previous.until<=now||previous.until>absolute))return null
 return {absolute,until:Math.min(now+7*day,absolute)}
}
module.exports={envelopes,ticketWindow}
