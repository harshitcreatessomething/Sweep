const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')

const {cloud}=require('./map-mock.cjs')
require('ecovacs-deebot').EcovacsAPI.prototype.connect=async function(email){this.uid=email;this.user_access_token='test'}
const {create}=require('./hosted.cjs')
test('HTTPS proxy, verified accounts, cross-device edits, isolation and expiry',async t=>{
 const origin='https://test.example',dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-test-'))
 let time=100000
 const server=create({origin,dir,key:Buffer.alloc(32,8),now:()=>time,listen(session,active,options){
  options.onDrawing({mid:'1',at:100,lines:[{room:'1',closed:true,points:[[0,0],[2000,0],[2000,2000],[0,2000],[0,0]]}]})
  return {snapshot:()=>({status:'mock'}),close(){}}
 }})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true})})
 const base='http://127.0.0.1:'+server.address().port
 const headers={'x-forwarded-proto':'https',origin,'content-type':'application/json'}
 function browser(){
  let cookie='',binding
  return async (q,expected=200,extra={})=>{
   const result=await new Promise((resolve,reject)=>{
    const req=require('http').request(base+'/floor',{method:'POST',headers:{...headers,cookie,host:'test.example',...extra}},r=>{
     let text='';r.on('data',b=>text+=b);r.on('end',()=>resolve({status:r.statusCode,data:JSON.parse(text),set:r.headers['set-cookie']?.[0]}))
    })
    req.on('error',reject);req.end(JSON.stringify({binding,...q}))
   })
   assert.equal(result.status,expected,JSON.stringify(result.data))
   if(result.set){assert.match(result.set,/Secure; HttpOnly; SameSite=Strict/);cookie=result.set.split(';')[0]}
   if(result.data.binding)binding=result.data.binding
   return result.data
  }
 }
 const A=browser(),B=browser(),C=browser(),read={op:'read'}
 await A(read,401);await A(read,403,{origin:'https://other.example'});await A(read,403,{'x-forwarded-proto':'http'})
 async function login(client,email){
  const result=await client({op:'login',country:'ca',email,password:'fake'})
  assert.equal(result.devices.length,1)
  await client({op:'select',index:0})
 }
 await login(A,'one@example.com');await login(B,'two@example.com');await login(C,'one@example.com')
 const edit={op:'edit',room:'1',revision:(await A(read)).floor.revision,names:['Dining']}
 await A({...edit,binding:'stale'},401);await A(edit);await C(edit,409)
 assert.equal((await C(read)).floor.edits['1'].names[0],'Dining')
 assert.deepEqual((await B(read)).floor.edits,{})
 await A({op:'act',action:'Start'},400)
 await A({op:'logout'});await A(read,401);await C(read)
 time+=604801000;await C(read,401)
 await login(A,'one@example.com')
 assert.equal((await A(read)).floor.edits['1'].names[0],'Dining')
 assert.deepEqual(cloud.writes(),[])
})
test('hosted UI includes sign-in and editor without desktop pairing',()=>{
 const html=require('./web-page.cjs').page()
 assert.match(html,/Sign in to Yeedi/)
 assert.doesNotMatch(html,/Pairing code|sessionStorage|X-Sweep-Map|localhost|127\.0\.0\.1/)
 assert.match(html,/onpointermove/)
 assert.doesNotThrow(()=>new Function(html.split('<script>')[1].split('</script>')[0]))
 const demo=require('./studio.cjs').page(true)
 assert.doesNotMatch(demo,/fetch\(|password|Sign in to Yeedi/)
})
