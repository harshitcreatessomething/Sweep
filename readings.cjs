'use strict'
// Only report known keys and their sizes. Dynamic keys can themselves be identifiers.
const publicKeys=new Set('mid type using info outlineVer mapVer version index serial count size width height cellWidth cellHeight value subsets subset data mssid msid coordinates batid pieceIndex pieceValue'.split(' '))
function sizes(data){
 const fields={}
 for(const [key,value] of Object.entries(data||{})){
  if(publicKeys.has(key)&&value!=null)fields[key]=Buffer.byteLength(typeof value==='string'?value:JSON.stringify(value))
 }
 return fields
}
async function probe(read,mid,roomId){
 const rows=[]
 for(const [name,args,ready] of [
  ['getMapInfo_V2',{mid,type:'0'},mid],
  ['getMajorMap',{},true],
  ['getMapSubSet',{mid,mssid:roomId,type:'ar',msid:null},mid&&roomId]
 ]){
  if(!ready){rows.push({name,status:'No verified target'});continue}
  try{
   const data=await read(name,args)
   if(mid&&data.mid!=null&&String(data.mid)!==mid){rows.push({name,status:'Different floor'});continue}
   const fields=sizes(data)
   rows.push({name,fields,status:name==='getMapInfo_V2'&&fields.mid&&!fields.info?'Answered without an outline':Object.keys(fields).length?'Received':'No recognized fields'})
  }catch(e){rows.push({name,status:e?.absent?'Not supported by this robot':'Unavailable'})}
 }
 return rows
}
function job(data){
 const motion=data?.cleanState?.motionState
 // The top-level state stays "clean" while a job is paused or the robot is driving home.
 const state=data?.trigger==='alert'?'error':['pause','paused'].includes(motion)?'paused':['goCharging','goCharge'].includes(motion)?'goCharging':data?.state??data?.status
 const content=data?.cleanState?.content
 const value=content?.value
 const ids=content?.type==='spotArea'&&typeof value==='string'&&/^\d{1,8}(,\d{1,8}){0,79}$/.test(value)?value.split(','):[]
 // A job on one rectangle reports its corners.
 const zone=content?.type==='customArea'&&typeof value==='string'&&/^-?\d{1,6}(\.\d+)?(,-?\d{1,6}(\.\d+)?){3}$/.test(value)?value.split(',').map(Number):null
 return {state,ids,...(zone&&{zone})}
}
function parts(data){
 const labels={brush:'Main brush',sideBrush:'Side brush',heap:'Filter',filter:'Filter',roundMop:'Mop pad',unitCare:'Unit care',dModule:'Air freshener'}
 const result={}
 const numeric=n=>typeof n==='number'?Number.isFinite(n):typeof n==='string'&&/^\d{1,12}$/.test(n)
 for(const entry of Array.isArray(data)?data:[]){
  if(!entry||typeof entry.type!=='string'||!Object.hasOwn(labels,entry.type)||!numeric(entry.left)||!numeric(entry.total))continue
  const left=Number(entry.left),total=Number(entry.total)
  // A duplicated or aliased reading must not hide a part near replacement.
  if(total>0&&left>=0&&left<=total){
   const name=labels[entry.type]
   result[name]=Math.min(result[name]??100,Math.round((left/total)*100))
  }
 }
 return result
}
module.exports={probe,job,parts}
