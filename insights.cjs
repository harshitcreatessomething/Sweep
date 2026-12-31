'use strict'
// What the run history can say about the home. Pure rules, shared by the page
// and the tests. A run is a report that a room was a target, never that it is clean.
const fallbackDays=7,minRateRuns=3,keptRuns=30,wholeHome=180

// Calendar days in the browser's zone. Counting hours would be off around a clock change.
function dayNumber(t){
 const d=new Date(t)
 return Math.round(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000)
}
const daysSince=(t,now)=>Math.max(0,dayNumber(now)-dayNumber(t))
const ago=days=>days===0?'today':days===1?'yesterday':days+' days ago'
function median(values){
 const sorted=[...values].sort((a,b)=>a-b),mid=sorted.length>>1
 return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2
}
// A run without room numbers counts for every room. Otherwise daily whole-home
// cleaning would leave every room due. A spot covers one rectangle, so it counts for none.
// Nor does a start that Sweep saw end within three minutes: nobody's home was cleaned in that.
const stopped=r=>!r.partial&&!(r.seconds>=wholeHome)
function roomRecord(history,id,now){
 const runs=history.filter(r=>r.rooms.length?r.rooms.includes(id):!r.spot&&!stopped(r))
 if(!runs.length)return {last:null,whole:false,days:null,usual:fallbackDays,own:false,due:false}
 const latest=runs.reduce((a,b)=>b.at>a.at?b:a)
 // Two runs on one day are one visit. A split record must not shrink the usual gap.
 const visits=[...new Set(runs.map(r=>dayNumber(r.at)))].sort((a,b)=>a-b)
 const gaps=visits.slice(1).map((day,i)=>day-visits[i])
 const own=gaps.length>=2,usual=own?median(gaps):fallbackDays
 const days=daysSince(latest.at,now)
 // A run naming the room on the same day says more than a whole-home record.
 const whole=!runs.some(r=>r.rooms.length&&dayNumber(r.at)===dayNumber(latest.at))
 return {last:latest.at,whole,days,usual,own,due:days>usual}
}
function lastText(record){
 if(record.last===null)return 'Not seen yet'
 return 'Last run '+ago(record.days)+(record.whole?' · whole home, rooms not reported':'')
}
// Most overdue first, measured against each room's own gap.
function today(history,ids,now){
 const rooms=ids.map(id=>({id,...roomRecord(history,id,now)}))
 const due=rooms.filter(r=>r.due).sort((a,b)=>b.days/b.usual-a.days/a.usual)
 const unseen=rooms.filter(r=>r.last===null).map(r=>r.id)
 return {state:unseen.length===rooms.length?'empty':due.length?'due':'none',due,unseen}
}
function listText(items,most=4){
 const shown=items.length>most?[...items.slice(0,most-1),items.length-most+1+' more']:items
 return shown.length<3?shown.join(' and '):shown.slice(0,-1).join(', ')+' and '+shown.at(-1)
}
// Seconds per square metre. Observed time covers only part of a run, while its
// area is the Cube's total, so the two do not make a rate.
function rates(history){
 return history.filter(r=>!r.observed&&!r.spot&&r.seconds>=60&&r.area>=1).map(r=>r.seconds/r.area).sort((a,b)=>a-b)
}
function quantile(sorted,q){
 const at=(sorted.length-1)*q,low=Math.floor(at)
 return sorted[low]+(sorted[Math.min(low+1,sorted.length-1)]-sorted[low])*(at-low)
}
// The middle half of this home's rates, so one odd run does not set the range.
function estimate(history,areas){
 const usable=rates(history)
 if(usable.length<minRateRuns)return {state:'few',runs:usable.length}
 if(!areas.length||!areas.every(a=>a>0))return {state:'area',runs:usable.length}
 const size=areas.reduce((sum,a)=>sum+a,0)
 return {state:'ok',runs:usable.length,low:Math.max(1,Math.floor(size*quantile(usable,.25)/60)),high:Math.max(1,Math.ceil(size*quantile(usable,.75)/60))}
}
function estimateText(e){
 if(e.state==='few')return 'No time estimate yet. It needs '+minRateRuns+' runs with time and area ('+e.runs+' so far).'
 if(e.state==='area')return 'No time estimate. The map has no size for every chosen room.'
 const range=e.low===e.high?e.low+(e.low===1?' minute':' minutes'):e.low+' to '+e.high+' minutes'
 return 'About '+range+', based on '+e.runs+' runs.'
}
// Local midnight at the start of a week. firstDay counts like getDay: 0 is Sunday.
function weekStart(t,firstDay,back=0){
 const d=new Date(t)
 return new Date(d.getFullYear(),d.getMonth(),d.getDate()-(d.getDay()-firstDay+7)%7-7*back).getTime()
}
// Oldest week first. When the list is full, weeks before its oldest run are unknown, not empty.
function weeks(history,now,firstDay=1,count=8){
 const oldest=history.length>=keptRuns?dayNumber(Math.min(...history.map(r=>r.at))):-Infinity
 const out=Array.from({length:count},(_,i)=>{
  const back=count-1-i,start=weekStart(now,firstDay,back)
  return {start,known:dayNumber(start)+7>oldest,runs:0,seconds:0,area:0,noTime:0,noArea:0}
 })
 const current=dayNumber(weekStart(now,firstDay))
 for(const run of history){
  const back=Math.max(0,Math.ceil((current-dayNumber(run.at))/7)),week=out[count-1-back]
  if(!week)continue
  week.runs++
  if(run.seconds===null)week.noTime++;else week.seconds+=run.seconds
  if(run.area===null)week.noArea++;else week.area+=run.area
 }
 return out
}
const minutes=week=>week.seconds>0?Math.max(1,Math.round(week.seconds/60)):0
function weekText(week){
 if(!week.known)return 'no record'
 if(!week.runs)return 'no runs seen'
 const without=(n,what)=>n?' ('+n+' without '+what+')':''
 return week.runs+(week.runs===1?' run':' runs')+' · '+
  (week.noTime===week.runs?'time unknown':minutes(week)+' min'+without(week.noTime,'time'))+' · '+
  (week.noArea===week.runs?'area unknown':Math.round(week.area)+' m²'+without(week.noArea,'area'))
}
// Keys are the part names from readings.cjs. No intervals: the Cube's own count decides.
const careSteps={
 'Main brush':'Take the brush out and cut away hair and thread. Replace it if the bristles are bent or worn.',
 'Side brush':'Pull off hair wound around its base. Replace it if the arms are bent or broken.',
 'Filter':'Tap the dust out over a bin. Wash it only if your manual allows it. Replace it if it is torn or stays clogged.',
 'Mop pad':'Take it off, rinse it and let it dry fully. Replace it if it is worn or stays dirty.',
 'Unit care':'Wipe the sensors, charging contacts and front wheel with a dry, soft cloth.',
 'Air freshener':'Replace the capsule when the scent is gone.'
}
// Least left first. The warning level matches the one in Robot checks.
function care(values){
 return Object.entries(values||{}).filter(([name,left])=>Object.hasOwn(careSteps,name)&&Number.isFinite(left))
  .sort((a,b)=>a[1]-b[1]).map(([name,left])=>({name,left,soon:left<=5,text:careSteps[name]}))
}
module.exports={dayNumber,daysSince,ago,roomRecord,lastText,today,listText,rates,estimate,estimateText,weekStart,weeks,minutes,weekText,care}
