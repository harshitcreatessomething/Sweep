'use strict'
// Sweep's own floor map, built only from what the robot reports. No network access, no
// screenshots and no hand-drawn rooms. Every part says how it is known:
//   measured  the robot sent this geometry
//   inferred  worked out from other readings, never treated as cleanable floor
//   unknown   not reported. Listed under `missing`, never filled in.
// All coordinates are the robot's own millimetres, with y pointing up.
const {zstdDecompressSync}=require('node:zlib'),{createHash}=require('node:crypto')
const CELL=50,SIDE=800,PIECE=100,EMPTY_PIECE='1295764014' // CRC32 of 10,000 zero bytes
const LIMIT=2000000
const WIDE=6 // cells. A passage wider than 1.2 m is not treated as a doorway.
const bad=message=>{throw Object.assign(Error(message),{userMessage:message})}
const finite=(...values)=>values.every(v=>Number.isFinite(v)&&Math.abs(v)<100000)
const number=v=>typeof v==='number'?v:typeof v==='string'&&/^-?\d{1,6}(\.\d{1,6})?$/.test(v.trim())?Number(v):NaN
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])

// ---------------------------------------------------------------- decoding

// Bounded LZMA reader. It returns exact bytes and stops where the input stops. The lzma
// package turns bytes into text, which damages tiles and traces, and keeps going past the
// end of a cut-off payload.
function lzma(input,start){
 const size=input.readUInt32LE(5),props=input[0]
 if(props>=225||!size||size>LIMIT)bad('Unsupported map data.')
 const lc=props%9,rest=(props-lc)/9,lp=rest%5,pb=(rest-lp)/5
 let at=start,range=0xffffffff,code=0
 const next=()=>at<input.length?input[at++]:bad('Map data was cut off.')
 if(next()!==0)bad('Map data is damaged.')
 for(let i=0;i<4;i++)code=(code*256+next())>>>0
 const probs=n=>new Uint16Array(n).fill(1024)
 const normalize=()=>{if(range<0x1000000){range=(range*256)>>>0;code=(code*256+next())>>>0}}
 const bit=(p,i)=>{
  const bound=(range>>>11)*p[i];let value=0
  if(code<bound){range=bound;p[i]+=(2048-p[i])>>5}else{range-=bound;code-=bound;p[i]-=p[i]>>5;value=1}
  normalize();return value
 }
 const direct=n=>{let value=0;while(n--){range>>>=1;value*=2;if(code>=range){code-=range;value++}normalize()}return value}
 const tree=(p,base,bits)=>{let m=1;for(let i=0;i<bits;i++)m=m*2+bit(p,base+m);return m-(1<<bits)}
 const reverse=(p,base,bits)=>{let m=1,value=0;for(let i=0;i<bits;i++){const b=bit(p,base+m);m=m*2+b;value|=b<<i}return value}
 const lengths=()=>({choice:probs(2),low:probs(128),mid:probs(128),high:probs(256)})
 const readLength=(c,state)=>!bit(c.choice,0)?tree(c.low,state*8,3):!bit(c.choice,1)?8+tree(c.mid,state*8,3):16+tree(c.high,0,8)
 const literal=probs(0x300<<(lc+lp)),match=probs(192),rep=probs(12),rep0=probs(12),rep1=probs(12),rep2=probs(12),repLong=probs(192)
 const slots=probs(256),special=probs(128),align=probs(16),matchLength=lengths(),repLength=lengths()
 const out=Buffer.alloc(size),d=[0,0,0,0]
 let state=0,n=0
 while(n<size){
  const p=n&((1<<pb)-1)
  if(!bit(match,state*16+p)){
   const base=0x300*(((n&((1<<lp)-1))<<lc)+((n?out[n-1]:0)>>(8-lc)));let m=1
   if(state>=7){
    let guess=out[n-d[0]-1]
    while(m<256){const g=guess>>7&1;guess<<=1;const b=bit(literal,base+((1+g)<<8)+m);m=m*2+b;if(g!==b)break}
   }
   while(m<256)m=m*2+bit(literal,base+m)
   out[n++]=m&255;state=state<4?0:state<10?state-3:state-6
   continue
  }
  let length
  if(bit(rep,state)){
   if(!n)bad('Map data is damaged.')
   if(!bit(rep0,state)){
    if(!bit(repLong,state*16+p)){state=state<7?9:11;out[n]=out[n-d[0]-1];n++;continue}
   }else{
    let i=1
    if(bit(rep1,state))i=bit(rep2,state)?3:2
    const [chosen]=d.splice(i,1);d.unshift(chosen)
   }
   length=readLength(repLength,p);state=state<7?8:11
  }else{
   d.pop();length=readLength(matchLength,p);state=state<7?7:10
   const slot=tree(slots,Math.min(length,3)*64,6);let far=slot
   if(slot>=4){
    const bits=(slot>>1)-1;far=(2|slot&1)*2**bits
    far+=slot<14?reverse(special,far-slot,bits):direct(bits-4)*16+reverse(align,0,4)
   }
   d.unshift(far)
   if(far===0xffffffff)bad('Map data is damaged.')
  }
  if(d[0]>=n)bad('Map data is damaged.')
  for(length+=2;length&&n<size;length--,n++)out[n]=out[n-d[0]-1]
 }
 return out
}
function bytes(value){
 if(typeof value!=='string'||!value||value.length>LIMIT||!/^[A-Za-z0-9+/\s]+=*\s*$/.test(value))bad('Unsupported map data.')
 const b=Buffer.from(value,'base64')
 if(b.length>=4&&b.readUInt32LE(0)===0xfd2fb528){try{return zstdDecompressSync(b,{maxOutputLength:LIMIT})}catch{bad('Map data is damaged.')}}
 if(b.length<14)bad('Map data was cut off.')
 // Yeedi leaves out four zero bytes of the standard 13-byte header.
 if(b.length>13&&b.readUInt32LE(9)===0&&b[13]===0)try{return lzma(b,13)}catch{}
 return lzma(b,9)
}
function json(value){
 if(Array.isArray(value))return value
 const text=typeof value==='string'&&value.trim().startsWith('[')?value:bytes(value).toString('utf8')
 try{return JSON.parse(text)}catch{bad('Map data is damaged.')}
}

