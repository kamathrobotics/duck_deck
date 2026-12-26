// AprilTags read by the browser from the duck's camera, to hold a map that does not drift. The
// robot's firmware knows nothing of them: it needs only the camera, the head pose and odometry.
import * as T from 'three'
import {course,surroundings,photograph,lensF,PHOTO} from './simulation.js'

export const SIZE=.05 // edge of the black border, metres
// Tag 0 is kept for a docking station. On the walls facing in, on the boxes, then on the floor.
// Each page load turns and tips them at random: the browser learns where a tag is from what it sees.
const any=(a,b)=>a+(b-a)*Math.random()
// Rolled in its plane (half of them by quarter turns), half of them also tipped off their surface.
// A tipped floor tag stands at 37° or more: `read` takes a flatter one for a tag lying on the floor.
// ponytail: looks only, the duck walks through a tipped floor tag; give it a wedge if that matters.
function scatter(tag,i){
  const floor=tag.normal.z===1,box=i>=12&&!floor,base=tag.normal.clone(),right=tag.up.clone().cross(base)
  // Slid along the wall or the floor; a box face has no room for it.
  const at=box?tag.at.clone():tag.at.clone().addScaledVector(right,any(-.1,.1)).addScaledVector(tag.up,floor?any(-.1,.1):any(-.03,.03))
  const roll=Math.random()<.5?Math.PI/2*Math.floor(any(0,4)):any(0,2*Math.PI)
  const up=tag.up.clone().applyAxisAngle(base,roll),normal=base.clone()
  const tip=Math.random()<.5?0:floor?any(.65,1):any(.25,.6)
  // A floor tag leans toward the middle of the room: one that leans at a box cannot be seen.
  const lean=Math.atan2(-at.y,-at.x)+any(-.5,.5)
  const axis=floor?base.clone().cross(new T.Vector3(Math.cos(lean),Math.sin(lean),0)):right.clone().applyAxisAngle(base,any(0,2*Math.PI))
  up.applyAxisAngle(axis,tip);normal.applyAxisAngle(axis,tip)
  at.addScaledVector(base,SIZE*1.25/Math.SQRT2*Math.sin(tip)) // its low corner stays clear
  return {at,up,normal,floor}
}
const upright=(x,y,z,nx,ny)=>({at:new T.Vector3(x,y,z),up:new T.Vector3(0,0,1),normal:new T.Vector3(nx,ny,0)})
export const layout=[
  ...[-.9,0,.9].flatMap(x=>[upright(x,-1.171,.17,0,1),upright(x,1.171,.17,0,-1)]),
  ...[-.6,0,.6].flatMap(y=>[upright(-1.571,y,.17,1,0),upright(1.571,y,.17,-1,0)]),
  // A box face each, 2 mm proud of it: x, y, z and the way it faces.
  ...[[.973,0,.14,-1,0],[-.548,.45,.11,1,0],[-.752,.45,.11,-1,0],[-.8,-.428,.13,0,1],
    [.1,-.688,.1,0,1],[.3,.748,.11,0,-1],[.413,.26,.14,-1,0],[.413,-.26,.14,-1,0]].map(t=>upright(...t)),
  ...[[-1.2,0],[-.3,0],[.75,0],[-.35,-.45],[.75,.7],[.75,-.65]]
    .map(([x,y])=>({at:new T.Vector3(x,y,.004),up:new T.Vector3(0,1,0),normal:new T.Vector3(0,0,1)})),
].map(scatter).map((tag,i)=>({...tag,id:i+1,right:tag.up.clone().cross(tag.normal)}))

let wasm=null
const printed=[] // each marker twice: what the duck's camera sees, and what you see
const ticked=id=>document.getElementById(id).checked
// `known`: id → corners [[x,y]×4] in the map and the range it was measured from.
// `fix`: odometry → map, [x,y,yaw]. Not trusted until a known tag has been seen.
let known={},fix=null,trusted=true,looked=-1,before=null
const outlines=new T.Group()
surroundings.add(outlines)

WebAssembly.instantiate(Uint8Array.from(atob(tagsWasm),c=>c.charCodeAt(0))).then(({instance})=>{
  wasm=instance.exports
  for(const tag of layout){
    const bits=BigInt.asUintN(64,wasm.cells(tag.id)),canvas=document.createElement('canvas')
    canvas.width=canvas.height=10
    const pen=canvas.getContext('2d')
    pen.fillStyle='#fff';pen.fillRect(0,0,10,10);pen.fillStyle='#000';pen.fillRect(1,1,8,8);pen.fillStyle='#fff'
    for(let i=0;i<64;i++)if(bits>>BigInt(i)&1n)pen.fillRect(1+i%8,1+(i>>3),1,1)
    const map=new T.CanvasTexture(canvas)
    map.magFilter=T.NearestFilter;map.colorSpace=T.SRGBColorSpace
    const mesh=new T.Mesh(new T.PlaneGeometry(SIZE*1.25,SIZE*1.25),new T.MeshBasicMaterial({map,fog:false}))
    mesh.position.copy(tag.at)
    mesh.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(tag.right,tag.up,tag.normal))
    const twin=mesh.clone()
    course.add(mesh);surroundings.add(twin);printed.push(mesh,twin)
  }
  draw()
}).catch(e=>console.error(e))

