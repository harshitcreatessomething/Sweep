'use strict'
// For one_phone_browser.py only. Replace account, device list and transport before loading Sweep.
const {cloud}=require('../map-mock.cjs')
const {create}=require('../hosted.cjs')
const {EcovacsAPI}=require('ecovacs-deebot')
EcovacsAPI.prototype.connect=async function(){
 this.accountUid=this.uid='fake'
 this.loginAccessToken='synthetic'
 this.user_access_token='mock'
}
const delivered=[]
let motion='idle',charging=1
cloud.data.getCleanInfo_V2=()=>({state:motion==='idle'?'idle':'clean',cleanState:{motionState:motion}})
cloud.data.getChargeState=()=>({isCharging:charging})
cloud.data.clean_V2=({act})=>{
 delivered.push(act)
 // During the return leg only, acknowledge Stop but continue reporting motion.
 if(motion==='goCharging'&&act==='stop')return {}
 motion=({start:'working',pause:'pause',resume:'working',stop:'idle'})[act]
 charging=0
 return {}
}
cloud.data.charge=({act})=>{delivered.push(act);motion='goCharging';return {}}
const server=create({origin:'https://visit.invalid',dir:process.argv[2],key:Buffer.alloc(32,3),
 testEmail:'owner@example.invalid',enableRemote:true,
 listen:()=>({snapshot:()=>({status:'mock'}),close(){}})})
server.listen(0,'127.0.0.1',()=>console.log('PORT '+server.address().port))
process.stdin.on('end',()=>{
 server.close(()=>console.log('DELIVERED '+JSON.stringify(delivered)))
 server.closeAllConnections()
}).resume()
