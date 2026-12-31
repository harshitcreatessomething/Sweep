'use strict'
// Test only. Browsers with their own push keys, and a push service that never leaves this
// computer. It opens every message with its own decryption, as a browser would.
const assert=require('node:assert/strict'),crypto=require('node:crypto')
// The other side, written from the RFC and sharing no code with web-push.cjs.
function decrypt(body,privateKey,auth){
 const hmac=(k,...v)=>crypto.createHmac('sha256',k).update(Buffer.concat(v)).digest(),one=Buffer.from([1])
 const salt=body.subarray(0,16),size=body[20],sender=body.subarray(21,21+size),rest=body.subarray(21+size)
 assert.ok(body.readUInt32BE(16)>=18);assert.equal(size,65)
 const ec=crypto.createECDH('prime256v1');ec.setPrivateKey(privateKey)
 const ikm=hmac(hmac(auth,ec.computeSecret(sender)),Buffer.from('WebPush: info\0'),ec.getPublicKey(),sender,one)
 const prk=hmac(salt,ikm)
 const cek=hmac(prk,Buffer.from('Content-Encoding: aes128gcm\0'),one).subarray(0,16),nonce=hmac(prk,Buffer.from('Content-Encoding: nonce\0'),one).subarray(0,12)
 const d=crypto.createDecipheriv('aes-128-gcm',cek,nonce);d.setAuthTag(rest.subarray(-16))
 const plain=Buffer.concat([d.update(rest.subarray(0,-16)),d.final()])
 assert.equal(plain.at(-1),2)
 return plain.subarray(0,-1).toString()
}
function browser(endpoint='https://fcm.googleapis.com/fcm/send/abc'){
 const ec=crypto.createECDH('prime256v1');ec.generateKeys()
 const auth=crypto.randomBytes(16)
 return {ec,auth,json:{endpoint,keys:{p256dh:ec.getPublicKey('base64url'),auth:auth.toString('base64url')}}}
}
function service(){
 const net={log:[],answers:{},browsers:new Map()}
 net.browser=(name,host='fcm.googleapis.com/fcm/send')=>{
  const u=browser('https://'+host+'/'+name);net.browsers.set(u.json.endpoint,{...u,name});return u.json
 }
 net.send=async({url,headers,body})=>{
  const u=net.browsers.get(url),note=JSON.parse(decrypt(body,u.ec.getPrivateKey(),u.auth))
  assert.match(headers.Authorization,/^vapid t=/)
  const answer=net.answers[u.name],status=typeof answer==='function'?await answer():answer??201
  net.log.push({to:u.name,status,...note})
  return status
 }
 net.titles=to=>net.log.filter(n=>!to||n.to===to).map(n=>n.title)
 return net
}
module.exports={browser,decrypt,service}
