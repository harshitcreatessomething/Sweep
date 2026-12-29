const {spawn}=require('child_process'),assert=require('assert/strict')
const p=spawn(process.execPath,['server.cjs'],{env:{...process.env,SWEEP_TEST:'1'}})
p.stderr.pipe(process.stderr);let passed=false;p.on('exit',()=>{if(!passed)process.exitCode=1});let buf=''
p.stdout.on('data',async d=>{
 buf+=d
 const link=buf.match(/http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]+/)?.[0]
 if(!link)return
 const u=new URL(link)
 try{
  assert.equal((await fetch(link)).status,200)
  assert.equal((await fetch(u.origin+'/bad')).status,403)
  const post=(origin,token)=>fetch(u.origin+'/api',{method:'POST',headers:{origin,'x-sweep-session':token,'content-type':'application/json'},body:'{"op":"restore"}'})
  assert.equal((await post(u.origin,'bad')).status,403)
  assert.equal((await post('https://invalid.test',u.pathname.slice(1))).status,403)
  assert.deepEqual(await (await post(u.origin,u.pathname.slice(1))).json(),{login:true})
  passed=true;console.log('Loopback and session checks passed')
 }finally{p.kill()}
})
setTimeout(()=>p.kill(),5000).unref()
