'use strict'
// Pure geometry, shared between the editor preview and the local save path.
function splitRoom(points,axis,percent){
 if(!['x','y'].includes(axis)||!Number.isInteger(percent)||percent<10||percent>90)return null
 const d=axis==='x'?0:1,coords=points.map(p=>p[d])
 const lo=Math.min(...coords),hi=Math.max(...coords),cut=lo+(hi-lo)*percent/100
 if(lo===hi)return null
 const halves=[[],[]]
 let crossings=0
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i]
  const side=Number(a[d]>=cut)
  if(a[d]===cut&&b[d]===cut)return null
  halves[side].push(a)
  if(side!==Number(b[d]>=cut)){
   const ratio=(cut-a[d])/(b[d]-a[d])
   const intersection=a.map((v,k)=>v+ratio*(b[k]-v))
   halves[0].push(intersection);halves[1].push(intersection);crossings++
  }
 }
 // A single split must produce exactly two connected pieces.
 if(crossings!==2)return null
 for(const part of halves){
  if(part.length<3)return null
  part.push(part[0])
  let area=0
  for(let i=1;i<part.length;i++)area+=part[i-1][0]*part[i][1]-part[i-1][1]*part[i][0]
  if(Math.abs(area)<1)return null
 }
 return halves
}
// Several areas are a short list of single cuts. Each cut divides one area from the
// step before into two, left before right and top before bottom. At most six areas.
function splitAreas(points,cuts){
 if(!Array.isArray(cuts)||!cuts.length||cuts.length>5)return null
 const parts=[points]
 for(const cut of cuts){
  if(!Number.isInteger(cut?.part)||cut.part<0||cut.part>=parts.length)return null
  const halves=splitRoom(parts[cut.part],cut.axis,cut.percent)
  if(!halves)return null
  if(cut.axis==='y')halves.reverse()
  parts.splice(cut.part,1,...halves)
 }
 return parts
}
// With apart set, avoid heights next to a corner, where a name would sit on an edge.
function labelPoint(points,apart){
 const ys=points.map(p=>p[1]),low=Math.min(...ys),high=Math.max(...ys)
 let best={width:0,x:0,y:0},score=0
 for(const f of [.5,.35,.65,.2,.8]){
  const y=low+f*(high-low),xs=[]
  if(apart&&ys.some(v=>Math.abs(v-y)<.08*(high-low)))continue
  for(let i=1;i<points.length;i++){
   const [a,b]=points[i-1],[c,d]=points[i]
   if((b>y)!==(d>y))xs.push(a+(c-a)*(y-b)/(d-b))
  }
  xs.sort((a,b)=>a-b)
  for(let i=1;i<xs.length;i+=2){
   const width=xs[i]-xs[i-1],rank=width*(1-Math.abs(f-.5))
   if(rank>score){best={width,x:xs[i]-width/2,y};score=rank}
  }
 }
 return score||!apart?best:labelPoint(points)
}
if(typeof module!=='undefined')module.exports={splitRoom,splitAreas,labelPoint}
