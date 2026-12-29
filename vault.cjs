// Only encrypted session data is persisted. No credentials in arguments or shell history.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process')
const file=process.platform==='win32'&&process.env.LOCALAPPDATA?path.join(process.env.LOCALAPPDATA,'Sweep','yeedi.dpapi'):null
function crypt(input,restore){
 const cmd=`$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd());$out=[Security.Cryptography.ProtectedData]::${restore?'Unprotect':'Protect'}($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);[Console]::Out.Write([Convert]::ToBase64String($out))`
 const bin=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 return Buffer.from(execFileSync(bin,['-NoLogo','-NoProfile','-NonInteractive','-Command',cmd],{input:input.toString('base64'),encoding:'utf8',windowsHide:true,timeout:12000,stdio:['pipe','pipe','pipe']}),'base64')
}
exports.save=session=>{
 if(!file||!session?.accessToken)throw Error()
 const bytes=crypt(Buffer.from(JSON.stringify(session)),false)
 if(!bytes.length)throw Error()
 fs.mkdirSync(path.dirname(file),{recursive:true})
 fs.writeFileSync(file+'.tmp',bytes);fs.renameSync(file+'.tmp',file)
}
exports.read=()=>file&&fs.existsSync(file)?JSON.parse(crypt(fs.readFileSync(file),true).toString()):null
exports.clear=()=>{if(file)for(const f of [file,file+'.tmp'])fs.rmSync(f,{force:true})}

exports.crypt=crypt
