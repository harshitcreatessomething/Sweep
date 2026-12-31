'use strict'
// A thinned path for each of the latest runs, so that the owner can replay a cleaning.
// Reported positions are samples. They never prove that the floor between them was cleaned.
// A path lives inside the encrypted travel record of its floor:
// {run, at, every, points:[ms after at, x, y, ...], gaps:[index of a first point after a break],
//  seen:[row, column, count, ...]}. `run` is the time of the matching history row, `every`
// the least time between two kept points, 0 while all readings fit. `seen`
// keeps the 10 cm cells of every reading, because thinned points alone would lose floor.
const {footprint}=require('./map-engine.cjs')
const LIMIT=6,MOST=600,PIECES=200
// The same limits as the coverage grid uses to join two readings.
const GAP=20000,JUMP=1500
const whole=(n,low,high)=>Number.isSafeInteger(n)&&n>=low&&n<=high
const stamp=n=>whole(n,0,8640000000000000)
function spaced(list,every){
 let kept=-Infinity
 return list.filter((p,i)=>{
  // Both ends of a gap stay, so that thinning never widens or hides it.
  const edge=!i||p.gap||i===list.length-1||list[i+1].gap
  if(!edge&&p.at-kept<every-2400)return false // Readings come about every 3 seconds, not exactly.
  kept=p.at;return true
 })
}
function thin(list,every){
 for(;;){
  const pieces=list.filter((p,i)=>!i||p.gap).length
  if(pieces<=PIECES)break
  // A very poor connection. Leave out every second piece, never the newest one.
  let n=-1
  list=list.filter((p,i)=>{if(!i||p.gap)n++;return n%2===0||n===pieces-1})
 }
 if(every)list=spaced(list,every)
 while(list.length>MOST)list=spaced(list,every=every*2||6000)
 return [list,every]
}
function pack(cells){
 const rows=new Map(),seen=[]
 for(const key in cells){
  const [x,y]=key.split(',').map(Number)
  if(!rows.has(y))rows.set(y,[])
  rows.get(y).push(x)
 }
 for(const [y,xs] of [...rows].sort((a,b)=>a[0]-b[0])){
  xs.sort((a,b)=>a-b)
  for(let i=0,j;i<xs.length;i=j){
   for(j=i+1;j<xs.length&&xs[j]===xs[j-1]+1;)j++
   seen.push(y,xs[i],j-i)
  }
 }
 return seen
}
function unpack(seen=[]){
 const cells={}
 for(let i=0;i<seen.length;i+=3)for(let k=0;k<seen[i+2];k++)cells[(seen[i+1]+k)+','+seen[i]]=[1,1]
 return cells
}
function extendPath(path,run,points,separate){
 const list=[],breaks=new Set(path?.gaps)
 for(let i=0;i<path?.points.length;i+=3)list.push({at:path.at+path.points[i],x:path.points[i+1],y:path.points[i+2],gap:breaks.has(i/3)})
 const tail=list.at(-1)
 const fresh=points.filter(p=>!tail||p.at>tail.at).map(({x,y,at})=>({x:Math.round(x),y:Math.round(y),at}))
 if(!fresh.length)return path
 fresh.forEach((p,i)=>{
  const last=list.at(-1)
  list.push({...p,gap:!!last&&(!i&&separate||p.at-last.at>GAP||Math.hypot(p.x-last.x,p.y-last.y)>JUMP)})
 })
 const grid=footprint({cells:unpack(path?.seen),drive:1,last:tail?.at||0,...(tail&&!separate&&{tail})},fresh)
 const [kept,every]=thin(list,path?.every||0),at=kept[0].at
 return {run,at,every,points:kept.flatMap(p=>[p.at-at,p.x,p.y]),gaps:kept.flatMap((p,i)=>i&&p.gap?[i]:[]),seen:pack(grid.cells)}
}
// Accept only this schema from an encrypted copy, like the history rows.
function checked(raw,now){
 if(!raw||!stamp(raw.run)||!stamp(raw.at)||raw.run>now+300000||raw.at>now+300000)return null
 const {run,at,every,points,gaps,seen}=raw
 if(!whole(every,0,1e12)||![points,gaps,seen].every(Array.isArray)||!points.length||points.length%3||points.length>MOST*3||gaps.length>MOST||seen.length%3)return null
 for(let i=0;i<points.length;i+=3){
  if(!whole(points[i],i?points[i-3]+1:0,864000000)||!whole(points[i+1],-100000,100000)||!whole(points[i+2],-100000,100000))return null
 }
 if(!gaps.every((n,i)=>whole(n,i?gaps[i-1]+1:1,points.length/3-1)))return null
 let count=0
 for(let i=0;i<seen.length;i+=3){
  if(!whole(seen[i],-1001,1001)||!whole(seen[i+1],-1001,1001)||!whole(seen[i+2],1,2003)||(count+=seen[i+2])>40000)return null
 }
 return {run,at,every,points,gaps,seen}
}
// Two servers can hold different runs, or one run that only the other saw to its end.
// The result does not depend on which copy comes first.
function mergePaths(local,other,now=Date.now()){
 const byRun=new Map(),size=p=>[p.at+p.points.at(-3),p.points.length,p.seen.length]
 function better(a,b){
  const one=size(a),two=size(b)
  for(const i of [0,1,2])if(one[i]!==two[i])return one[i]>two[i]
  return JSON.stringify(a)>JSON.stringify(b)
 }
 for(const source of [local,other])for(const raw of Array.isArray(source)?source:[]){
  const path=checked(raw,now),old=path&&byRun.get(path.run)
  if(path&&(!old||better(path,old)))byRun.set(path.run,path)
 }
 return newest([...byRun.values()])
}
const newest=paths=>paths.sort((a,b)=>b.run-a.run).slice(0,LIMIT)
// Follows which history row the arriving positions belong to.
function journal(){
 let marks=[],loose=null,ended=-Infinity
 return {
  // The history row can open a little after the first position, when Sweep wakes mid-run.
  mark(run,at){if(run!=null&&run!==marks.at(-1)?.run)marks=[...marks,{run,at}].slice(-20)},
  end(at){ended=at;const last=marks.at(-1);if(last)last.end??=at},
  add(paths=[],points,separate){
   paths=[...paths]
   const runOf=p=>marks.findLast(m=>m.at<=p.at&&!(p.at>m.end))?.run??null
   for(let i=0,j;i<points.length;i=j){
    let run=runOf(points[i])
    for(j=i+1;j<points.length&&runOf(points[j])===run;)j++
    if(loose!==null&&ended>=loose&&points[i].at>ended)loose=null
    if(run===null)run=loose??=points[i].at
    else if(loose!==null){
     const start=paths.findIndex(p=>p.run===loose)
     if(start>=0&&!paths.some(p=>p.run===run))paths[start]={...paths[start],run}
     loose=null
    }
    const at=paths.findIndex(p=>p.run===run)
    const next=extendPath(paths[at],run,points.slice(i,j),separate&&!i)
    if(at<0)paths.push(next);else paths[at]=next
   }
   return newest(paths)
  }
 }
}
module.exports={extendPath,mergePaths,journal,unpack,LIMIT,MOST}
