'use strict'
// Offline source inspection. Never import any code from the checkout.
const fs=require('node:fs'),path=require('node:path')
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
 const helper=read('bumper/mqtt/helper_bot.py')
 const legacy=read('bumper/mqttserver.py')
 if(!source&&!legacy)throw Error()
 const model=id=>rows.filter(x=>x.classid===id)
 const cube=model('delg6a'),plain=model('6r6dbt')
 const exact=cube.length===1&&cube[0].product?.model==='CC_BLACK_INT'
 const docs=read('docs/reference/models.md')
 const working=docs.match(/^## Reported working\s*\n([\s\S]*?)(?=^## |(?![\s\S]))/m)?.[1]
 const candidate=exact&&helper.includes('iot/atr/+/+/+/+/+')&&read('tests/mqtt/mqtt_util.py').includes('/{device_class}/{resource}/j')
 const settings=read('bumper/utils/settings.py')
 return {
  source:candidate?'candidate':'insufficient evidence',
  blackCubeCatalog:exact,
  sharedLayout:exact&&plain.length===1&&!!plain[0].product?.UILogicId&&plain[0].product.UILogicId===cube[0].product.UILogicId,
  classInWorkingTable:working?/\bdelg6a\b/i.test(working):null,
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
