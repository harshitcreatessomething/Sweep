// Deploy only this module to a dedicated Worker. No user login or decryption key.
const reply=(status,body={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}})
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x)
// Render's free server sleeps. Once a minute, look whether a schedule needs it soon and
// send one plain request. It names no schedule and cannot start anything by itself.
const lead=360,window=600
async function wake(event,env){
 if(!/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(env.WAKE_URL||'')||!/^[0-9a-f]{64}$/.test(env.WAKE_TOKEN||''))return
 const now=Math.floor(event.scheduledTime/1000)
 // A server that missed its time must still wake for the next one. Ask it twice an hour.
 const overdue=Math.floor(now/60)%30===0?1:0
 const row=await env.DB.prepare('SELECT 1 AS due FROM sweep_wake WHERE at<=? AND (at>? OR ?=1) LIMIT 1').bind(now+lead,now-window,overdue).first()
 if(row)await fetch(env.WAKE_URL+'/wake',{method:'POST',headers:{Authorization:'Bearer '+env.WAKE_TOKEN},redirect:'manual',signal:AbortSignal.timeout(75000)})
}
export default {
 // Errors carry nothing useful, and the next minute asks again.
 async scheduled(event,env){await wake(event,env).catch(()=>{})},
 async fetch(request,env){
  if(request.method!=='POST'||new URL(request.url).pathname!=='/v1/floor')return reply(404)
  if(!/^[0-9a-f]{64}$/.test(env.ARCHIVE_TOKEN||'')||
     request.headers.get('Authorization')!=='Bearer '+env.ARCHIVE_TOKEN)return reply(403)
  if(request.headers.get('Content-Type')!=='application/json'||Number(request.headers.get('Content-Length'))>1910000)return reply(400)
  try{
   const {id,op,expected,version,value,ids,at}=await request.json()
   // Every copy of these rows, with the recovery tables. All or nothing.
   if(op==='erase'){
    if(!Array.isArray(ids)||ids.length>500||!ids.every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))return reply(400)
    if(ids.length)await env.DB.batch(['sweep_floors','sweep_previous','sweep_history'].map(table=>
     env.DB.prepare('DELETE FROM '+table+' WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids))))
    return reply(200,{erased:ids.length})
   }
   if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))return reply(400)
   // The only thing stored in the clear: the next minute at which Sweep must be awake.
   if(op==='alarm'){
    if(at!==null&&(!Number.isSafeInteger(at)||at<=0)||version!==null&&!uuid(version))return reply(400)
    const sql=at===null?
     env.DB.prepare('DELETE FROM sweep_wake WHERE id=? AND NOT EXISTS(SELECT 1 FROM sweep_floors WHERE id=? AND version IS NOT ?)').bind(id,id,version):
     env.DB.prepare('INSERT INTO sweep_wake(id,at) SELECT ?,? WHERE EXISTS(SELECT 1 FROM sweep_floors WHERE id=? AND version=?) ON CONFLICT(id) DO UPDATE SET at=excluded.at').bind(id,at,id,version)
    await sql.run()
    return reply(200,{alarm:true})
   }
   if(op==='read'){
    const row=await env.DB.prepare('SELECT value, version FROM sweep_floors WHERE id=?').bind(id).first()
    return reply(200,{row})
   }
   if(op!=='save'||!uuid(version)||expected===version||(expected!==null&&!uuid(expected))||
     typeof value!=='string'||value.length>1900000||!/^[a-zA-Z0-9_-]{38,}$/.test(value))return reply(400)
   const sql=expected===null?
    env.DB.prepare('INSERT INTO sweep_floors(id,version,value,updated) VALUES(?,?,?,unixepoch()) ON CONFLICT(id) DO NOTHING RETURNING version').bind(id,version,value):
    env.DB.prepare('UPDATE sweep_floors SET value=?,version=?,updated=unixepoch() WHERE id=? AND version=? RETURNING version').bind(value,version,id,expected)
   const result=await sql.first()
   return result?.version===version?reply(200,{version}):reply(409)
  }catch{return reply(503)}
 }
}
