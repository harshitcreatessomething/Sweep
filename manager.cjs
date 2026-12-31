'use strict'
// Windows per-user installer and supervisor. No elevation or remote access.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net'),cp=require('node:child_process')
const root=path.join(process.env.LOCALAPPDATA||__dirname,'Sweep','Controller')
const home=path.join(root,'current'),previous=path.join(root,'previous'),stage=path.join(root,'staging')
const named='\\\\.\\pipe\\SweepController-'+crypto.createHash('sha256').update(root).digest('hex').slice(0,20)
const files=['zone.cjs','zone-marks.cjs','zone-test.cjs','push-check.cjs','model.cjs','floor-book.cjs','cleaning-history.cjs','studio.cjs','studio.html','studio-test.cjs','map-feed.cjs','geometry.cjs','push-test.cjs','readings.cjs','map-engine.cjs','map-store.cjs','recorder.cjs','floor.js','capabilities.cjs','inspect.cjs','coverage.cjs','study.cjs','adapters.cjs','floor-test.cjs','coverage-test.cjs','index.html','style.css','start-result.js','connection-doctor.js','app.js','server.cjs','vault.cjs','sensors.cjs','planner.cjs','package.json','package-lock.json','map-mock.cjs','map-test.cjs','planner-test.cjs','test.cjs','recovery-test.cjs','ui-test.cjs','http-test.cjs']
const hash=v=>crypto.createHash('sha256').update(v).digest('hex')
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const save=(f,v)=>{fs.writeFileSync(f+'.tmp',JSON.stringify(v));moveWithRetry(f+'.tmp',f)}
function moveWithRetry(from,to){
 for(let i=0;;i++){
  try{return fs.renameSync(from,to)}
  catch(e){
   if(!['EBUSY','EPERM','EACCES'].includes(e.code)||i>=6)throw e
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,60*(2**i))
  }
 }
}
function validate(pack){
 if(!Number.isSafeInteger(pack.version)||pack.version<6||!pack.files||!pack.sha)throw Error('Invalid update')
 for(const f of files)if(typeof pack.files[f]!=='string'||hash(pack.files[f])!==pack.sha[f])throw Error('Incomplete release')
 const publicKey=crypto.createPublicKey({key:Buffer.from(fs.readFileSync(path.join(__dirname,'publisher.txt'),'utf8'),'base64'),format:'der',type:'spki'})
 if(!crypto.verify(null,Buffer.from(JSON.stringify([pack.version,pack.sha])),publicKey,Buffer.from(pack.signature,'base64')))throw Error('Invalid publisher signature')
 return pack
}
function intact(dir){
 try{
  const p=validate(read(path.join(dir,'release.json')))
  return files.every(f=>hash(fs.readFileSync(path.join(dir,f)))===p.sha[f])&&fs.existsSync(path.join(dir,'node_modules','ecovacs-deebot','index.js'))&&(!p.sha.modules||p.sha.modules===tree(path.join(dir,'node_modules')))
 }catch{return false}
}
function run(cmd,args,cwd){
 const r=cp.spawnSync(cmd,args,{cwd,stdio:'inherit',timeout:180000,windowsHide:true})
 if(r.status!==0)throw Error('Sweep check failed. Check Node.js and your network.')
}
function tree(dir){
 const h=crypto.createHash('sha256')
 function walk(base){
  for(const f of fs.readdirSync(path.join(dir,base)).sort()){
   const name=path.join(base,f),target=path.join(dir,name),stat=fs.lstatSync(target)
   if(stat.isSymbolicLink())throw Error('Unexpected dependency link')
   if(stat.isDirectory())walk(name)
   else h.update(JSON.stringify([name.replaceAll('\\','/'),hash(fs.readFileSync(target))]))
  }
 }
 walk('');return h.digest('hex')
}
function prepare(pack){
 validate(pack)
 fs.rmSync(stage,{recursive:true,force:true});fs.mkdirSync(stage,{recursive:true})
 for(const f of files)fs.writeFileSync(path.join(stage,f),pack.files[f])
 save(path.join(stage,'release.json'),pack)
 const offline=path.join(__dirname,'offline')
 if(pack.sha.modules&&fs.existsSync(offline)&&tree(offline)===pack.sha.modules){
  fs.cpSync(offline,path.join(stage,'node_modules'),{recursive:true})
 }else run(process.env.ComSpec,['/d','/s','/c','npm ci --ignore-scripts --no-fund --no-audit --prefer-offline'],stage)
 for(const f of ['app.js','server.cjs','vault.cjs'])run(process.execPath,['--check',f],stage)
 for(const f of ['studio-test.cjs','push-test.cjs','zone-test.cjs','map-test.cjs','floor-test.cjs','coverage-test.cjs','planner-test.cjs','test.cjs','recovery-test.cjs','ui-test.cjs','http-test.cjs'])run(process.execPath,[f],stage)
 if(!intact(stage))throw Error('Sweep integrity check failed')
}
function promote(){
 if(!intact(stage))throw Error('Unverified update')
 if(intact(home)){fs.rmSync(previous,{recursive:true,force:true});moveWithRetry(home,previous)}
 else fs.rmSync(home,{recursive:true,force:true})
 try{moveWithRetry(stage,home)}catch(e){if(intact(previous))moveWithRetry(previous,home);throw e}
}
function repair(){
 if(intact(home))return
 if(intact(stage))return promote()
 if(intact(previous)){fs.rmSync(home,{recursive:true,force:true});moveWithRetry(previous,home);return}
 prepare(read(path.join(root,'baseline.json')));promote()
}
function links(remove=false){
 const script=`$ErrorActionPreference='Stop'
 $shell=New-Object -ComObject WScript.Shell
 foreach($entry in @('Desktop|Sweep|open','Startup|Sweep Controller|start','Programs|Sweep - Uninstall|uninstall')){
 $a=$entry.Split('|')
 $p=Join-Path ($shell.SpecialFolders.Item($a[0])) ($a[1]+'.lnk')
 if($env:SW_REMOVE -eq '1'){if(Test-Path -LiteralPath $p){$old=$shell.CreateShortcut($p);if($old.Arguments.Contains($env:SW_MANAGER)){Remove-Item -LiteralPath $p}};continue}
 $lnk=$shell.CreateShortcut($p)
 if((Test-Path -LiteralPath $p) -and !$lnk.Arguments.Contains($env:SW_MANAGER)){throw 'Shortcut already exists'}
 $lnk.TargetPath=$env:SW_NODE
 $lnk.Arguments='"'+$env:SW_MANAGER+'" '+$a[2]
 $lnk.WorkingDirectory=$env:LOCALAPPDATA
 if($a[2] -ne 'uninstall'){$lnk.WindowStyle=7}
 $lnk.Description='Sweep vacuum controller'
 $lnk.Save()
 }`
 cp.execFileSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',script],{env:{...process.env,SW_NODE:process.execPath,SW_MANAGER:path.join(root,'manager.cjs'),SW_REMOVE:remove?'1':'0'},stdio:'inherit'})
}
function signal(op){
 return new Promise(resolve=>{
  const c=net.connect(named,()=>c.write(op))
  c.setTimeout(6000,()=>{c.destroy();resolve(false)})
  c.on('error',()=>resolve(false));c.on('data',m=>{c.destroy();resolve(String(m)==='ok')})
 })
}
function browse(url){cp.spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true})}
function manage(open){
 let safe=false,pending=false,safetyAt=0,robot,url,stopping=false,misses=0,failures=0,readyAt=0,restart,lastUse=Date.now(),updating=false
 const ipc=net.createServer(c=>{
  c.on('error',()=>{});c.setTimeout(5000,()=>c.destroy())
  c.once('data',buf=>{
   const op=String(buf)
   if(op==='stop'){stopping=true;clearTimeout(restart);ipc.close();const done=()=>{c.end('ok',()=>process.exit(0))};if(robot&&robot.exitCode===null&&robot.connected){robot.once('exit',done);robot.kill()}else done();return}
   if(op==='open'){if(url)browse(url);else open=true}
   c.end('ok')
  })
 })
 function launch(){
  if(stopping)return
  try{
   repair()
   robot=cp.fork(path.join(home,'server.cjs'),[],{cwd:home,env:{...process.env,SWEEP_MANAGED:'yes'},stdio:['ignore','ignore','ignore','ipc']})
   readyAt=0;misses=0;safe=false;pending=false
   robot.on('message',m=>{
    if(m.ready){url=m.ready;readyAt=Date.now();if(open){open=false;browse(url)}}
    if(m.heartbeat)misses=0
    if(m.activity)lastUse=Date.now()
    if(typeof m.pending==='boolean')pending=m.pending
    if(typeof m.safe==='boolean'){safe=m.safe;safetyAt=Date.now()}
    if(m.activity){safe=false;safetyAt=0}
   })
   robot.on('error',()=>{})
   robot.on('exit',()=>{
    url=null;if(stopping)return
    if(readyAt&&Date.now()-readyAt>90000)failures=0
    failures++
    if(failures===3){
     try{const version=read(path.join(home,'release.json')).version
      if(version>read(path.join(root,'baseline.json')).version)fs.writeFileSync(path.join(root,'failed-'+version),new Date().toISOString())
     }catch{}
     try{
      if(intact(previous)){fs.rmSync(home,{recursive:true,force:true});moveWithRetry(previous,home)}
      else{prepare(read(path.join(root,'baseline.json')));promote()}
     }catch{}
    }
    restart=setTimeout(launch,Math.min(300000,1500*2**Math.min(8,failures)))
   })
  }catch{console.error('Repair pending. Retrying in five minutes.');restart=setTimeout(launch,300000)}
 }
 ipc.on('error',e=>{if(e.code==='EADDRINUSE')signal(open?'open':'start').finally(()=>process.exit());else throw e})
 ipc.listen(named,()=>{
  console.log('Sweep is running. Use the desktop shortcut to open it. Close this window to stop it.')
  launch()
  setInterval(()=>{if(robot?.connected&&++misses>=5)robot.kill()},15000)
  function idle(){return safe&&!pending&&Date.now()-safetyAt<90000&&Date.now()-lastUse>180000}
  let due=Date.now()+240000
  async function check(){
   if(Date.now()<due||stopping||updating||!idle()||!robot?.connected)return
   due=Date.now()+1800000
   updating=true
   try{
    const drop=path.join(root,'updates','release.json')
    const current=read(path.join(home,'release.json')).version
    const candidate=fs.existsSync(drop)?validate(read(drop)):null
    const p=candidate?.version>current?candidate:await release()
    if(!p||fs.existsSync(path.join(root,'failed-'+p.version)))return
    if(!p||!idle()||p.version<=read(path.join(home,'release.json')).version)return
    prepare(p)
    await new Promise(resolve=>setTimeout(resolve,1000));if(!idle()||stopping||!robot?.connected)return
    const child=robot
    child.prependOnceListener('exit',()=>{if(!stopping)try{promote()}catch{}})
    child.kill()
   }catch{console.log('Update postponed. Current version retained.')}finally{updating=false}
  }
  setInterval(check,30000)
 })
}
async function release(){
 const response=await fetch('https://raw.githubusercontent.com/harshitcreatessomething/Sweep/main/updates/release.json',{redirect:'error',signal:AbortSignal.timeout(20000),cache:'no-store'})
 if(response.status===404)return null
 if(!response.ok)throw Error('Update unavailable')
 let size=0;const parts=[]
 for await(const bytes of response.body){
  size+=bytes.length;if(size>2000000)throw Error('Release too large')
  parts.push(bytes)
 }
 return validate(JSON.parse(Buffer.concat(parts).toString('utf8')))
}
async function main(op){
 if(process.platform!=='win32'||!process.env.LOCALAPPDATA)throw Error('Install on Windows with Node.js 24.')
 if(+process.versions.node.split('.')[0]<22)throw Error('Please install Node.js 24 LTS.')
 if(op==='install'&&process.env.LOCALAPPDATA.includes('#!sandbox'))throw Error('Run Install.cmd from Windows Explorer for normal per-user installation.')
 if(op==='install'||op==='portable'){
  fs.mkdirSync(root,{recursive:true})
  const pack=validate(read(path.join(__dirname,'release.json')))
  prepare(pack)
  await signal('stop')
  promote()
  save(path.join(root,'baseline.json'),pack)
  fs.copyFileSync(__filename,path.join(root,'manager.cjs'))
  fs.copyFileSync(path.join(__dirname,'publisher.txt'),path.join(root,'publisher.txt'))
  if(pack.sha.modules){
   const offline=path.join(root,'offline')
   fs.rmSync(offline,{recursive:true,force:true})
   fs.cpSync(path.join(home,'node_modules'),offline,{recursive:true,force:true})
  }
  fs.mkdirSync(path.join(root,'updates'),{recursive:true})
  if(op==='portable'){console.log('Portable controller prepared');return}
  links()
  console.log('Installed. Opening Sweep.')
  cp.execFileSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',"$p=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Sweep.lnk'; Start-Process -FilePath $p"])
 }else if(op==='uninstall'){
  const rl=require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout})
  const answer=await rl.question('Remove Sweep, its startup shortcut and saved login? Type YES: ');rl.close()
  if(answer!=='YES')return
  await signal('stop');links(true)
  for(const f of ['yeedi.dpapi','yeedi.dpapi.tmp'])fs.rmSync(path.join(root,'..',f),{force:true})
  for(const f of ['current','previous','staging','offline','outlines.dpapi','outlines.dpapi.tmp','floor-maps.dpapi','floor-maps.dpapi.tmp','floor-maps.dpapi.damaged','personal-plan.dpapi','priority.dpapi','priority.dpapi.tmp','favorite.dpapi','favorite.dpapi.tmp','recent-route.dpapi','recent-route.dpapi.tmp','monitor-history.json','monitor-history.json.tmp','baseline.json','manager.cjs','publisher.txt'])fs.rmSync(path.join(root,f),{recursive:true,force:true})
 }else if(!await signal(op))manage(op==='open')
}
if(require.main===module)main(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1})
module.exports={validate,intact,repair,prepare,promote,files,hash,release,tree}
