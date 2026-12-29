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
   rows.push({name,fields,status:Object.keys(fields).length?'Received':'No recognized fields'})
  }catch{rows.push({name,status:'Unavailable'})}
 }
 return rows
}
function job(data){
 const motion=data?.cleanState?.motionState
 const state=['pause','paused'].includes(motion)?'paused':data?.state??data?.status
 const content=data?.cleanState?.content
 const value=content?.value
 const ids=content?.type==='spotArea'&&typeof value==='string'&&/^\d{1,8}(,\d{1,8}){0,79}$/.test(value)?value.split(','):[]
 return {state,ids}
}
function parts(data){
 const labels={brush:'Main brush',sideBrush:'Side brush',heap:'Filter',filter:'Filter',roundMop:'Mop pad'}
 const result={}
 const numeric=n=>typeof n==='number'?Number.isFinite(n):typeof n==='string'&&/^\d{1,12}$/.test(n)
 for(const entry of Array.isArray(data)?data:[]){
  if(!entry||!Object.hasOwn(labels,entry.type)||!numeric(entry.left)||!numeric(entry.total))continue
  const left=Number(entry.left),total=Number(entry.total)
  if(total>0&&left>=0&&left<=total)result[labels[entry.type]]=Math.round(100*left/total)
 }
 return result
}
// Never invent a closing edge. Only use explicitly closed rings from a single active map.
function outlines(info,rooms,unpack){
 if(!info)return null
 try{
  const decoded=typeof info==='string'?unpack(info):info
  const rows=require('./geometry.cjs').layer(decoded,'2')
  if(!Array.isArray(rows)||rows.length!==rooms.length||!rows.length||rows.length>80)return null
  const ids=new Set(rooms.map(r=>r.id)),polygons=[]
  for(const raw of rows){
   if(typeof raw!=='string'||raw.length>=2040)return null
   const [id,...pairs]=raw.replace(/;$/,'').split(';')
   if(!ids.delete(id)||pairs.length<4||pairs[0]!==pairs.at(-1))return null
   const points=pairs.map(pair=>{
    if(!/^-?\d{1,6},-?\d{1,6}$/.test(pair))throw Error()
    return pair.split(',').map(Number)
   })
   let area=0
   for(let i=1;i<points.length;i++)area+=points[i-1][0]*points[i][1]-points[i][0]*points[i-1][1]
   if(!area)return null
   polygons.push({id,points})
  }
  return ids.size?null:polygons
 }catch{return null}
}
module.exports={probe,job,parts,outlines}
