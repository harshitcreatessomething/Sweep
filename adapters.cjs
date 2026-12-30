'use strict'
// Where map readings can come from. The map engine only sees `read(name,args)`, so a new
// source, such as a local robot connection, needs no change to mapping, planning or storage.
//   cloud       the real robot through Yeedi. The only source that is ever live.
//   saved       maps stored on this PC. Works without Yeedi, and answers no robot reading.
//   simulation  a made-up home that answers in the robot's own formats, for tests.
const lzma=require('lzma')
const absent=()=>{throw Object.assign(Error(),{userMessage:'This robot does not support that request.',absent:true})}
const reading=name=>{if(!/^get[A-Z][A-Za-z_0-9]*$/.test(name))throw Object.assign(Error(),{userMessage:'Map readings are read-only.'})}
const cloud=send=>({id:'cloud',live:true,read:async(name,args)=>{reading(name);return send(name,args)}})
const saved=store=>({id:'saved',live:false,read:async name=>{reading(name);throw Object.assign(Error(),{userMessage:'Not connected. Showing the saved map.'})},floor:at=>store.open(at)})

function pack(value){
 const input=Buffer.isBuffer(value)?[...new Int8Array(value)]:JSON.stringify(value)
 const b=Buffer.from(lzma.compress(input,1));return Buffer.concat([b.subarray(0,9),b.subarray(13)]).toString('base64')
}
// Rectangles in millimetres: [id, name, x0, y0, x1, y1, links]
const HOME=[['1','Living',0,0,4500,4000,'2-3'],['2','Kitchen',4600,0,7600,2600,'1'],['3','Hall',0,4100,4500,5300,'1-4'],['4','Bedroom',4600,2700,7600,5300,'3']]
// The robot sends one point every 5 cm and stops just short of the first point.
function ring([,,x0,y0,x1,y1]){
 const out=[]
 for(let x=x0;x<x1;x+=50)out.push([x,y0]);for(let y=y0;y<y1;y+=50)out.push([x1,y])
 for(let x=x1;x>x0;x-=50)out.push([x,y1]);for(let y=y1;y>y0;y-=50)out.push([x0,y])
 return out
}
function simulation({home=HOME,mid='100',tiles=false,polygons=false,outlines=true,cut=0,dock=[2200,150],robot=dock,trace=[]}={}){
 const text=(r,kind)=>{const points=ring(r);return r[0]+';'+(cut&&r===home[0]?points.slice(0,cut):points).map(p=>p.join(',')+(kind?',1-0-0':'')).join(';')}
 // A gap between two wall points is marked on the point after it.
 const door=(r,at)=>{const points=ring(r),i=points.findIndex(p=>Math.hypot(p[0]-at[0],p[1]-at[1])<30);return r[0]+';'+points.map((p,j)=>j>i&&j<i+18?null:p.join(',')+(j===i+18?',3-1-0':',1-0-0')).filter(Boolean).join(';')}
 const info=()=>pack([['1',...home.map((r,i)=>i?text(r,1):door(r,[1800,4000]))],['2',...home.map(r=>text(r))],['5'],['6']])
 const grid=Buffer.alloc(640000)
 for(const [,,x0,y0,x1,y1] of home)for(let y=y0/50|0;y<=y1/50;y++)for(let x=x0/50|0;x<=x1/50;x++)grid[(y+400)*800+x+400]=x===(x0/50|0)||y===(y0/50|0)||x===x1/50||y===y1/50?2:1
 const piece=i=>{const b=Buffer.alloc(10000);for(let j=0;j<10000;j++)b[j]=grid[(i%8*100+j%100)*800+(i>>3)*100+(j/100|0)];return b}
 const answers={
  getMapInfo_V2:a=>({mid,type:'0',using:1,...(outlines&&a?.mid&&{info:info()})}),
  getMapSet_V2:a=>({mid,type:a.type,serial:1,index:1,subsets:pack(a.type==='ar'?home.map(([id,name,x0,y0,x1,y1,links],i)=>[id,name,'0',links,String(i),String((x0+x1)/2),String((y0+y1)/2),'1-0-1','settingName1']):[])}),
  getPos_V2:()=>({mid,chargePos:[{x:dock[0],y:dock[1],a:90}],deebotPos:{x:robot[0],y:robot[1],a:90,invalid:0}}),
  getMapTrace_V2:()=>{const b=Buffer.alloc(trace.length*5);trace.forEach(([x,y],i)=>{b.writeInt16LE(Math.round(x/10),i*5);b.writeInt16LE(Math.round(y/10),i*5+2);b[i*5+4]=i?0:128});return {type:'0',serial:1,index:0,infoSize:b.length,info:b.length?pack(b):''}},
  ...(tiles&&{getMajorMap:()=>({mid,type:'ol',pieceWidth:100,pieceHeight:100,cellWidth:8,cellHeight:8,pixel:50,value:Array.from({length:64},(_,i)=>piece(i).some(Boolean)?String(1000+i):'1295764014').join(',')}),getMinorMap:a=>({mid,type:'ol',pieceIndex:a.pieceIndex,pieceValue:pack(piece(a.pieceIndex))})}),
  ...(polygons&&{getMapSet:()=>({mid,msid:'8',type:'ar',subsets:home.map(r=>({mssid:r[0]}))}),getMapSubSet:a=>({mid,mssid:a.mssid,value:text(home.find(r=>r[0]===a.mssid)).split(';').slice(1).join(';')})})
 }
 return {id:'simulation',live:false,answers,read:async(name,args)=>{reading(name);return answers[name]?answers[name](args):absent()}}
}
module.exports={cloud,saved,simulation,pack}
