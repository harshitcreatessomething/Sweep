// Run after installing locked dependencies. Keep publisher keys outside the repo.
'use strict'
const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path')
const {files,hash,tree}=require('./manager.cjs')
const out=path.resolve('dist')
if(fs.existsSync(out))throw Error('Move the previous dist folder before building.')
const version=60
const signing=process.env.SWEEP_SIGNING_KEY_PATH
const privateKey=signing?crypto.createPrivateKey(fs.readFileSync(signing)):crypto.generateKeyPairSync('ed25519').privateKey
if(!signing)console.warn('Standalone build. A future release needs a fresh install.')
const publicKey=crypto.createPublicKey(privateKey).export({format:'der',type:'spki'}).toString('base64')
const pack={version,files:{},sha:{}}
for(const f of files){
 pack.files[f]=fs.readFileSync(f,'utf8')
 pack.sha[f]=hash(pack.files[f])
}
if(process.env.SWEEP_OFFLINE==='1')pack.sha.modules=tree('node_modules')
pack.signature=crypto.sign(null,Buffer.from(JSON.stringify([version,pack.sha])),privateKey).toString('base64')
fs.mkdirSync(out)
for(const f of ['manager.cjs','Install.cmd','README.md','sweep.svg'])fs.copyFileSync(f,path.join(out,f))
fs.writeFileSync(path.join(out,'publisher.txt'),publicKey)
fs.writeFileSync(path.join(out,'release.json'),JSON.stringify(pack))
if(pack.sha.modules)fs.cpSync('node_modules',path.join(out,'offline'),{recursive:true})
require('./dist/manager.cjs').validate(pack)
