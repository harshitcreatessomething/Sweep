'use strict'
// Versions of Sweep's own floor map. Encrypted for this Windows user, kept on this PC and
// readable without the robot, the account or the internet.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib')
const {fill,compare,fingerprint,footprint}=require('./map-engine.cjs')
const KEEP=12,SIZE=600000
function mapStore({dir,crypt,readOnly=false,now=Date.now}){
 const file=path.join(dir,'floor-maps.dpapi')
 let state,warning=''
 const valid=s=>s?.version===1&&Array.isArray(s.maps)&&s.maps.every(m=>typeof m?.owner==='string'&&Number.isSafeInteger(m.first)&&Number.isSafeInteger(m.last)&&Array.isArray(m.model?.rooms)&&Array.isArray(m.model.walls))
 function load(){
  if(state)return state
  state={version:1,maps:[],seen:{}}
  if(!fs.existsSync(file))return state
  try{
   const data=JSON.parse(zlib.inflateRawSync(crypt(fs.readFileSync(file),true),{maxOutputLength:20000000}).toString())
   if(!valid(data))throw Error()
   state={seen:{},...data}
  }catch{
   // Set a damaged file aside instead of deleting it, then start again.
   warning='Saved maps could not be read. New maps will be saved from now on.'
   if(!readOnly)try{fs.renameSync(file,file+'.damaged')}catch{}
  }
  return state
 }
 function write(){
  if(readOnly)return
  let packed
  // Drop the oldest version of the most-saved floor until the file fits.
  while((packed=zlib.deflateRawSync(JSON.stringify(state))).length>SIZE&&state.maps.length>1)state.maps.splice(oldest(),1)
  fs.writeFileSync(file+'.tmp',crypt(packed,false));fs.renameSync(file+'.tmp',file)
 }
 function oldest(){
  const groups=new Map()
  state.maps.forEach((m,i)=>{const key=m.owner+m.model.mid;groups.set(key,[...(groups.get(key)||[]),i])})
  return [...groups.values()].sort((a,b)=>b.length-a.length)[0][0]
 }
 const versions=(owner,mid)=>load().maps.filter(m=>m.owner===owner&&(!mid||m.model.mid===mid)).map(m=>({at:m.last,first:m.first,level:m.model.level,rooms:m.model.rooms.length})).reverse()
 function save(owner,live,samples=[]){
  const s=load(),same=s.maps.filter(m=>m.owner===owner&&m.model.mid===live.mid),before=same.at(-1)
  const model=fill(live,before?.model),print=fingerprint(model),key=owner+':'+live.mid,at=now()
  const changes=compare(before?.model,model)
  s.seen[key]=footprint(s.seen[key],samples)
  if(before?.print===print){before.last=at;before.model=model}
  else{
   s.maps.push({owner,first:at,last:at,print,model})
   if(same.length>=KEEP)s.maps.splice(s.maps.indexOf(same[0]),1)
  }
  write()
  return {model,changes,driven:s.seen[key],versions:versions(owner,live.mid),...(warning&&{warning})}
 }
 // Points from the position recorder. They only add to the driven floor.
 function drive(owner,mid,samples){const s=load(),key=owner+':'+mid;s.seen[key]=footprint(s.seen[key],samples);write()}
 // The newest map, or the version that was last seen at `at`.
 function open(at,owner){
  const s=load(),list=s.maps.filter(m=>!owner||m.owner===owner).sort((a,b)=>a.last-b.last)
  const entry=at?list.find(m=>m.last===at):list.at(-1)
  if(!entry)return warning?{model:null,versions:[],warning}:null
  return {model:entry.model,at:entry.last,driven:s.seen[entry.owner+':'+entry.model.mid]||null,versions:versions(entry.owner,entry.model.mid),changes:[],...(warning&&{warning})}
 }
 return {save,open,drive,file}
}
module.exports={mapStore}
