'use strict'
// SIMULATED Cube and Sweep's own controller with the real Bumper between them. Loopback only.
// It shows that the link speaks the same messages as a server that real robots are reported to
// work with. It says nothing about the Yeedi Cube. Bumper lets anyone send commands, so Sweep
// never uses it for a real robot. Start Bumper on 127.0.0.1 first, then:
//   node local-lab/bumper-link.cjs <Bumper's ca.crt> [port, 8883]
const fs=require('node:fs'),assert=require('node:assert/strict'),mqtt=require('mqtt')
const {cube,brain,ID}=require('./cube.cjs'),{link}=require('../local-link.cjs'),{parts}=require('../local-server.cjs'),{controller,actions}=require('../server.cjs')
async function main(file,port=8883){
 global.fetch=()=>{throw Error('no outside connection is allowed here')}
 const ca=fs.readFileSync(file),robot=brain(),c=cube({port,ca,robot,every:1e6}),until=async f=>{for(let i=0;i<200;i++){if(f())return;await new Promise(ok=>setTimeout(ok,50))}throw Error('waited too long')}
 await until(()=>c.client.connected)
 const line=link({simulated:true,robot:ID,wait:3000,connect:o=>mqtt.connect('mqtts://127.0.0.1:'+port,{...o,ca,servername:'localhost',rejectUnauthorized:true,username:'sweep',password:'simulated'})})
 await until(()=>line.robot())
 const p=parts(line,{vault:{crypt:b=>b}}),{handle:h}=controller(p.vault,undefined,false,p.listen,null,p.account)
 await h({op:'restore'});assert.equal((await h({op:'select',index:0})).battery,87)
 const map=await h({op:'rooms'}),room={mid:map.mid,signature:JSON.stringify(map.rooms)}
 assert.equal((await h({op:'floor'})).model.rooms.filter(r=>r.quality==='measured').length,4)
 let readings=0;for(let batch=0;batch<12;batch++)readings+=(await h({op:'sensors',batch})).rows.filter(r=>r.status==='reported').length
 for(const profile of ['Thorough','Daily'])await h({op:'profile',profile})
 for(const action of Object.keys(actions)){
  assert.ok((await h({op:'act',action})).ack,action)
  if(action==='Dock')for(let i=0;i<20;i++)robot.step()
 }
 await h({op:'roomStart',...room,ids:['3','1']});assert.deepEqual((await h({op:'read'})).jobIds,['3','1']);await h({op:'act',action:'Stop'})
 await h({op:'zoneStart',...room,corners:[500,500,2000,2000]});await h({op:'act',action:'Stop'})
 console.log(JSON.stringify({simulated:true,rooms:4,readings,commands:robot.sent.filter(([n])=>!n.startsWith('get')).length,clockOffset:Math.abs(line.status().clock)<1000,...line.status()}))
 line.close();c.close();process.exit()
}
main(process.argv[2],Number(process.argv[3])||8883).catch(e=>{console.error('Failed: '+(e.userMessage||e.message));process.exit(1)})
