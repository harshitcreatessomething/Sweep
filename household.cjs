'use strict'
const {randomUUID}=require('node:crypto')

// One sealed roster per configured owner. A new invitation always gets a
// different identity, even if the person and the role are the same.
function household({owner,configured,hash,boxes,archive,local,now}){
 const key=hash('household-v1',owner)
 const settings=[...configured].map(([email,role])=>({
  id:hash('configured-member',owner,email,role),email,role,managed:false,until:null
 }))
 const normalize=v=>typeof v==='string'?v.trim().toLowerCase():''
 const valid=email=>email&&email!==owner&&email.length<=254&&/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(email)
 const roles=['viewer','controller']
 async function load(){
  const row=archive?await archive.get(key):local().read('members')
  const data=row?boxes.open(key,row.value):{members:[],removed:[]}
  if(!Array.isArray(data?.members)||!Array.isArray(data.removed))throw Error('Unreadable membership')
  const fixed=settings.filter(m=>!data.removed.includes(m.id))
  const members=data.members.filter(m=>m.until>now()&&!fixed.some(f=>f.email===m.email))
  return {members,removed:data.removed,all:[...fixed,...members],version:row?.version??null}
 }
 async function find(email){
  return (await load()).all.find(m=>m.email===email)
 }
 async function manage(q,current){
  const email=normalize(q.email)
  const failure=(code,error)=>({code,body:{error}})
  if(q.op==='invite'&&(!valid(email)||!roles.includes(q.role)||![1,24,168].includes(q.hours)))
   return failure(400,'Choose a different email, access level and expiry.')
  for(let i=0;i<3;i++){
   const {all,members,removed,version}=await load()
   if(!current())return {code:401,body:{}}
   if(q.op==='household')return {code:200,body:{members:all}}
   let next
   if(q.op==='invite'){
    if(all.some(m=>m.email===email))return failure(409,'Remove the current invitation before changing access.')
    if(all.length>=10)return failure(409,'Remove someone before inviting another person.')
    const member={id:randomUUID(),email,role:q.role,managed:true,until:now()+q.hours*3600000}
    next={members:[...members,member],removed}
   }else if(q.op==='removeInvite'){
    const target=all.find(m=>m.id===q.id)
    if(!target)return failure(409,'This invitation changed. Refresh the household list.')
    next={members:members.filter(m=>m.id!==q.id),removed:target.managed?removed:[...removed,target.id]}
   }else if(q.op==='clear'){
    if(!members.length&&!version)return {code:200,body:{members:[]}}
    next={members:[],removed}
   }else return failure(400,'Invalid request.')
   const value=boxes.seal(key,next),tag=randomUUID()
   if(archive){
    if(!await archive.put(key,value,version,tag))continue
   }else{
    const store=local()
    if((store.read('members')?.version??null)!==version)continue
    store.write('members',{version:tag,value})
   }
   const fixed=settings.filter(m=>!next.removed.includes(m.id))
   return {code:200,body:{members:[...fixed,...next.members]}}
  }
  return failure(409,'Household access changed. Refresh the list.')
 }
 return {find,manage}
}
module.exports={household}
