// Today card, last run per room, time estimate, weekly totals and part care.
// It only reads what the page already has. Nothing here sends a command.
let runLog=null,shownToday,shownWeeks,duePlan=[]
const todayCard=document.createElement('section')
todayCard.id='today'
todayCard.innerHTML=`<h2>Today</h2><p id="todayText"></p>
<button class="secondary" id="planDue" hidden>Plan these rooms</button>
<details id="todayWhy" hidden><summary>Why these rooms</summary><ul id="todayRooms"></ul></details>
<small id="todayNote"></small>`
cleanPane.prepend(todayCard)
const weekCard=document.createElement('section')
weekCard.id='weekSummary';weekCard.hidden=true
weekCard.innerHTML=`<h2>Cleaning by week</h2><dl id="weekTotals"></dl>
<h3>Minutes per week</h3><svg id="weekChart" viewBox="0 0 320 128" role="img"></svg>
<details><summary>Numbers for each week</summary><ul id="weekList"></ul></details>
<small>Only runs that Sweep saw, from the latest 30 on this floor. Runs while Sweep was asleep are missing, and partial runs may be short.</small>`
$('cleaningHistory').before(weekCard)
const careCard=document.createElement('section')
careCard.id='care';careCard.hidden=true
careCard.innerHTML='<h3>Care</h3><ol id="careList"></ol><small>Turn the Cube off before you handle its parts. Sweep can’t reset these counts.</small>'
$('reports').before(careCard)
// Route chips say when each room was last run, and how long the choice may take.
const routeTime=document.createElement('p')
routeTime.id='routeTime';routeTime.hidden=true
$('targets').after(routeTime)
function setText(el,text){if(el.textContent!==text)el.textContent=text}
function roomSize(id){
 const room=floor?.previous?null:floor?.rooms?.find(r=>String(r.room)===id&&r.closed)
 return room?area(room.points):null
}
function noteLast(button,id){
 const title=button.querySelector('b')
 let note=title.querySelector('.lastRun')
 if(!runLog){note?.remove();return}
 if(!note){note=document.createElement('small');note.className='lastRun';title.append(note)}
 setText(note,insights.lastText(insights.roomRecord(runLog,id,Date.now())))
}
function annotateRooms(){
 const list=$('list').children,chips=$('targets').children
 floor?.rooms.forEach((r,i)=>{if(list[i])noteLast(list[i],String(r.room))})
 cover.rooms?.forEach((r,i)=>{if(chips[i])noteLast(chips[i],r.id)})
 routeTime.hidden=!runLog||!chosen.length
 if(!routeTime.hidden)setText(routeTime,insights.estimateText(insights.estimate(runLog,chosen.map(roomSize))))
}
function showToday(){
 const connected=cover.rooms?.map(r=>r.id)||[]
 const ids=connected.length?connected:floor?.rooms?.map(r=>String(r.room))||[]
 const found=runLog&&ids.length?insights.today(runLog,ids,Date.now()):null
 duePlan=(found?.due||[]).map(r=>r.id).filter(id=>connected.includes(id)&&!avoided.has(id)).slice(0,12)
 let text,time='',rows=[]
 if(!runLog)text='Waiting for your Cube to confirm this floor.'
 else if(!found)text='Waiting for your rooms.'
 else if(found.state==='empty')text='Not enough history yet. Suggestions start after Sweep sees a run.'
 else if(found.state==='none')text='No rooms are due.'+(found.unseen.length?' Not seen yet: '+insights.listText(found.unseen.map(names))+'.':'')
 else{
  text=insights.listText(found.due.map(r=>names(r.id)))+(found.due.length===1?' is due.':' are due.')
  rows=found.due.slice(0,4).map(r=>[names(r.id),insights.lastText(r)+' · '+(r.own?'usually every '+(Math.round(r.usual)===1?'day':Math.round(r.usual)+' days'):'due after 7 days until Sweep learns its pattern')])
  if(duePlan.length){
   time=insights.estimateText(insights.estimate(runLog,duePlan.map(roomSize)))
   if(duePlan.length<found.due.length)time=(duePlan.length===1?'For 1 room you can plan: ':'For '+duePlan.length+' rooms you can plan: ')+time
  }
 }
 const view=JSON.stringify([text,time,rows,duePlan.length,!!runLog])
 if(view===shownToday)return
 shownToday=view
 $('todayText').textContent=time?text+' '+time:text
 $('todayRooms').replaceChildren(...rows.map(([name,detail])=>{
  const item=document.createElement('li'),title=document.createElement('b'),small=document.createElement('small')
  title.textContent=name;small.textContent=detail;item.append(title,small);return item
 }))
 $('planDue').hidden=!duePlan.length;$('todayWhy').hidden=!rows.length
 $('todayNote').textContent=found?'From runs Sweep saw. Some may be missing.':''
}
function firstWeekday(){
 try{
  const locale=new Intl.Locale(navigator.language)
  const day=(locale.getWeekInfo?.()||locale.weekInfo)?.firstDay
  return day?day%7:1
 }catch{return 1}
}
function shortDate(t){return new Date(t).toLocaleDateString(document.documentElement.lang,{month:'short',day:'numeric'})}
function chartShape(tag,attrs,text){
 const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
 for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v)
 if(text!==undefined)el.textContent=text
 $('weekChart').append(el);return el
}
function showWeeks(){
 weekCard.hidden=!runLog
 if(!runLog){shownWeeks=undefined;$('weekTotals').replaceChildren();$('weekChart').replaceChildren();$('weekList').replaceChildren();return}
 const all=insights.weeks(runLog,Date.now(),firstWeekday())
 const view=JSON.stringify([document.documentElement.lang,all])
 if(view===shownWeeks)return
 shownWeeks=view
 $('weekTotals').replaceChildren(...[['This week',all.at(-1)],['Last week',all.at(-2)]].flatMap(([label,week])=>{
  const term=document.createElement('dt'),value=document.createElement('dd')
  term.textContent=label;value.textContent=insights.weekText(week);return [term,value]
 }))
 const spoken=all.map(w=>'Week of '+shortDate(w.start)+': '+insights.weekText(w))
 $('weekList').replaceChildren(...spoken.map(line=>{const item=document.createElement('li');item.textContent=line;return item}))
 const chart=$('weekChart'),most=Math.max(1,...all.map(insights.minutes))
 chart.replaceChildren()
 chart.setAttribute('aria-label','Minutes per week, oldest first. '+spoken.join('. '))
 chartShape('path',{d:'M0 104H320',class:'axis'})
 let labelled=false
 all.forEach((week,i)=>{
  const x=20+i*40,value=insights.minutes(week),height=value?Math.max(3,Math.round(78*value/most)):0
  if(height){
   const r=Math.min(4,height),bar=chartShape('path',{class:'bar',d:'M'+(x-11)+' 104v'+(r-height)+'q0 '+-r+' '+r+' '+-r+'h'+(22-2*r)+'q'+r+' 0 '+r+' '+r+'v'+(height-r)+'Z'})
   const title=document.createElementNS(chart.namespaceURI,'title')
   title.textContent=spoken[i];bar.append(title)
  }
  // Number the two newest weeks and the tallest. The list below has the rest.
  const tallest=!labelled&&value===most
  if(tallest)labelled=true
  if(!week.known)chartShape('text',{x,y:98},'–')
  else if(tallest||i>=all.length-2)chartShape('text',{x,y:98-height,class:'value'},week.noTime&&week.noTime===week.runs?'?':value)
  chartShape('text',{x,y:120},new Date(week.start).toLocaleDateString(document.documentElement.lang,{month:'numeric',day:'numeric'}))
 })
}
function showCare(values){
 const parts=insights.care(values)
 careCard.hidden=!parts.length
 $('careList').replaceChildren(...parts.map(part=>{
  const item=document.createElement('li'),title=document.createElement('b'),state=document.createElement('span'),text=document.createElement('p')
  title.textContent=part.name
  state.textContent=part.left+'% left'+(part.soon?' · Replace soon':'')
  if(part.soon)item.dataset.soon=''
  text.textContent=part.text
  item.append(title,state,text);return item
 }))
}
function showInsights(){showToday();showWeeks();annotateRooms()}
$('planDue').onclick=()=>{
 const ids=[...duePlan]
 if(!ids.length)return
 view(1,true)
 chosen=ids;clearPlan();routes(false)
 $('result').textContent=$('baseRoom').value?'Review these rooms, then compare routes. No cleaning started.':'Choose where to start and finish, then compare routes. No cleaning started.'
 $('routeView').scrollIntoView({block:'nearest'})
}
// Both lists are rebuilt whole, so follow them rather than every place that draws them.
for(const id of ['list','targets'])new MutationObserver(showInsights).observe($(id),{childList:true})
