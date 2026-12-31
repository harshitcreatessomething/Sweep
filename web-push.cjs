'use strict'
// Standard Web Push with node:crypto only: VAPID (RFC 8292), aes128gcm (RFC 8188, RFC 8291).
const crypto=require('node:crypto'),https=require('node:https'),dns=require('node:dns'),net=require('node:net')
const b64=b=>Buffer.from(b).toString('base64url')
const hkdf=(secret,salt,info,size)=>Buffer.from(crypto.hkdfSync('sha256',secret,salt,info,size))

// The signing key comes from SWEEP_KEY, so there is no second secret and it survives a
// restart. Changing this label or SWEEP_KEY ends every subscription.
const vapidLabel='sweep/web-push/vapid-p256/v1'
const order=BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551')
function vapid(key,subject){
 // 48 bytes reduced to 1..n-1, so that no private value is noticeably more likely.
 const wide=BigInt('0x'+hkdf(key,Buffer.alloc(0),vapidLabel,48).toString('hex'))
 const d=Buffer.from((wide%(order-1n)+1n).toString(16).padStart(64,'0'),'hex')
 const pair=crypto.createECDH('prime256v1');pair.setPrivateKey(d)
 const point=pair.getPublicKey(),publicKey=b64(point)
 const signer=crypto.createPrivateKey({format:'jwk',key:{kty:'EC',crv:'P-256',d:b64(d),x:b64(point.subarray(1,33)),y:b64(point.subarray(33))}})
 function authorize(endpoint,now){
  const part=v=>b64(JSON.stringify(v))
  const text=part({typ:'JWT',alg:'ES256'})+'.'+part({aud:new URL(endpoint).origin,exp:Math.floor(now/1000)+43200,sub:subject})
  return 'vapid t='+text+'.'+b64(crypto.sign('sha256',Buffer.from(text),{key:signer,dsaEncoding:'ieee-p1363'}))+', k='+publicKey
 }
 return {publicKey,authorize}
}

// One record. The random parts can be given only to check the published example.
function encrypt(text,{p256dh,auth},{salt=crypto.randomBytes(16),privateKey}={}){
 const theirs=Buffer.from(p256dh,'base64url'),mine=crypto.createECDH('prime256v1')
 if(privateKey)mine.setPrivateKey(privateKey);else mine.generateKeys()
 const ours=mine.getPublicKey()
 const ikm=hkdf(mine.computeSecret(theirs),Buffer.from(auth,'base64url'),Buffer.concat([Buffer.from('WebPush: info\0'),theirs,ours]),32)
 const c=crypto.createCipheriv('aes-128-gcm',hkdf(ikm,salt,'Content-Encoding: aes128gcm\0',16),hkdf(ikm,salt,'Content-Encoding: nonce\0',12))
 const plain=Buffer.concat([Buffer.from(text),Buffer.from([2])])
 if(plain.length>3000)throw Error('Notice too long')
 const head=Buffer.alloc(5);head.writeUInt32BE(4096);head[4]=ours.length
 return Buffer.concat([salt,head,ours,c.update(plain),c.final(),c.getAuthTag()])
}

// The address comes from a browser, so treat it as hostile. Only these services.
const hosts=['fcm.googleapis.com'],families=['.push.apple.com','.push.services.mozilla.com','.notify.windows.com']
function endpoint(value){
 if(typeof value!=='string'||value.length>1024||!/^https:\/\/[a-z0-9.-]+\/[\x21-\x7e]+$/.test(value)||/[\\#]/.test(value))return null
 let url
 try{url=new URL(value)}catch{return null}
 if(url.protocol!=='https:'||url.port||url.username||url.password)return null
 return hosts.includes(url.hostname)||families.some(f=>url.hostname.endsWith(f))?url.href:null
}
function subscription(value){
 const address=endpoint(value?.endpoint),{p256dh,auth}=value?.keys||{}
 if(!address||typeof p256dh!=='string'||typeof auth!=='string'||!/^[A-Za-z0-9_-]{87}=?$/.test(p256dh)||!/^[A-Za-z0-9_-]{22}(==)?$/.test(auth))return null
 // Refuse a point that is not on the curve now, not when the first notice is due.
 try{encrypt('',{p256dh,auth})}catch{return null}
 return {endpoint:address,p256dh,auth}
}

const inside=new net.BlockList()
for(const [address,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]])inside.addSubnet(address,bits,'ipv4')
function isPublic(address){
 if(net.isIPv4(address))return !inside.check(address)
 // Global unicast only. That leaves out loopback, link-local, private and mapped addresses.
 return net.isIPv6(address)&&/^[23][0-9a-f]{3}:/i.test(address)&&!/^(2002|2001:0?db8|2001:0{0,4}):/i.test(address)
}
// Checked on the address that the connection really uses, not on an earlier lookup.
const publicLookup=(lookup=dns.lookup)=>(host,options,done)=>lookup(host,{...options,all:true},(error,list)=>{
 if(error)return done(error)
 if(!list.length||!list.every(a=>isPublic(a.address)))return done(Error('Address refused'))
 return options.all?done(null,list):done(null,list[0].address,list[0].family)
})
// Resolves to the status, or to 0 when nobody can say whether the service took it.
// node:https never follows a redirect. The answer's body is not read.
function post({url,headers,body},{request=https.request,lookup=dns.lookup,ms=6000}={}){
 return new Promise(done=>{
  let req
  const timer=setTimeout(()=>{done(0);req?.destroy()},ms)
  const end=status=>{clearTimeout(timer);done(status)}
  try{
   req=request(url,{method:'POST',agent:false,headers:{...headers,'Content-Length':body.length},lookup:publicLookup(lookup)},res=>{end(res.statusCode);res.destroy()})
   req.on('error',()=>end(0));req.end(body)
  }catch{end(0)}
 })
}
function message(sub,text,{keys,now,ttl,urgent}){
 return {url:sub.endpoint,body:encrypt(text,sub),headers:{Authorization:keys.authorize(sub.endpoint,now),'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:String(ttl),Urgency:urgent?'high':'normal'}}
}
module.exports={vapid,vapidLabel,encrypt,endpoint,subscription,isPublic,publicLookup,post,message}
