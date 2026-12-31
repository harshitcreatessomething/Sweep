'use strict'
// Only the sealed floor and its opaque ID leave Sweep. No Cloudflare API token.
function storage(env,send=fetch){
 const url=env.SWEEP_ARCHIVE_URL,token=env.SWEEP_ARCHIVE_TOKEN
 if(!url&&!token)return null
 if(!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(url||'')||!/^[a-f0-9]{64}$/.test(token||''))throw Error('Invalid Sweep archive configuration')
 async function request(body){
  const r=await send(url+'/v1/floor',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
   body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(3000)})
  if(body.op==='save'&&r.status===409)return false
  if(r.status!==200)throw Error('Archive unavailable')
  const data=await r.json()
  if(body.op==='save'){
   if(data.version!==body.version)throw Error('Archive write not confirmed')
   return true
  }
  if(body.op==='erase'){
   if(data.erased!==body.ids.length)throw Error('Archive deletion not confirmed')
   return true
  }
  if(body.op==='alarm'){
   if(data.alarm!==true)throw Error('Wake-up not confirmed')
   return true
  }
  const row=data.row
  if(row===null)return null
  if(!row||typeof row.value!=='string'||row.value.length>1900000||typeof row.version!=='string'||!row.version)throw Error('Invalid archive row')
  return row
 }
 return {get:id=>request({op:'read',id}),put:(id,value,expected,version)=>request({op:'save',id,value,expected,version}),
  // An older Worker answers 400, which throws. Try an empty list before relying on it.
  erase:ids=>request({op:'erase',ids}),
  // When the Worker should wake this server, in seconds. It belongs to one stored version
  // of a row, so a late reply cannot replace a newer time. An older Worker answers 400.
  alarm:(id,at,version)=>request({op:'alarm',id,at,version})}
}
module.exports={storage}
