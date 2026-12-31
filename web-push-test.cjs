'use strict'
// Signing, encryption, address checks and transport. Everything stays on this computer.
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),http=require('node:http')
const push=require('./web-push.cjs')
const b=s=>Buffer.from(s,'base64url')
const {browser,decrypt}=require('./notice-fixture.cjs')
test('the encryption gives the published example of RFC 8291 byte for byte',()=>{
 const ua='BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',auth='BTBZMqHH6r4Tts7J_aSIgg'
 const body=push.encrypt('When I grow up, I want to be a watermelon',{p256dh:ua,auth},{salt:b('DGv6ra1nlYgDCS1FRnbzlw'),privateKey:b('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw')})
 assert.equal(body.toString('base64url'),'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
 assert.equal(decrypt(body,b('q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'),b(auth)),'When I grow up, I want to be a watermelon')
})
test('an independent receiver reads each message, and no two are alike',()=>{
 const u=browser(),sub=push.subscription(u.json),text='{"title":"Ünï – ✓"}'
 const one=push.encrypt(text,sub),two=push.encrypt(text,sub)
 for(const body of [one,two])assert.equal(decrypt(body,u.ec.getPrivateKey(),u.auth),text)
 assert.notDeepEqual(one.subarray(0,86),two.subarray(0,86))
 assert.throws(()=>decrypt(Buffer.concat([one.subarray(0,-1),Buffer.from([one.at(-1)^1])]),u.ec.getPrivateKey(),u.auth))
 assert.throws(()=>push.encrypt('x'.repeat(3000),sub),/long/)
})
test('the VAPID key is stable, belongs to SWEEP_KEY alone and signs a valid token',()=>{
 const key=Buffer.alloc(32,7),a=push.vapid(key,'https://sweep.example'),again=push.vapid(Buffer.from(key),'https://sweep.example')
 assert.equal(a.publicKey,again.publicKey)
 // Pinned. A change here would end every subscription after an update.
 assert.equal(push.vapidLabel,'sweep/web-push/vapid-p256/v1')
 assert.equal(a.publicKey,'BFSpcXf6s5ndIxQ545mn7laVzk3CYXEJLA7LdcwZvS9RljBVQyrDEGgT1k4IWxsZP_Pu6VRvsUklBnqMHjlfCTU')
 assert.notEqual(a.publicKey,push.vapid(Buffer.alloc(32,8),'https://sweep.example').publicKey)
 assert.equal(b(a.publicKey).length,65)
 assert.ok(!JSON.stringify(a).includes(key.toString('hex'))&&!b(a.publicKey).includes(key))
 const now=1700000000000,header=a.authorize('https://web.push.apple.com/QOabc',now)
 const [,token,k]=header.match(/^vapid t=([\w.-]+), k=([\w-]+)$/)
 assert.equal(k,a.publicKey)
 const [h,c,sig]=token.split('.')
 assert.deepEqual(JSON.parse(b(h)),{typ:'JWT',alg:'ES256'})
 assert.deepEqual(JSON.parse(b(c)),{aud:'https://web.push.apple.com',exp:1700000000+43200,sub:'https://sweep.example'})
 const point=b(k),verify=crypto.createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:point.subarray(1,33).toString('base64url'),y:point.subarray(33).toString('base64url')}})
 assert.equal(b(sig).length,64)
 assert.ok(crypto.verify('sha256',Buffer.from(h+'.'+c),{key:verify,dsaEncoding:'ieee-p1363'},b(sig)))
})
test('only https addresses of the four known services are accepted',()=>{
 for(const ok of ['https://fcm.googleapis.com/fcm/send/a:b-c_d','https://web.push.apple.com/QGx','https://updates.push.services.mozilla.com/wpush/v2/gAAA','https://wns2-par02p.notify.windows.com/w/?token=BQY%2b'])assert.equal(push.endpoint(ok),ok)
 for(const bad of [undefined,7,'','http://fcm.googleapis.com/a','https://fcm.googleapis.com','https://fcm.googleapis.com/','https://fcm.googleapis.com:444/a','https://u:p@fcm.googleapis.com/a',
  'https://fcm.googleapis.com.evil.example/a','https://evilfcm.googleapis.com/a','https://evil.example/fcm.googleapis.com','https://push.apple.com.evil.example/a','https://evilpush.apple.com/a',
  'https://127.0.0.1/a','https://localhost/a','https://[::1]/a','https://10.0.0.1/a','https://169.254.169.254/latest','https://2130706433/a','https://evil.example\\@fcm.googleapis.com/a',
  'https://fcm.googleapis.com/a#b','https://fcm.googleapis.com/a b','https://fcm.googleapis.com/a\r\nX: y','https://FCM.googleapis.com/a','file:///etc/passwd','https://fcm.googleapis.com/'+'a'.repeat(1100)])assert.equal(push.endpoint(bad),null,String(bad))
})
test('a subscription needs a real curve point and a 16 byte secret',()=>{
 const good=browser().json
 assert.ok(push.subscription(good))
 const off=b(good.keys.p256dh);off[64]^=1
 for(const keys of [undefined,{},{...good.keys,auth:'short'},{...good.keys,p256dh:off.toString('base64url')},{...good.keys,p256dh:'A'.repeat(87)},{...good.keys,auth:['a'.repeat(22)]}])assert.equal(push.subscription({...good,keys}),null)
 assert.deepEqual(Object.keys(push.subscription({...good,extra:1})),['endpoint','p256dh','auth'])
})
test('a known name that points at a private address is refused when connecting',async()=>{
 for(const a of ['127.0.0.1','10.1.2.3','172.16.0.1','172.31.255.255','192.168.1.1','169.254.169.254','100.64.0.1','0.0.0.0','224.0.0.1','255.255.255.255','::1','::','fe80::1','fc00::1','fd12::1','::ffff:127.0.0.1','::ffff:8.8.8.8','64:ff9b::7f00:1','2002:7f00:1::','2001:db8::1','ff02::1','x'])assert.equal(push.isPublic(a),false,a)
 for(const a of ['17.188.143.34','142.250.1.95','172.32.0.1','2a00:1450:4001:831::200a','2620:149:a00::1'])assert.equal(push.isPublic(a),true,a)
 const to=list=>new Promise(done=>push.publicLookup((h,o,cb)=>cb(null,list))('fcm.googleapis.com',{all:true},(e,r)=>done(e?'refused':r.length)))
 assert.equal(await to([{address:'142.250.1.95',family:4}]),1)
 assert.equal(await to([{address:'142.250.1.95',family:4},{address:'127.0.0.1',family:4}]),'refused')
 assert.equal(await to([]),'refused')
 // The real client, with a lookup that answers with this computer. Nothing connects.
 let asked=0
 const status=await push.post({url:'https://fcm.googleapis.com/a',headers:{},body:Buffer.from('x')},{lookup:(h,o,cb)=>{asked++;cb(null,[{address:'127.0.0.1',family:4}])}})
 assert.equal(status,0);assert.equal(asked,1)
})
test('the transport follows no redirect, ends slow answers and reports the status',async t=>{
 const seen=[]
 const server=http.createServer((q,r)=>{
  seen.push([q.method,q.url,q.headers['content-length']])
  if(q.url==='/slow')return
  if(q.url==='/moved')return r.writeHead(307,{Location:'/ok'}).end()
  if(q.url==='/drip'){r.writeHead(201);const w=setInterval(()=>r.write('x'.repeat(9999)),5);r.on('close',()=>clearInterval(w));return}
  r.writeHead(q.url==='/gone'?410:201).end()
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>{server.closeAllConnections();server.close()})
 const to=path=>push.post({url:'https://fcm.googleapis.com'+path,headers:{TTL:'1'},body:Buffer.from('abc')},{ms:300,request:(url,o,cb)=>http.request({host:'127.0.0.1',port:server.address().port,path:new URL(url).pathname,method:o.method,headers:o.headers,agent:false},cb)})
 assert.equal(await to('/ok'),201);assert.equal(await to('/gone'),410);assert.equal(await to('/moved'),307);assert.equal(await to('/drip'),201)
 const began=Date.now();assert.equal(await to('/slow'),0);assert.ok(Date.now()-began<1500)
 assert.equal(seen.filter(s=>s[1]==='/ok').length,1);assert.deepEqual(seen[0],['POST','/ok','3'])
})
test('a message carries only what the service needs',()=>{
 const u=browser(),keys=push.vapid(Buffer.alloc(32,1),'https://sweep.example')
 const m=push.message(push.subscription(u.json),'hello',{keys,now:0,ttl:3600,urgent:true})
 assert.deepEqual(Object.keys(m.headers).sort(),['Authorization','Content-Encoding','Content-Type','TTL','Urgency'])
 assert.equal(m.headers.TTL,'3600');assert.equal(m.headers.Urgency,'high');assert.equal(m.headers['Content-Encoding'],'aes128gcm')
 assert.equal(decrypt(m.body,u.ec.getPrivateKey(),u.auth),'hello')
})