// Room outlines and walls: [[section, "id;x,y;x,y;…", …], …].
// Section 2 holds room outlines, section 1 walls with a kind per point, section 6 block lines.
function sections(info){
 const list=json(info),out={rooms:new Map(),walls:[],blocks:[],cut:new Set()}
 if(!Array.isArray(list)||list.length>32)bad('Unsupported map outline.')
 let total=0
 for(const entry of list){
  if(!Array.isArray(entry))continue
  const kind=String(entry[0])
  for(const item of entry.slice(1)){
   if(typeof item!=='string')continue
   const [id,...specs]=item.replace(/;$/,'').split(';'),points=[]
   // The robot cuts long texts at about 2048 characters, possibly inside the last number.
   const cut=item.length>=2040&&item.length<=2050;if(cut)specs.pop()
   for(const spec of specs){
    if(!spec)continue
    const [x,y,type='']=spec.split(','),p=[number(x),number(y)]
    if(!finite(...p))bad('Map outline has an invalid point.')
    points.push({p,joined:type.trim()!=='3-1-0'})
    if(++total>60000)bad('Map outline is too large.')
   }
   if(points.length<2)continue
   if(kind==='2'&&/^\d{1,8}$/.test(id)){out.rooms.set(id,points.map(q=>q.p));if(cut)out.cut.add(id)}
   else if(kind==='1')out.walls.push({id,points,cut})
   else if(kind==='6')out.blocks.push(points.map(q=>q.p))
  }
 }
 return out
}
// 5-byte records: x and y as signed 16-bit centimetres, then a flag. Bit 7 set means a jump.
function trace(value){
 const b=bytes(value),paths=[]
 if(!b.length||b.length%5)bad('Cleaning trace has an unexpected length.')
 for(let i=0;i<b.length;i+=5){
  const p=[b.readInt16LE(i)*10,b.readInt16LE(i+2)*10]
  if(b[i+4]&128||!paths.length)paths.push([p]);else paths.at(-1).push(p)
 }
 return paths.filter(path=>path.length>1)
}
function tile(value){
 const b=bytes(value)
 if(b.length!==PIECE*PIECE)bad('Map tile has an unexpected size.')
 return b
}
// 8 by 8 tiles, stored column by column from the bottom left. 0 unknown, 1 floor, 2 wall, 3 carpet.
function assemble(tiles){
 const data=new Uint8Array(SIDE*SIDE)
 for(const [index,b] of tiles){
  if(!Number.isInteger(index)||index<0||index>63)bad('Map tile is out of range.')
  const left=Math.floor(index/8)*PIECE,low=index%8*PIECE
  for(let j=0;j<b.length;j++){
   const v=b[j];if(!v||v===4)continue // 4 is not scanned
   data[(low+j%PIECE)*SIDE+left+Math.floor(j/PIECE)]=v===2||v===5?2:v===3?3:1
  }
 }
 return crop({width:SIDE,height:SIDE,cell:CELL,x:-SIDE/2*CELL,y:-SIDE/2*CELL,data})
}
function crop(grid){
 let x0=grid.width,x1=-1,y0=grid.height,y1=-1
 for(let y=0;y<grid.height;y++)for(let x=0;x<grid.width;x++)if(grid.data[y*grid.width+x]){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
 if(x1<0)return null
 const width=x1-x0+1,height=y1-y0+1,data=new Uint8Array(width*height)
 for(let y=0;y<height;y++)data.set(grid.data.subarray((y0+y)*grid.width+x0,(y0+y)*grid.width+x0+width),y*width)
 return {width,height,cell:grid.cell,x:grid.x+x0*grid.cell,y:grid.y+y0*grid.cell,data}
}

// ---------------------------------------------------------------- geometry

const area=points=>Math.abs(points.reduce((s,p,i)=>{const q=points[(i+1)%points.length];return s+p[0]*q[1]-q[0]*p[1]},0))/2e6
function inside(p,points){
 let hit=false
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const a=points[i],b=points[j]
  if(a[1]>p[1]!==b[1]>p[1]&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit
 }
 return hit
}
function toSegment(p,a,b){
 const dx=b[0]-a[0],dy=b[1]-a[1],l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/l)):0
 return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy)
}
// Drop points that lie on a straight run. The shape stays within `tolerance` millimetres.
function simplify(points,tolerance=20){
 if(points.length<3)return points
 const keep=new Set([0,points.length-1]),stack=[[0,points.length-1]]
 while(stack.length){
  const [a,b]=stack.pop();let far=0,at=0
  for(let i=a+1;i<b;i++){const d=toSegment(points[i],points[a],points[b]);if(d>far){far=d;at=i}}
  if(far>tolerance){keep.add(at);stack.push([a,at],[at,b])}
 }
 return points.filter((_,i)=>keep.has(i))
}
// A complete ring of the robot ends one 5 cm step before its start. The text of a large room
// is cut, and its last point then ends far from its first. Leave that side open: closing it
// would invent a wall. `whole` is for a source that sends complete polygons only.
const JOIN=150
function outline(points,{cut=false,whole=false}={}){
 const closed=points.length>=3&&!cut&&(whole||distance(points[0],points.at(-1))<=JOIN)
 const shape=simplify(points)
 return closed&&shape.length>=3?{quality:'measured',points:shape,area:Math.round(area(points)*10)/10}:{quality:'partial',points:shape,area:null}
}

