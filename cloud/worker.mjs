// Deploy only this module to a dedicated Worker. No user login or decryption key.
const reply=(status,body={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}})
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x)
export default {
 async fetch(request,env){
  if(request.method!=='POST'||new URL(request.url).pathname!=='/v1/floor')return reply(404)
  if(!/^[0-9a-f]{64}$/.test(env.ARCHIVE_TOKEN||'')||
     request.headers.get('Authorization')!=='Bearer '+env.ARCHIVE_TOKEN)return reply(403)
  if(request.headers.get('Content-Type')!=='application/json'||Number(request.headers.get('Content-Length'))>1910000)return reply(400)
  try{
   const {id,op,expected,version,value,ids}=await request.json()
   // Every copy of these rows, with the recovery tables. All or nothing.
   if(op==='erase'){
    if(!Array.isArray(ids)||ids.length>500||!ids.every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))return reply(400)
    if(ids.length)await env.DB.batch(['sweep_floors','sweep_previous','sweep_history'].map(table=>
     env.DB.prepare('DELETE FROM '+table+' WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids))))
    return reply(200,{erased:ids.length})
   }
   if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))return reply(400)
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
