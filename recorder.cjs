'use strict'
// Follows the robot while it drives, so Sweep can learn a floor whose outline is not
// reported. It reads positions and the job state. It never sends a robot command.
const EVERY=3000,LONGEST=4*3600000,FLUSH=60000
const driving=state=>['clean','cleaning','working','goCharging','goCharge'].includes(state)
// `read(name,args)` asks the robot, `state()` returns the job state and `save(mid,points,separate)` keeps points.
// A separate batch starts after a gap or new run. Routine flushes can still be joined.
function recorder({read,state,save,timestamp=(_,at)=>at,flushMs=FLUSH,every=EVERY,now=Date.now,wait=ms=>new Promise(done=>setTimeout(done,ms).unref())}){
 let current=null
 async function follow(session){
  const began=now();let batches=[],mid=null,misses=0,turn=0,flushed=began,separate=true
  const flush=()=>{
   for(const batch of batches)try{save(mid,batch.points,batch.separate)}catch{separate=true}
   batches=[];flushed=now()
  }
  while(!session.stopped&&now()-began<LONGEST){
   const at=now()
   try{
    const pos=await read('getPos_V2',{mid:'0',type:['chargePos','deebotPos']}),robot=pos?.deebotPos
    if(session.stopped)break
    misses=0
    const floor=pos?.mid==null?'0':String(pos.mid),valid=[undefined,0,'0',false].includes(robot?.invalid)&&[robot?.x,robot?.y].every(v=>Number.isFinite(v)&&Math.abs(v)<100000)
    if(floor!==mid){flush();separate=true;mid=floor}
    if(valid&&mid!=='0'){
     if(separate||!batches.length)batches.push({points:[],separate})
     batches.at(-1).points.push({x:robot.x,y:robot.y,at:timestamp(pos,at)})
     separate=false
    }else separate=true
   }catch{if(session.stopped||++misses>=5)break;separate=true}
   // Every fifth reading, make sure that the robot is still on its way.
   if(++turn%5===0){
    let s=await state().catch(()=>null)
    if(session.stopped)break
    // One missing status is not a finished job. Pause sampling until the
    // next status read confirms motion. Never retry a physical command.
    if(s==null||s==='unknown'){
     separate=true;await wait(every)
     if(session.stopped||now()-began>=LONGEST)break
     s=await state().catch(()=>null)
    }
    if(session.stopped||!driving(s))break
   }
   if(now()-flushed>=flushMs)flush()
   await wait(Math.max(0,every-(now()-at)))
  }
  if(!session.dropped)flush()
 }
 return {
  start(){if(current)return current.done;const session=current={stopped:false,dropped:false};session.done=follow(session).finally(()=>{if(current===session)current=null});return session.done},
  // `drop` also forgets points that were not saved yet, for example at sign-out.
  stop(drop=false){if(current){current.stopped=true;current.dropped=drop;current=null}},
  get active(){return !!current}
 }
}
module.exports={recorder,driving}
