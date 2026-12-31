'use strict'
// A certificate authority for one run of the local server. It lives in memory only, so there is
// no key file to lose. Nothing here makes a robot trust it. A robot that checks for the vendor's
// authority will refuse it, and then the local route ends.
const crypto=require('node:crypto')
function der(tag,...parts){
 const body=Buffer.concat(parts),n=body.length
 return Buffer.concat([Buffer.from([tag,...(n<128?[n]:n<256?[129,n]:[130,n>>8,n&255])]),body])
}
const hex=text=>Buffer.from(text,'hex'),seq=(...parts)=>der(48,...parts),oid=text=>der(6,hex(text))
const algorithm=seq(oid('2a864886f70d01010b'),der(5)) // sha256WithRSAEncryption
const name=text=>seq(der(49,seq(oid('550403'),der(12,Buffer.from(text)))))
const extension=(id,critical,value)=>seq(oid(id),...(critical?[der(1,hex('ff'))]:[]),der(4,value))
const time=date=>der(23,Buffer.from(date.toISOString().slice(2,19).replace(/[-:T]/g,'')+'Z'))
const vendor=/^(?:[a-z0-9-]{1,63}\.){1,8}(?:ecouser\.net|ecouser\.com|ecovacs\.com|ecovacs\.net)$/
function sign({subject,issuer,key,signer,extensions,now}){
 const serial=crypto.randomBytes(9);serial[0]=1
 const body=seq(der(160,der(2,hex('02'))),der(2,serial),algorithm,name(issuer),
  // Starts in the past, because a robot that has just started may have an old clock.
  seq(time(new Date('2020-01-01')),time(new Date(now+30*86400000))),
  name(subject),key.export({format:'der',type:'spki'}),der(163,seq(...extensions)))
 const bytes=seq(body,algorithm,der(3,hex('00'),crypto.sign('sha256',body,signer)))
 return '-----BEGIN CERTIFICATE-----\n'+bytes.toString('base64').match(/.{1,64}/g).join('\n')+'\n-----END CERTIFICATE-----\n'
}
// RSA, because the Yeedi and low-cost Deebot robots reported to work refuse other key types.
function authority(now=Date.now()){
 const root=crypto.generateKeyPairSync('rsa',{modulusLength:2048}),leaf=crypto.generateKeyPairSync('rsa',{modulusLength:2048})
 const title='Sweep Local '+crypto.randomBytes(3).toString('hex')
 const ca=sign({subject:title,issuer:title,key:root.publicKey,signer:root.privateKey,now,
  extensions:[extension('551d13',true,seq(der(1,hex('ff')))),extension('551d0f',true,der(3,hex('0106')))]})
 const key=leaf.privateKey.export({format:'pem',type:'pkcs8'}),issued=new Map()
 function issue(host){
  if(host!=='localhost'&&!vendor.test(host))throw Error('Not a robot address')
  if(!issued.has(host)){
   if(issued.size>=64)throw Error('Too many names')
   issued.set(host,{key,cert:sign({subject:host.slice(0,64),issuer:title,key:leaf.publicKey,signer:root.privateKey,now,
    extensions:[extension('551d13',true,seq()),extension('551d0f',true,der(3,hex('05a0'))),
     extension('551d25',false,seq(oid('2b06010505070301'))),extension('551d11',false,seq(der(130,Buffer.from(host))))]})+ca})
  }
  return issued.get(host)
 }
 return {ca,issue}
}
module.exports={authority,vendor}