const apply=([x,y,yaw],[px,py])=>[x+Math.cos(yaw)*px-Math.sin(yaw)*py,y+Math.sin(yaw)*px+Math.cos(yaw)*py]
// The rigid move in the plane that best takes each `from` point to its `to` point.
export function align(from,to){
  const mid=points=>[0,1].map(i=>points.reduce((sum,p)=>sum+p[i],0)/points.length),a=mid(from),b=mid(to)
  let sin=0,cos=0
  from.forEach((p,i)=>{
    const x=p[0]-a[0],y=p[1]-a[1],u=to[i][0]-b[0],v=to[i][1]-b[1]
    sin+=x*v-y*u;cos+=x*u+y*v
  })
  const yaw=Math.atan2(sin,cos),turned=apply([0,0,yaw],a)
  return [b[0]-turned[0],b[1]-turned[1],yaw]
}

// The tags in one picture: corners relative to the robot's odometry, and how far off they are.
function read(camera,heading,odom){
  const {width,height}=PHOTO,grey=photograph(camera)
  if(!grey)return []
  const at=wasm.input(grey.length) // may grow the memory, so read `buffer` after it
  new Uint8Array(wasm.memory.buffer,at,grey.length).set(grey)
  const count=wasm.detect(width,height,lensF,SIZE)
  const found=new Float64Array(wasm.memory.buffer,wasm.found(),count*13).slice()
  camera.updateWorldMatrix(true,false)
  const eye=camera.getWorldPosition(new T.Vector3())
  return Array.from({length:count},(_,i)=>{
    const at=13*i
    let corners=[0,1,2,3].map(c=>camera.localToWorld(new T.Vector3().fromArray(found,at+1+3*c)))
    const range=corners[0].distanceTo(eye),heights=corners.map(c=>c.z)
    // A tag lying on the floor: where its corners' rays meet the floor is better than the fit.
    if(Math.max(...heights)<.04&&Math.max(...heights)-Math.min(...heights)<.025)
      corners=corners.map(c=>eye.clone().lerp(c,(eye.z-.004)/(eye.z-c.z)))
    return {id:found[at],range,points:corners.map(c=>apply([odom[0],odom[1],odom[2]-heading],[c.x,c.y]))}
  })
}

function remember(seen,odom){
  const usable=seen.filter(tag=>tag.range<1.5),old=usable.filter(tag=>known[tag.id])
  if(old.length){
    const near=old.sort((a,b)=>a.range-b.range).slice(0,3)
    const from=near.flatMap(t=>t.points),to=near.flatMap(t=>known[t.id].points)
    // The gyro's heading stands, also through a carry: one 5 cm tag says too little about it, and a
    // wrong heading turns the whole map. The place moves part way, or all the way when it was lost.
    const off=[0,1].map(i=>from.reduce((sum,p,k)=>sum+to[k][i]-apply(fix,p)[i],0)/from.length),share=trusted?.3:1
    fix=[fix[0]+share*off[0],fix[1]+share*off[1],fix[2]]
    trusted=true
  }
  if(!trusted)return
  for(const tag of usable){
    const old=known[tag.id]
    if(old&&!(tag.range<.7*old.range&&usable.some(t=>t.id!==tag.id&&known[t.id])))continue
    known[tag.id]={points:tag.points.map(p=>apply(fix,p)),range:tag.range}
  }
}

// A square and the ID around each tag the camera has read: bright while it sees it, dim otherwise.
// Drawn on the tag itself, which only a simulator knows exactly, not where the drifting duck puts it.
const marks=new Map()
function label(id){
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=64
  const pen=canvas.getContext('2d')
  pen.fillStyle='#000c';pen.fillRect(0,0,128,64)
  pen.fillStyle='#5dff8f';pen.font='600 40px ui-monospace,monospace';pen.textAlign='center';pen.textBaseline='middle';pen.fillText(id,64,34)
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace
  const sprite=new T.Sprite(new T.SpriteMaterial({map,fog:false,transparent:true}))
  sprite.scale.set(.07,.035,1)
  return sprite
}
function mark(id){
  const t=layout[id-1],h=SIZE*.8 // clear of the tag's white margin
  const corners=[[1,1],[1,-1],[-1,-1],[-1,1]].map(([r,u])=>
    t.at.clone().addScaledVector(t.right,r*h).addScaledVector(t.up,u*h).addScaledVector(t.normal,.003))
  const line=new T.LineLoop(new T.BufferGeometry().setFromPoints(corners),new T.LineBasicMaterial({color:0x5dff8f,fog:false,transparent:true}))
  const text=label(id)
  text.position.copy(t.at)
  if(t.floor)text.position.z+=.02 // low, so a duck standing on the tag covers it
  else text.position.z+=h+.025
  line.raycast=text.raycast=()=>{} // marks only: Look at's ray goes through them
  outlines.add(line,text)
  return {line,label:text}
}
function draw(){
  for(const id of new Set([...Object.keys(known).map(Number),...seen.map(t=>t.id)])){
    if(!layout[id-1])continue
    if(!marks.has(id))marks.set(id,mark(id))
    const {line,label}=marks.get(id),bright=seen.some(t=>t.id===id)
    line.material.opacity=bright?1:.4
    label.material.opacity=bright?1:.55
  }
}
function unmark(){
  for(const {line,label} of marks.values()){
    line.geometry.dispose();line.material.dispose();label.material.map.dispose();label.material.dispose()
  }
  outlines.clear();marks.clear()
}

