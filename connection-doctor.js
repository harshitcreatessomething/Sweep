'use strict'
// Which link of "this phone > Sweep server > Yeedi cloud > Cube" is broken, from
// facts the page already has. It never sends a request. A link is only marked
// working or broken when the facts show it. Nothing private goes in or out.
function doctorRecord(facts,reply,now){
 const {op,status,json,error}=reply
 let kind='ok'
 if(!status)kind='none'
 else if(status>=500&&!json)kind='gateway'
 else if(status!==429&&(op==='read'||op==='session')){
  if(status>=500)kind='error'
  else if(status>=400&&status!==401)kind='refused'
 }
 const before=facts.request
 facts.request={kind,status,at:now,since:kind==='ok'?0:before&&before.kind!=='ok'?before.since:now}
 if(status===429)facts.rate={op,at:now}
 else if(facts.rate?.op===op&&status>=200&&status<300)delete facts.rate
 // A read that is refused restores the session by itself. Anything else has ended it.
 if(status===401&&op!=='read'&&facts.session==='ready')facts.session='expired'
 // Opening the Cube fails like this when no status comes back.
 if(op==='select'){
  if(status===400&&/battery reading|acknowledgement|gave no answer/i.test(error||''))facts.silent=now
  else if(status>=200&&status<300)delete facts.silent
 }
 if(['control','settings','firmware'].includes(op)){
  const lost=op==='control'?/no confirmation|unconfirmed|no acknowledgement|command cancelled|gave no answer/i.test(error||''):status===503&&json
  if(lost)facts.command={op,at:now}
  else if(status>=200&&status<300&&facts.command?.op===op)delete facts.command
 }
}
function doctorSession(facts,result){
 if(result.login){
  facts.session=result.expired||facts.session==='ready'||facts.session==='expired'?'expired':'none'
  delete facts.read;delete facts.command;delete facts.silent
 }else facts.session=result.verify?'none':'ready'
}
function doctorRead(facts,result,now){
 facts.session='ready'
 delete facts.silent
 facts.read={at:now,hasState:!!result.state,receiver:result.receiver,
  age:Number.isFinite(result.statusAgeMs)&&result.statusAgeMs>=0?result.statusAgeMs:null}
}
function diagnose(facts,now){
 const {request,read,rate,pending}=facts
 const answered=!!request&&request.kind!=='none'
 // The server samples the Cube once a minute. Three missed samples is old.
 const old=!!read&&read.age>150000
 const fresh=!!read&&read.hasState&&!old&&request?.kind==='ok'&&now-read.at<60000
 const make=(code,problem,links,title,text,next)=>({code,problem,links,title,text,next,
  immediate:['expired','rate','command'].includes(code)})
 const W='working',B='broken',U='unknown'
 const far=fresh?[W,W]:[U,U]
 const power=' If your Cube must stop now, use its power button.'
 if(facts.online===false)return make('offline',true,[B,U,U,U],'This phone is offline',
  'Your phone reports no network connection.','Turn on Wi-Fi or mobile data.'+power)
 if(facts.session==='expired')return make('expired',true,[answered?W:U,answered?W:U,U,U],'Sign in again',
  'Sweep could not resume your Yeedi sign-in.','Sign in with your Yeedi account again.'+power)
 if(rate&&now-rate.at<600000)return make('rate',true,[W,W,...far],'Too many requests',
  'Sweep is limiting requests for a short time.','Wait ten minutes, then try once.'+power)
 if(request?.kind==='gateway')return now-request.since<90000?
  make('waking',true,[W,B,U,U],'Sweep is waking up','The Sweep server is not ready yet. A sleeping free server can take about a minute.','Wait a minute. Keep this page open.'+power):
  make('down',true,[W,B,U,U],'Sweep server is not answering','The server has not been ready for over a minute.','Reload this page later.'+power)
 if(request?.kind==='none')return make('unreachable',true,[U,U,U,U],'Can’t reach Sweep',
  'No reply arrived. Sweep can’t tell if the problem is your internet or the Sweep server.','Open another website. If it loads, wait a minute and reload.'+power)
 if(request?.kind==='error')return make('server',true,[W,B,U,U],'Sweep server has a problem',
  'The server replied with an error.','Wait a minute, then reload.'+power)
 if(pending&&now-pending.at>8000)return pending.op==='session'?
  make('slow',true,[U,U,U,U],'Sweep is waking up','No reply yet. A sleeping free server can take about a minute.','Wait a minute. Keep this page open.'):
  make('slow',true,[U,U,U,U],'Waiting for Sweep','The reply is taking longer than usual.','Wait a moment. Check your Wi-Fi if this stays.'+power)
 if(request?.kind==='refused')return make('refused',true,[W,W,U,U],'Sweep couldn’t get an update',
  'The server replied but sent no Cube status. Sweep can’t tell why.','Reload this page. If it stays, sign out and sign in again.'+power)
 const silent=()=>make('silent',true,[W,W,U,U],'No status from your Cube',
  'Sweep is running and you are signed in. Sweep can’t tell if the problem is Yeedi’s cloud or the Cube.',
  (facts.waiting?'Don’t send the command again. ':'')+'Check that the Cube has power and Wi-Fi, then wait a few minutes.'+power)
 if(facts.silent&&now-facts.silent<120000)return silent()
 if(facts.session!=='ready'||!read)return make('checking',false,[answered?W:U,answered?W:U,U,U],'Checking the connection',
  'No Cube status yet.','Sign in and choose your Cube to check it.')
 const hold=facts.waiting?'Don’t send the command again. ':''
 if(!read.hasState)return silent()
 if(old)return make('stale',true,[W,W,U,U],'Cube status is old',
  'The last status is over two minutes old. Sweep can’t tell if the problem is Yeedi’s cloud or the Cube.',
  hold+'Check the Cube in person before you rely on this status.'+power)
 const lost=facts.command
 if(lost&&now-lost.at<120000){
  // Only a status sampled after the failure says anything about the links now.
  const since=fresh&&read.age!==null&&read.at-read.age>lost.at?[W,W]:[U,U]
  const what=lost.op==='settings'?'settings request':lost.op==='firmware'?'firmware check':'command'
  return make('command',true,[W,W,...since],'Your last '+what+' wasn’t confirmed',
   'Sweep got no confirmation from the Cube. It may or may not have acted.',
   'Check the Cube before you try again. If it is moving and should not be, press Stop or use its power button.')
 }
 return make('ok',false,[W,W,...(fresh?[W,W]:[U,U])],'Connection looks fine',
  facts.waiting?'A command is waiting for the Cube.':fresh?'Status is arriving from your Cube.':'Waiting for the next status.','Nothing to do.')
}
const doctorNames=['This phone','Sweep server','Yeedi cloud','Cube']
const doctorWords={working:'Working',broken:'Broken',unknown:'Not known'}
// Only the receiver's own fixed wording may be repeated.
function doctorReceiver(value){
 return ['Connecting','Listening for outlines','Receiving outlines','Reconnecting','Disconnected','Broker unavailable',
  'Broker sign-in rejected','Broker certificate rejected','Subscription rejected','Receiver off',
  'MQTT needs a verified CA · Checking map responses','Unsupported broker or device','Incomplete outline received',
  'Different floor ignored','Could not confirm active floor','Malformed push ignored'].includes(value)?value:null
}
function doctorMapNote(facts){
 const value=doctorReceiver(facts.read?.receiver)
 return /^(Reconnecting|Disconnected|Broker|Subscription)/.test(value||'')?'Live map updates from Yeedi are not connected.':''
}
// Built only from fixed words and numbers, so no email, ID, name, map, token or
// address can reach it.
function doctorReport(facts,result,now){
 const seconds=at=>Math.max(0,Math.round((now-at)/1000))+' s ago'
 const {request,read,command,rate}=facts
 const code=n=>Number.isInteger(n)&&n>=100&&n<600?' (HTTP '+n+')':''
 const op=value=>['session','read','control','settings','firmware','login','verify','select','diagnostics','route','zonePlan','edit','erase','restoreMap','logout'].includes(value)?value:'other'
 return ['Sweep connection report',
  'Time: '+new Date(now).toISOString(),
  'Result: '+result.title+' ['+result.code+']',
  ...result.links.map((state,i)=>doctorNames[i]+': '+doctorWords[state]),
  'Phone says online: '+(facts.online===false?'no':'yes'),
  'Sign-in: '+(['ready','expired','none'].includes(facts.session)?facts.session:'unknown'),
  'Last server reply: '+(request?(['ok','none','gateway','error','refused'].includes(request.kind)?request.kind:'other')+code(request.status)+', '+seconds(request.at):'none yet'),
  'Cube status: '+(!read?'none yet':!read.hasState?'not received':read.age===null?'age unknown':Math.round((read.age+now-read.at)/1000)+' s old'),
  'Live map: '+(doctorReceiver(read?.receiver)||'not known'),
  'Command waiting: '+(facts.waiting?'yes':'no'),
  ...(command?['Unconfirmed request: '+op(command.op)+', '+seconds(command.at)]:[]),
  ...(rate?['Request limit reached: '+op(rate.op)+', '+seconds(rate.at)]:[])].join('\n')
}
// The page side: one card where something is wrong, and one that stays in Checks.
function connectionDoctor({panel,checks,account,main,drive,view,waiting}){
 const facts={}
 let since=0,announced='ok'
 // Only these two are quick by nature. Others may rightly take long.
 const flying=new Set()
 const node=(tag,className,text)=>{const el=document.createElement(tag);el.className=className;if(text)el.textContent=text;return el}
 const put=(el,text)=>{if(el.textContent!==text)el.textContent=text}
 function card(kind){
  const el=node('section','doctor '+kind),title=node('h3',''),chain=node('ol','doctorChain')
  chain.setAttribute('aria-label','Connection from this phone to your Cube')
  const links=doctorNames.map(name=>{const li=node('li',''),state=node('b','');li.append(node('span','',name),state);chain.append(li);return [li,state]})
  const text=node('p',''),next=node('p','doctorNext'),note=node('p','doctorNote'),copy=node('button','doctorCopy','Copy a report')
  const said=node('p','doctorSaid'),box=node('textarea','')
  copy.type='button';said.setAttribute('role','status');box.readOnly=true;box.rows=8;box.hidden=true
  box.setAttribute('aria-label','Connection report')
  copy.onclick=async()=>{
   const report=doctorReport(facts,now(),Date.now())
   try{await navigator.clipboard.writeText(report);box.hidden=true;said.textContent='Report copied.'}
   catch{box.value=report;box.hidden=false;box.focus();box.select();said.textContent='Select the text and copy it.'}
  }
  el.append(title,chain,text,next,note,copy,said,box)
  let code
  return {el,show(result){
   if(code!==result.code){code=result.code;said.textContent='';box.hidden=true}
   put(title,result.title);put(text,result.text);put(next,result.next);put(note,doctorMapNote(facts));note.hidden=!note.textContent
   links.forEach(([li,state],i)=>{li.dataset.state=result.links[i];put(state,doctorWords[result.links[i]])})
  }}
 }
 const home=card('doctorHome'),always=card('doctorChecks'),live=node('p','doctorLive')
 live.setAttribute('role','status')
 home.el.hidden=true
 const heading=checks.querySelector('#linkPart h2')
 if(heading)heading.after(always.el)
 else checks.prepend(always.el);document.body.append(live)
 const now=()=>{facts.online=navigator.onLine;facts.waiting=waiting();facts.pending=flying.values().next().value;return diagnose(facts,Date.now())}
 function render(){
  if(document.hidden){since=0;return}
  const result=now()
  since=result.problem?since||Date.now():0
  const wrong=result.problem&&(result.immediate||Date.now()-since>=6000)
  // Keep a card that someone is using until they move on.
  const shown=wrong||!home.el.hidden&&home.el.contains(document.activeElement)
  // Never move the steering screen's Brake, or any Stop, to make room.
  if(main.hidden){if(home.el.parentNode!==account)account.querySelector('#erasedNote').after(home.el)}
  else if(view()===4){if(home.el.previousSibling!==drive)drive.after(home.el)}
  else if(home.el.previousSibling!==panel)panel.after(home.el)
  home.el.hidden=!shown||!main.hidden&&view()===2
  if(shown)home.show(result)
  always.show(result);checks.dataset.problem=String(result.problem)
  const state=wrong?result.code:result.problem?announced:'ok'
  if(state!==announced){announced=state;put(live,wrong?result.title+'. '+result.text+' '+result.next:'Connection is back.')}
 }
 setInterval(render,1000)
 window.addEventListener('online',render);window.addEventListener('offline',render)
 render()
 return {
  render,
  watch(op,request){
   const sent={op,at:Date.now()}
   if(op==='session'||op==='read')flying.add(sent)
   const record=(status,json,error)=>{flying.delete(sent);doctorRecord(facts,{op,status,json,error},Date.now());render()}
   return request.then(response=>{
    const json=/json/.test(response.headers?.get('content-type')||'')
    if(json&&!response.ok&&(op==='control'||op==='select'))response.clone().json().then(data=>record(response.status,true,data.error),()=>record(response.status,true))
    else record(response.status,json)
    return response
   },error=>{record(0);throw error})
  },
  session(result){doctorSession(facts,result);render()},
  read(result){doctorRead(facts,result,Date.now());render()}
 }
}
