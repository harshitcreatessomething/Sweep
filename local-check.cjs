'use strict'
// Offline source inspection. Never import any code from the checkout.
const fs=require('node:fs'),path=require('node:path')
// Keep quoted MQTT paths, even after a quoted '#'. Skip Python comments and
// triple-quoted documentation conservatively. Never execute the inspected file.
function code(source){
 let quote='',start=0,out=[]
 for(let i=0;i<source.length;i++){
  const c=source[i]
  if(quote){
   if(c==='\\'){i++;continue}
   if(source.startsWith(quote,i)){
    i+=quote.length-1
    if(quote.length===3)start=i+1
    quote=''
   }
  }else if(c==='#'){
   out.push(source.slice(start,i))
   while(i<source.length&&!/[\r\n]/.test(source[i]))i++
   start=i
  }else if(c==='"'||c==="'"){
   quote=source.startsWith(c.repeat(3),i)?c.repeat(3):c
   if(quote.length===3){out.push(source.slice(start,i),' ');i+=2}
  }
 }
 if(quote.length!==3)out.push(source.slice(start))
 return out.join('')
}
function reported(markdown){
 let section=false,fence=''
 for(const line of markdown.replace(/<!--[\s\S]*?(?:-->|$)/g,' ').split(/\r?\n/)){
  const marker=line.trimStart().match(/^(?:`{3,}|~{3,})/)?.[0]
  if(fence){if(marker?.startsWith(fence)&&line.trim()===marker)fence='';continue}
  if(marker){fence=marker;continue}
  if(/^##\s/.test(line)){
   if(section)break
   section=line.trim()==='## Reported working'
  }
  if(!section)continue
  // The pinned model table has class IDs in its second column.
  const ids=line.trim().startsWith('|')?line.split('|',3)[2]:line
  if(ids?.split(',').some(id=>/^`?delg6a`?$/i.test(id.trim())))return true
 }
 return section?false:null
}
function inspect(root){
 if(!root)throw Error()
 function read(file){
  const p=path.join(root,file)
  try{
   const st=fs.lstatSync(p)
   if(!st.isFile()||st.size>5000000)throw Error()
   return fs.readFileSync(p,'utf8')
  }catch(e){if(e.code==='ENOENT')return '';throw e}
 }
 const source=read('bumper/web/static_api/productIotMap.json')
 const rows=JSON.parse(source||'[]')
 const helper=code(read('bumper/mqtt/helper_bot.py'))
 const legacy=code(read('bumper/mqttserver.py'))
 if(!source&&!legacy)throw Error()
 const model=id=>rows.filter(x=>x.classid===id)
 const cube=model('delg6a'),plain=model('6r6dbt')
 const exact=cube.length===1&&cube[0].product?.model==='CC_BLACK_INT'
 const docs=read('docs/reference/models.md')
 const candidate=exact&&helper.includes('iot/atr/+/+/+/+/+')&&code(read('tests/mqtt/mqtt_util.py')).includes('/{device_class}/{resource}/j')
 const settings=code(read('bumper/utils/settings.py'))
 return {
  source:candidate?'candidate':'insufficient evidence',
  blackCubeCatalog:exact,
  sharedLayout:exact&&plain.length===1&&!!plain[0].product?.UILogicId&&plain[0].product.UILogicId===cube[0].product.UILogicId,
  classInWorkingTable:reported(docs),
  forwardingOptions:['BUMPER_PROXY_MQTT','BUMPER_PROXY_WEB'].filter(k=>settings.includes(k)),
  automaticClockOption:settings.includes('SYNC_TIMEZONE'),
  runningConfiguration:'not inspected',hardware:'untested',cloudIndependence:'unverified'
 }
}
if(require.main===module){
 try{
  if(process.argv.length!==3)throw Error()
  console.log(JSON.stringify(inspect(process.argv[2]),null,2))
 }catch{console.error('Expected one local Bumper source directory. No code was executed from it.');process.exitCode=1}
}
module.exports={inspect}