// Where a point seen from the duck (x, y around it, along the world's axes) is in the map, for the
// maps: the duck's odometry, corrected by the tags. Null while the place is in doubt.
export function placer(heading){
  const odom=window.autod.pose
  if(!odom||!trusted||!fix)return null
  const at=[odom[0],odom[1],odom[2]-heading]
  return p=>{const [x,y]=apply(fix,apply(at,[p.x,p.y]));return new T.Vector3(x,y,p.z)}
}
export const forget=()=>window.tagMap.forget()
export function atStart(){fix=[0,0,0];trusted=true;before=null}
let seen=[],took=0
// Four times a simulated second, unless the view swings: a fast swing blurs a real picture.
export function look(state,camera,heading){
  // The View card's switches: the markers in the room, their squares, and reading them.
  for(const mesh of printed)mesh.visible=ticked('tagShow')
  outlines.visible=ticked('tagBoxes')
  if(!ticked('tagRead')&&seen.length){seen=[];draw();document.getElementById('tagBadge').hidden=true}
  const odom=window.autod.pose
  if(!odom||state.t===undefined)return
  // The first picture of the arena starts the map where the duck is.
  fix??=(window.autod.start&&!Object.keys(known).length?align([[odom[0],odom[1]],apply(odom,[1,0])],[[window.autod.start[0],window.autod.start[1]],apply(window.autod.start,[1,0])]):[0,0,0])
  if(!wasm)return
  if(state.t<looked)looked=-1
  if(state.t-looked<.25)return
  looked=state.t
  camera.updateWorldMatrix(true,false)
  const eye=camera.getWorldPosition(new T.Vector3()),turn=camera.getWorldQuaternion(new T.Quaternion())
  const still=before&&eye.distanceTo(before.eye)<.08&&turn.angleTo(before.turn)<.3
  before={eye,turn}
  // Carried: odometry missed the move, so doubt the place until a known tag is seen. A fall moves
  // the duck little: the next tags put that right.
  const moved=!!(state.safety?.picked_up||state.safety?.fallen)
  if(state.safety?.picked_up)trusted=!Object.keys(known).length
  if(!still||moved||!ticked('tagRead'))return
  const start=performance.now()
  seen=read(camera,heading,odom)
  took=performance.now()-start
  if(seen.length)remember(seen,odom)
  draw()
  const badge=document.getElementById('tagBadge')
  badge.hidden=!seen.length
  badge.textContent='Tag '+seen.map(t=>t.id).join(' · ')
}
window.tagMap={
  // Whether there are tags to hold a map in place with.
  get used(){return ticked('tagShow')&&ticked('tagRead')&&Object.keys(known).length>0},
  // Odometry → the browser's maps. Null while the place is in doubt.
  get fix(){return trusted?fix||[0,0,0]:null},
  // The same for a robot map that sits at `frame` in the frame the tags correct.
  over(frame){const f=this.fix;return f&&frame?[...apply(f,frame),f[2]+frame[2]]:null},
  // Where tag `id` really is, for a test: top right, bottom right, bottom left, top left.
  truth(id){const t=layout[id-1];return [[1,1],[1,-1],[-1,-1],[-1,1]].map(([r,u])=>t.at.clone().addScaledVector(t.right,r*SIZE/2).addScaledVector(t.up,u*SIZE/2).toArray())},
  // For a test: how far off the read corners are when a camera looks at tag `id` from 25 cm in front of
  // it, or null when it is not read. `from`: the duck's place in the room.
  check(id,from){
    const t=layout[id-1],eye=new T.PerspectiveCamera(),forward=t.normal.clone().negate()
    const down=t.up.clone().negate(),right=down.clone().cross(forward)
    eye.position.copy(t.at).addScaledVector(t.normal,.25).sub(new T.Vector3(from[0],from[1],0))
    eye.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(right,down,forward))
    const tag=read(eye,0,[0,0,0]).find(tag=>tag.id===id)
    if(!tag)return null
    const truth=this.truth(id)
    return Math.max(...tag.points.map(([x,y])=>Math.min(...truth.map(c=>Math.hypot(c[0]-from[0]-x,c[1]-from[1]-y)))))
  },
  // The duck's place as the browser has it, [x,y], next to the odometry it corrects.
  report(){const odom=window.autod.pose;return {known:Object.keys(known).map(Number),seen:seen.map(t=>({id:t.id,range:t.range,points:t.points})),trusted,pose:fix&&odom?apply(fix,odom):null,fix,ms:took,tags:known}},
  forget(){known={};fix=null;trusted=true;before=null;seen=[];unmark()},
}
