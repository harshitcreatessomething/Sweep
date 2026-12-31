// Translate presentation only. Form values, room names, wire commands, SVG
// labels, control tickets and the status frame keep their original values.
;(()=>{
 const table=/*SWEEP_TEXT*/
 const codes=['en','fr','es','de','hi','gu']
 const picker=document.createElement('select')
 picker.id='language'
 picker.setAttribute('aria-label','Language')
 for(const [index,label] of ['English','Français','Español','Deutsch','हिन्दी','ગુજરાતી'].entries()){
  picker.add(new Option(label,codes[index]))
 }
 const short=document.createElement('span')
 short.id='languageCode';short.setAttribute('aria-hidden','true')
 document.querySelector('.logo').after(short,picker)
 let locale='en',column=-1,rules=new Intl.PluralRules('en')
 const originals=new WeakMap()
 const lookup=key=>Object.hasOwn(table,key)&&column>=0?table[key][column]:key
 const count=(n,one,many)=>{
  const noun=rules.select(n)==='one'?one:many
  return lookup('{0} '+noun).replace('{0}',Number(n).toLocaleString(locale))
 }
 window.sweepCount=count
 // Insert private values only after translation, never as a second lookup.
 window.sweepPhrase=(key,...args)=>lookup(key).replace(/\{(\d+)\}/g,(_,i)=>args[i])
 const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
 const pattern=Object.keys(table).filter(k=>!k.includes('{')&&k.length<200)
  .sort((a,b)=>b.length-a.length).map(escape).join('|')
 // Insert durations and estimates as a unit. Languages can put a number
 // before or after its label, and change the order of the placeholders.
 const formats=Object.keys(table).filter(k=>k.includes('{0}')&&
  /^(About |No time estimate|For |usually every |Map with |Last seen |\{0\}% from |\{0\} (of |days ago|without |m² |min |s$|selected$))/.test(k))
  .sort((a,b)=>b.length-a.length).map(key=>{
   const source=key.split(/\{\d+\}/).map(escape).join('([0-9]+(?:[.:][0-9]+)?)')
   return {key,source,read:new RegExp('^'+source+'$')}
  })
 const templates=formats.map(f=>f.source.replaceAll('([0-9]', '(?:[0-9]')).join('|')
 const amounts='(\\d+) (cleaning run|room|doorway crossing|crossing|run|turn|second|minute|hour)s?'
 // A key such as “. Cube reports” starts with its own full stop, right after a word.
 const pieces=new RegExp('(^|[^a-zA-Z]|(?=[.]))(?:('+templates+')|'+amounts+'|('+pattern+'))(?=$|[^a-zA-Z])','gi')
 function translate(text){
  if(column<0)return text
  const label=text.trim()
  if(Object.hasOwn(table,label))return text.replace(label,()=>lookup(label))
  const profile=/^(Quiet|Normal|Max) suction · (Low|Mid|High) water · ([12]) pass(?:es)?$/.exec(label)
  if(profile)return [lookup(profile[1]+' suction'),lookup(profile[2]+' water'),
   count(Number(profile[3]),'pass','passes')].join(' · ')
  // A dynamic label can contain a count and several independent status lines.
  return text.replace(pieces,(match,space,template,n,unit,k)=>{
   if(template){
    for(const {key,read} of formats){
     const found=read.exec(template)
     if(found)return space+lookup(key).replace(/\{(\d+)\}/g,(_,i)=>found[Number(i)+1])
    }
    return match
   }
   if(n!==undefined)return space+count(Number(n),unit,unit+'s')
   const exact=Object.hasOwn(table,k)?k:k[0].toUpperCase()+k.slice(1)
   return space+(Object.hasOwn(table,exact)?lookup(exact):k)
  })
 }
 window.sweepText=translate
 function display(el,text){
  if(column<0)return text
  if(el.closest('#inviteForm option,#zoneLayer'))return translate(text)
  if(el.matches('#familyList .remove')&&text.includes(' · ')){
   const pos=text.indexOf(' · ')
   return lookup(text.slice(0,pos))+text.slice(pos)
  }
  if(el.tagName==='CANVAS'&&text.startsWith('3D view of your floor. It shows ')){
   const words=zoneMarks.words(zoneMarks.list(floor),count)
   return window.sweepPhrase('3D view of your floor. It shows {0}, set in the Yeedi app. Drag or use the arrow keys to turn it. Use the room list to choose rooms.',words)
  }
  if(el.classList.contains('lastRun'))return translate(text)
  if(el.closest('#todayRooms b,#replayRooms li span,#choices button,#list .room b,#avoidList,#scoreRows span,#runList,option[value]:not([value=""]),#language option,#plan,#travel,#roomProfiles strong'))return text
  if(el.closest('#targets button'))return text.endsWith(' · Avoid')?text.slice(0,-8)+' '+lookup('· Avoid'):text
  // A status can end with the rooms of the job. Their names stay as the household wrote them.
  if(el.dataset.label&&text.startsWith(el.dataset.label)){
   const label=el.dataset.label
   return label.split(' · ').map(translate).join(' · ')+text.slice(label.length)
  }
  if(el.closest('#todayText,#zoneInfo,#areaCover,#replayPlanNote,#result,#legList,#leastCovered,#focusGaps,#coverageHint,#swapNotice,#scoreRows progress')){
   // Shield dynamic names even when a room is called “Stop” or “Cleaning”.
   const labels=[...new Set((cover.rooms||[]).flatMap(r=>[names(r.id),...(floor?.edits?.[r.id]?.names||[])])
    .filter(Boolean))].sort((a,b)=>b.length-a.length)
   if(labels.length){
    const match=new RegExp('('+labels.map(escape).join('|')+')','g')
    return text.split(match).map((s,i)=>i%2?s:translate(s)).join('')
   }
  }
  return translate(text)
 }
 function refresh(node,attr){
  const el=attr?node:node.parentElement
  if(!el||!el.isConnected||el.closest('script,style,[translate="no"]'))return
  if(el.closest('textarea')&&attr!=='aria-label')return
  const value=attr?el.getAttribute(attr):node.data
  if(!value||!value.trim())return
  const keys=originals.get(node)||{}
  const last=keys[attr]
  const raw=last?.shown===value?last.raw:value
  // A drawing's fixed description is translatable. Its room labels stay verbatim.
  const shown=attr==='aria-label'&&el.matches('svg')?translate(raw):display(el,raw)
  keys[attr]={raw,shown}
  originals.set(node,keys)
  if(shown!==value){
   if(attr)el.setAttribute(attr,shown)
   else node.data=shown
  }
 }
 const attributes=['aria-label','aria-valuetext','placeholder','title']
 function render(root){
  if(root.nodeType===3){refresh(root);return}
  if(root.nodeType!==1||root.matches('script,style'))return
  if(root.matches('svg:not(#weekChart)')){
   if(root.hasAttribute('aria-label'))refresh(root,'aria-label')
   if(root.id==='plan')for(const zone of root.querySelectorAll('#zoneLayer [aria-label]'))refresh(zone,'aria-label')
   return
  }
  for(const attr of attributes)if(root.hasAttribute(attr))refresh(root,attr)
  for(const child of root.childNodes)render(child)
 }
 const observer=new MutationObserver(rows=>{
  if(column<0)return
  for(const row of rows){
   if(row.type==='attributes')refresh(row.target,row.attributeName)
   else if(row.type==='characterData')refresh(row.target)
   else for(const node of row.addedNodes)render(node)
  }
 })
 function change(code,save){
  const index=codes.indexOf(code)
  if(index<0)return false
  observer.disconnect()
  column=index-1;locale=code;rules=new Intl.PluralRules(code)
  document.documentElement.lang=code
  if(typeof historyLanguage==='function')historyLanguage()
  picker.value=code
  short.setAttribute('data-code',['EN','FR','ES','DE','हि','ગુ'][index])
  render(document.documentElement)
  observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributeFilter:attributes})
  /*LIVE_ONLY*/if(save){
   try{localStorage.setItem('sweep.language',code)}catch{}
   try{document.cookie='sweepLang='+code+'; Path=/; Max-Age=31536000; SameSite=Strict; Secure'}catch{}
  }/*END_LIVE*/
  return true
 }
 window.sweepLanguage=code=>change(code,true)
 picker.onchange=()=>{
  if(!change(picker.value,true))return
  /*LIVE_ONLY*/window.webkit?.messageHandlers?.sweepLanguage?.postMessage(picker.value)/*END_LIVE*/
 }
 let saved=document.documentElement.dataset?.demo
 /*LIVE_ONLY*/try{saved=localStorage.getItem('sweep.language')}catch{}/*END_LIVE*/
 const preferred=navigator.languages.map(l=>l.split('-')[0]).find(l=>codes.includes(l))
 change(codes.includes(saved)?saved:preferred||'en',false)
})()