// ---------------------------------------------------------------- reading

const SAFE_READ=/^get[A-Z][A-Za-z_0-9]*$/
const LEFT_OUT=Symbol('answered without the outline')
// Collect every map component through `read(name,args)`. A failed component never stops the others.
async function collect(read,{map,now=Date.now,budget=45000,sleep}={}){
 const started=now(),parts={},status={}
 const get=(name,args)=>{if(!SAFE_READ.test(name))bad('Map reading is read-only.');return read(name,args)}
 const step=async(key,f)=>{
  if(now()-started>budget){status[key]='skipped';return}
  try{const value=await f();status[key]=value==null?'empty':value===LEFT_OUT?'left out':'ok';if(value!=null&&value!==LEFT_OUT)parts[key]=value}
  catch(e){status[key]=e.absent?'not supported':e.later?'not asked':e.userMessage&&/damaged|cut off|Unsupported|invalid|unexpected|range|large|another floor/.test(e.userMessage)?'invalid':'unavailable'}
 }
 const mid=map?.mid
 const same=data=>{if(mid&&data?.mid!=null&&String(data.mid)!==mid)bad('Map part belongs to another floor.');return data}
 await step('position',async()=>{
  const data=same(await get('getPos_V2',{mid:'0',type:['chargePos','deebotPos']})),dock=[data?.chargePos].flat()[0],robot=data?.deebotPos
  const point=p=>p&&finite(number(p.x),number(p.y))&&[undefined,0,'0',false].includes(p.invalid)?{x:number(p.x),y:number(p.y),a:finite(number(p.a))?number(p.a):null}:null
  const result={dock:point(dock),robot:point(robot),mid:data?.mid==null?null:String(data.mid)}
  return result.dock||result.robot?result:null
 })
 if(mid){
  await step('outlines',async()=>{
   const data=same(await get('getMapInfo_V2',{mid,type:'0'}))
   // A Cube with firmware 6.2.7 confirms the map here and leaves the outline out.
   if(!data?.info)return data?.mid!=null?LEFT_OUT:null
   if(data.serial!=null&&Number(data.serial)>1)bad('Map outline was cut off.')
   const found=sections(data.info)
   return found.rooms.size||found.walls.length?found:null
  })
  for(const [key,type] of [['noGo','vw'],['noMop','mw']])await step(key,async()=>{
   const data=same(await get('getMapSet_V2',{mid,type}))
   if(data?.subsets==null||data.subsets==='')return null
   if(data.type!=null&&data.type!==type)bad('Unsupported map layer.')
   return json(data.subsets).map(row=>{
    if(!Array.isArray(row))bad('Unsupported map layer.')
    const values=row.slice(1).map(number);if(values.length%2)values.shift()
    if(values.length<4||!finite(...values))bad('Map layer has an invalid point.')
    return Array.from({length:values.length/2},(_,i)=>[values[i*2],values[i*2+1]])
   })
  })
  await step('tiles',async()=>{
   const major=same(await get('getMajorMap'))
   if(!major?.value)return null
   const crc=String(major.value).split(',')
   if(crc.length!==64||Number(major.pieceWidth??PIECE)!==PIECE||Number(major.pixel??CELL)!==CELL)bad('Unsupported map tile layout.')
   const wanted=crc.map((c,i)=>c.trim()!==EMPTY_PIECE&&c.trim()!=='0'?i:-1).filter(i=>i>=0),tiles=new Map()
   for(const index of wanted){
    if(now()-started>budget)break
    try{
     const data=same(await get('getMinorMap',{mid,type:'ol',pieceIndex:index}))
     if(Number(data?.pieceIndex)===index&&data.pieceValue)tiles.set(index,tile(data.pieceValue))
    }catch{}
    if(sleep)await sleep(60)
   }
   return tiles.size?{tiles,expected:wanted.length}:null
  })
  // Older firmware answers room polygons one by one.
  if(!parts.outlines?.rooms.size)await step('polygons',async()=>{
   const set=same(await get('getMapSet',{mid,type:'ar'})),rooms=new Map()
   if(!Array.isArray(set?.subsets)||!set.subsets.length)return null
   for(const {mssid} of set.subsets.slice(0,80)){
    if(now()-started>budget)break
    const data=same(await get('getMapSubSet',{mid,msid:set.msid,mssid,type:'ar'}))
    if(!data?.value)continue
    const text=Number(data.compress)===1?bytes(data.value).toString('utf8'):String(data.value)
    const points=text.split(';').filter(Boolean).map(s=>s.split(',').slice(0,2).map(number))
    if(points.length>2&&points.every(p=>finite(...p)))rooms.set(String(mssid),points)
   }
   return rooms.size?rooms:null
  })
 }
 await step('trace',async()=>{
  const first=await get('getMapTrace_V2',{type:'0'})
  if(first?.info&&Number(first.infoSize??1)>0){same(first);const paths=trace(first.info);return paths.length?paths:null}
  return null
 })
 return {mid,at:now(),rooms:map?.rooms||[],parts,status}
}

