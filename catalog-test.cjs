'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {inspect}=require('./local-check.cjs')
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-catalog-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 function write(name,text){
  const p=path.join(root,name)
  fs.mkdirSync(path.dirname(p),{recursive:true})
  fs.writeFileSync(p,text)
 }
 write('bumper/web/static_api/productIotMap.json',JSON.stringify([{classid:'delg6a',product:{model:'CC_BLACK_INT'}}]))
 return {write,report:()=>inspect(root)}
}
test('Python comments and docstrings cannot establish Bumper compatibility or options',t=>{
 const {write,report}=fixture(t)
 const helper='bumper/mqtt/helper_bot.py',util='tests/mqtt/mqtt_util.py'
 write(helper,'  # subscribe("iot/atr/+/+/+/+/+")\r\n"""Example:\niot/atr/+/+/+/+/+\n"""')
 write(util,'topic = f"/{device_class}/{resource}/j"')
 write('bumper/utils/settings.py','prefix = "#"  # BUMPER_PROXY_MQTT\n# BUMPER_PROXY_WEB\n"""SYNC_TIMEZONE"""')
 assert.equal(report().source,'insufficient evidence')
 assert.deepEqual(report().forwardingOptions,[])
 assert.equal(report().automaticClockOption,false)
 write(helper,'subscribe("iot/atr/+/+/+/+/+") # real')
 write(util,'topic = "#" # /{device_class}/{resource}/j')
 assert.equal(report().source,'insufficient evidence')
 write(util,'topic = f"/{device_class}/{resource}/j"')
 assert.equal(report().source,'candidate')
})
test('working status excludes hidden Markdown, fenced examples and unrelated notes',t=>{
 const {write,report}=fixture(t),file='docs/reference/models.md'
 const text='## Reported working\n<!--\n| Cube | delg6a |\n-->\n~~~\n| Cube | delg6a |\n~~~\n| Other | xyz | see delg6a |\n'
 write(file,text)
 assert.equal(report().classInWorkingTable,false)
 write(file,text+'| Cube | `other`, `delg6a` | ok |\n')
 assert.equal(report().classInWorkingTable,true)
 write(file,'<!--\n## Reported working\n| Cube | delg6a |\n-->')
 assert.equal(report().classInWorkingTable,null)
})