// ---------------------------------------------------------------- building

function evidence(samples,{gapMs=20000,gapMm=1500}={}){
 const paths=[];let last
 for(const s of samples||[]){
  if(!finite(s?.x,s?.y))continue
  const p=[s.x,s.y]
  if(last&&s.at-last.at<=gapMs&&distance(p,[last.x,last.y])<=gapMm)paths.at(-1).push(p);else paths.push([p])
  last=s
 }
 return {paths,points:paths.reduce((n,p)=>n+p.length,0)}
}
// Sweep's own long-term record of where the robot center has been, on 10 cm cells.
// It shows driven floor. It does not prove that the floor was cleaned.
// Each cell keeps [number of drives, last drive]. A pause of ten minutes starts a new drive.
const PAUSE=600000
function footprint(old,samples){
 const cells={...old?.cells},last=old?.last||0,fresh=(samples||[]).filter(s=>s.at>last&&finite(s.x,s.y)),trips=[]
 let drive=old?.drive||0,from=old?.tail?last:-Infinity,count=Object.keys(cells).length
 for(const s of fresh){
  if(s.at-from>PAUSE)trips.push({drive:++drive,points:[]})
  else if(!trips.length)trips.push({drive,points:[old.tail]}) // Join the batch that was saved before.
  trips.at(-1).points.push(s);from=s.at
 }
 for(const trip of trips)for(const path of evidence(trip.points).paths)path.forEach((p,i)=>{
  const before=path[i-1]||p,steps=Math.max(1,Math.ceil(distance(before,p)/50))
  for(let k=0;k<=steps;k++){
   const key=Math.floor((before[0]+(p[0]-before[0])*k/steps)/100)+','+Math.floor((before[1]+(p[1]-before[1])*k/steps)/100),cell=cells[key]
   if(cell){if(cell[1]!==trip.drive)cells[key]=[Math.min(999,cell[0]+1),trip.drive]}
   else if(count<40000){count++;cells[key]=[1,trip.drive]}
  }
 })
 const tail=fresh.at(-1)||old?.tail
 return {cell:100,cells,drive,last:fresh.reduce((t,s)=>Math.max(t,s.at),last),...(tail&&{tail:{x:tail.x,y:tail.y,at:tail.at}})}
}
// Floor learned from driving. The robot is about 33 cm wide, so the cells next to a driven
// one were covered by its body. That floor was reached. How it splits between rooms is
// inferred: rooms grow from their centers and narrow passages are filled last, so a doorway
// becomes the border. Floor that the robot never reached stays blank. Floor that could
// belong to a room without driven floor of its own stays unassigned.
//
// The map corrects itself. A robot that was lifted or lost its place reports floor that is
// not there. Such cells were seen once and never again, so they fade when the rest of the
// room was driven several more times. They stay in the record and return if seen again.
function learn(model,driven,again=true){
 const size=driven?.cell,keys=Object.keys(driven?.cells||{}).map(k=>k.split(',').map(Number)).filter(p=>p.length===2&&p.every(v=>Number.isInteger(v)&&Math.abs(v)<=1000))
 if(!keys.length)return null
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity
 for(const [x,y] of keys){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
 x0-=2;y0-=2 // An empty edge all around saves every bounds check below.
 const w=x1-x0+3,h=y1-y0+3,clear=new Uint8Array(w*h),owner=new Int16Array(w*h).fill(-1),beyond=new Uint8Array(w*h),sides=[1,-1,w,-w]
 for(const [x,y] of keys)for(let i=-1;i<2;i++)for(let j=-1;j<2;j++)clear[(y+j-y0)*w+x+i-x0]=WIDE
 // Distance in cells to the nearest floor that was not covered, up to WIDE.
 let ring=[];const covered=[]
 for(let k=0;k<clear.length;k++)if(clear[k]){covered.push(k);if(sides.some(s=>!clear[k+s]))ring.push(k)}
 for(let d=1;d<WIDE&&ring.length;d++){
  const next=[];for(const k of ring)clear[k]=d
  for(const k of ring)for(const s of sides)if(clear[k+s]===WIDE){clear[k+s]=WIDE+1;next.push(k+s)}
  ring=next
 }
 for(const k of ring)clear[k]=WIDE
 const center=k=>[(x0+k%w+.5)*size,(y0+Math.floor(k/w)+.5)*size],queue=Array.from({length:WIDE+1},()=>[]),lonely=[]
 model.rooms.forEach((r,i)=>{
  if(r.quality==='measured'){for(const k of covered)if(owner[k]<0&&inside(center(k),r.outline))owner[k]=i;return}
  if(!r.center)return
  const cx=Math.floor(r.center[0]/size)-x0,cy=Math.floor(r.center[1]/size)-y0,at=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&clear[y*w+x]?y*w+x:-1
  let seeds=[at(cx,cy)].filter(k=>k>=0)
  if(!seeds.length){
   // Furniture can stand on the center. Accept it when driven floor lies on three sides.
   for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])for(let n=1;n*size<=2000;n++){let k=at(cx+dx*n,cy+dy*n);if(k>=0){const step=dx+dy*w;while(clear[k+step]>clear[k])k+=step;seeds.push(k);break}}
   if(seeds.length<3){lonely.push(r.center);return}
  }
  for(const k of seeds)queue[clear[k]].push([k,i,clear[k],0])
 })
 for(let level=WIDE;level>0;){
  if(!queue[level].length){level--;continue}
  let up=0;const batch=queue[level];queue[level]=[]
  for(const [k,i,from,past] of batch){
   if(owner[k]>=0)continue
   // Wide again after a narrow place: this floor lies behind something like a door.
   const low=Math.min(from,clear[k]),behind=past||clear[k]>=low+2?1:0
   owner[k]=i;beyond[k]=behind
   for(const s of sides)if(clear[k+s]&&owner[k+s]<0){queue[clear[k+s]].push([k+s,i,low,behind]);up=Math.max(up,clear[k+s])}
  }
  if(up>level)level=up
 }
 const groups=new Map()
 for(const k of covered){
  let i=owner[k]
  if(beyond[k]&&lonely.length){const p=center(k),own=distance(p,model.rooms[i].center);if(lonely.some(c=>distance(p,c)<own))i=-1}
  if(!groups.has(i))groups.set(i,[]);groups.get(i).push(k)
 }
 if(again){
  const drives=new Map()
  for(const [x,y] of keys){const i=owner[(y-y0)*w+x-x0];if(!drives.has(i))drives.set(i,[]);drives.get(i).push([x+','+y,...driven.cells[x+','+y]])}
  const gone=new Set()
  for(const [i,list] of drives){
   const usual=list.map(c=>c[1]).sort((a,b)=>a-b)[list.length>>1]
   for(const [key,n,latest] of list)if(i<0?n===1&&driven.drive-latest>=3:n<usual/4)gone.add(key)
  }
  if(gone.size)return {...learn(model,{...driven,cells:Object.fromEntries(Object.entries(driven.cells).filter(([k])=>!gone.has(k)))},false),faded:gone.size}
 }
 // Horizontal runs [x, y, length] keep the drawing small.
 const runs=list=>{
  const out=[];let last=-2
  for(const k of list){if(k===last+1)out.at(-1)[2]++;else out.push([x0+k%w,y0+Math.floor(k/w),1]);last=k}
  return out
 }
 const square=n=>Math.round(n*size*size/1e5)/10
 return {cell:size,basis:'inferred',area:square(covered.length),rooms:[...groups].filter(([i])=>i>=0).map(([i,list])=>({id:model.rooms[i].id,area:square(list.length),runs:runs(list)})),loose:runs(groups.get(-1)||[])}
}
function build(reading,{samples=[],source='robot'}={}){
 const {parts,status}=reading,found=parts.outlines,polygons=found?.rooms.size?found.rooms:parts.polygons||new Map()
 const missing=[],notes=[]
 const rooms=reading.rooms.map(r=>{
  const points=polygons.get(r.id),shape=points?outline(points,{cut:found?.cut?.has(r.id),whole:!found?.rooms.size}):{quality:'unknown',points:null,area:null}
  return {id:r.id,name:r.name,links:r.links,center:finite(r.x,r.y)?[r.x,r.y]:null,quality:shape.quality,outline:shape.points,area:shape.area}
 })
 // Outlines and centers must describe the same space before they are drawn together.
 const checkable=rooms.filter(r=>r.quality==='measured'&&r.center),agree=checkable.filter(r=>inside(r.center,r.outline)||r.outline.some(p=>distance(p,r.center)<300)).length
 const aligned=!checkable.length||agree*2>=checkable.length
 if(!aligned)notes.push('Room centers and outlines disagree. Showing outlines only.')
 const walls=[],openings=[]
 for(const wall of found?.walls||[]){
  let path=[]
  for(const [i,{p,joined}] of wall.points.entries()){
   if(i&&!joined){
    if(path.length>1)walls.push(simplify(path))
    const from=wall.points[i-1].p,width=distance(from,p)
    if(width>=400&&width<=3000)openings.push({from,to:p,room:wall.id})
    path=[]
   }
   path.push(p)
  }
  const shape=outline(wall.points.map(q=>q.p),{cut:wall.cut})
  if(path.length>1&&shape.quality==='measured'&&wall.points[0].joined)path.push(wall.points[0].p)
  if(path.length>1)walls.push(simplify(path))
 }
 const outlined=rooms.filter(r=>r.outline)
 const near=(p,r)=>inside(p,r.outline)||r.outline.some((q,i)=>i&&toSegment(p,r.outline[i-1],q)<350)
 const connections=[],seen=new Set()
 for(const r of rooms)for(const id of r.links){
  const key=[r.id,id].sort().join('-');if(seen.has(key))continue;seen.add(key)
  const a=outlined.find(x=>x.id===r.id),b=outlined.find(x=>x.id===id)
  const gap=a&&b&&openings.map(o=>[(o.from[0]+o.to[0])/2,(o.from[1]+o.to[1])/2]).find(p=>near(p,a)&&near(p,b))
  connections.push({rooms:[r.id,id],at:gap||null,basis:gap?'inferred':'reported'})
 }
 const grid=parts.tiles?assemble(parts.tiles.tiles):null,hasWalls=grid?.data.includes(2)
 if(parts.tiles&&parts.tiles.tiles.size<parts.tiles.expected)missing.push((parts.tiles.expected-parts.tiles.tiles.size)+' of '+parts.tiles.expected+' map tiles')
 const seenBox=[...outlined.flatMap(r=>r.outline),...walls.flat(),...rooms.flatMap(r=>r.center?[r.center]:[])]
 if(grid)seenBox.push([grid.x,grid.y],[grid.x+grid.width*grid.cell,grid.y+grid.height*grid.cell])
 const place=p=>{
  if(!p)return null
  if(!seenBox.length)return p
  const xs=seenBox.map(q=>q[0]),ys=seenBox.map(q=>q[1]),m=3000
  return p.x>Math.min(...xs)-m&&p.x<Math.max(...xs)+m&&p.y>Math.min(...ys)-m&&p.y<Math.max(...ys)+m?p:null
 }
 const position=parts.position,onFloor=!position?.mid||position.mid==='0'||!reading.mid||position.mid===reading.mid
 const dock=onFloor?place(position?.dock):null,robot=onFloor?place(position?.robot):null
 const whole=outlined.filter(r=>r.quality==='measured').length
 const level=walls.length||hasWalls?'floor plan':outlined.length?'room outlines':rooms.some(r=>r.center)?'room centers':rooms.length?'room names':dock||robot||samples.length?'positions':'none'
 if(rooms.length&&whole<rooms.length)missing.push((rooms.length-whole)+' of '+rooms.length+' complete room outlines')
 if(!walls.length&&!hasWalls)missing.push('walls')
 if(!dock)missing.push('dock position')
 if(!robot)missing.push('robot position')
 const model={version:1,mid:reading.mid||null,at:reading.at,source,level,rooms,aligned,walls,openings,connections,
  zones:[...(parts.noGo||[]).map(points=>({kind:'no-go',points})),...(parts.noMop||[]).map(points=>({kind:'no-mop',points}))],
  grid:grid&&{...grid,data:Buffer.from(grid.data).toString('base64')},dock,robot,trace:parts.trace||[],observed:evidence(samples),missing,notes,status}
 return model
}
const fingerprint=m=>createHash('sha256').update(JSON.stringify([m.mid,m.level,m.rooms.map(({from,...r})=>r),m.walls,m.zones,m.grid,m.dock&&[Math.round(m.dock.x/100),Math.round(m.dock.y/100)]])).digest('hex')
// Keep outlines from an older reading of the same map when the robot leaves them out today.
// They are marked with their own time, so an old outline never looks fresh.
function fill(model,older){
 if(!older||older.mid!==model.mid||!model.mid)return model
 const ids=m=>m.rooms.map(r=>r.id).join()
 if(ids(older)!==ids(model))return model
 const rooms=model.rooms.map(r=>{
  const old=older.rooms.find(o=>o.id===r.id)
  const moved=old?.center&&r.center&&distance(old.center,r.center)>300
  return r.outline||!old?.outline||moved?r:{...r,outline:old.outline,quality:old.quality,area:old.area,from:old.from||older.at}
 })
 const walls=model.walls.length||!older.walls.length?model.walls:older.walls,grid=model.grid||older.grid
 const reused=rooms.some((r,i)=>r!==model.rooms[i])||walls!==model.walls||grid!==model.grid
 if(!reused)return model
 const outlined=rooms.filter(r=>r.outline).length
 return {...model,rooms,walls,grid,openings:model.walls.length?model.openings:older.openings,geometryFrom:older.geometryFrom||older.at,
  level:walls.length||grid?'floor plan':outlined?'room outlines':model.level,missing:model.missing.filter(m=>!/outlines|walls|tiles/.test(m)||(/walls/.test(m)&&!walls.length&&!grid))}
}
function compare(before,after){
 if(!before)return []
 if(before.mid!==after.mid)return [{kind:'floor',text:'Different floor'}]
 const changes=[],old=new Map(before.rooms.map(r=>[r.id,r]))
 for(const r of after.rooms){
  const o=old.get(r.id);old.delete(r.id)
  if(!o){changes.push({kind:'added',id:r.id,text:r.name+' added'});continue}
  if(o.name!==r.name)changes.push({kind:'renamed',id:r.id,text:o.name+' renamed to '+r.name})
  if(o.area&&r.area&&Math.abs(r.area-o.area)>Math.max(0.5,o.area*0.05))changes.push({kind:'resized',id:r.id,text:r.name+' changed from '+o.area+' to '+r.area+' m²'})
  else if(o.center&&r.center&&distance(o.center,r.center)>300)changes.push({kind:'moved',id:r.id,text:r.name+' moved'})
  if(o.links.join()!==r.links.join())changes.push({kind:'links',id:r.id,text:r.name+' has different connections'})
 }
 for(const o of old.values())changes.push({kind:'removed',id:o.id,text:o.name+' removed'})
 if(before.dock&&after.dock&&distance([before.dock.x,before.dock.y],[after.dock.x,after.dock.y])>300)changes.push({kind:'dock',text:'Dock moved'})
 if(before.zones.length!==after.zones.length)changes.push({kind:'zones',text:'Restricted zones changed'})
 return changes
}
module.exports={bytes,json,sections,trace,tile,assemble,outline,simplify,area,inside,evidence,footprint,learn,collect,build,fingerprint,fill,compare,EMPTY_PIECE}
