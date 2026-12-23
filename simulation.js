import * as T from 'three'

// World coordinates in metres. The same boxes define contacts, camera and range returns.
const boxes=[], course=new T.Group()
const cube=new T.BoxGeometry()
function block(x,y,z,w,d,h,color,solid=false){
  const mesh=new T.Mesh(cube,new T.MeshStandardMaterial({color}))
  mesh.scale.set(w,d,h)
  mesh.position.set(x,y,z)
  course.add(mesh)
  if(solid)boxes.push(new T.Box3().setFromCenterAndSize(mesh.position,mesh.scale))
}
const orange=0xff7229,cyan=0x18b9ce
function obstacle(x,y,w,d,h,color){
  block(x,y,h/2,w,d,h,color,true)
  for(const z of [.028,h-.04])block(x,y,z,w+.002,d+.002,.022,0xffeed3)
  block(x,y,h+.001,w,d,.002,0x263346)
}
for(const sign of [-1,1]){
  obstacle(sign*1.6,0,.05,2.4,.32,0x435673)
  obstacle(0,sign*1.2,3.2,.05,.32,0x435673)
  for(let i=-6;i<=6;i++)block(i*.24,sign*1.2,.16,.025,.054,.21,i%2?cyan:orange)
  for(let i=-4;i<=4;i++)block(sign*1.6,i*.24,.16,.054,.025,.21,i%2?orange:cyan)
}
for(const side of [-1,1])obstacle(.48,side*.26,.13,.16,.31,orange)
obstacle(1.09,0,.23,.49,.33,cyan)
obstacle(-.65,.45,.2,.7,.25,cyan)
obstacle(-.8,-.52,.48,.18,.3,orange)
obstacle(.1,-.77,.28,.16,.21,cyan)
obstacle(.3,.84,.42,.18,.22,orange)
for(let i=-4;i<8;i++)for(const side of [-1,1])
  block(i*.1,.139*side,.001,.056,.012,.002,0xffcf5a)

const cameraScene=new T.Scene()
cameraScene.background=new T.Color(0x88c4ed)
cameraScene.add(course,new T.HemisphereLight(0xfffaf0,0x98b2cd,2))
const sun=new T.DirectionalLight(0xfff8ec,2.1)
sun.position.set(-2,-3,4)
cameraScene.add(sun)
const floor=new T.Mesh(new T.PlaneGeometry(10,10),new T.MeshStandardMaterial({color:0x394659}))
floor.position.z=-.002
const tiles=new T.GridHelper(4,40,0x9ca9bf,0x697b90)
tiles.rotation.x=Math.PI/2
cameraScene.add(floor,tiles)
const lens=new T.PerspectiveCamera(62,640/420,.008,8)
let renderer
export const surroundings=course.clone()
let epoch=0,worker,sample,error='',received=0
let x=0,y=0
function launch(){
  const url=URL.createObjectURL(new Blob([workerCode],{type:'text/javascript'}))
  worker=new Worker(url)
  URL.revokeObjectURL(url)
  worker.onerror=e=>{error=e.message||'Simulation failed to start'}
  worker.onmessage=({data})=>{
    if(data.error){error=data.error;console.error(error);return}
    if(data.epoch!==epoch)return
    sample=data.state
    received=performance.now()
  }
  const course=boxes.map(box=>{
    const center=box.getCenter(new T.Vector3()).toArray().join(' ')
    const size=box.getSize(new T.Vector3()).multiplyScalar(.5).toArray().join(' ')
    return '<geom type="box" pos="'+center+'" size="'+size+'"/>'
  }).join('')
  worker.postMessage({assets:physicsAssets,course,startEpoch:epoch})
}
export function restart(){
  epoch++;sample=null;target=null;cells.fill('?')
  if(worker){worker.terminate();worker=null}
  error=''
}
export function step(input,paused=false){
  if(!worker)launch()
  worker.postMessage({input,epoch,paused})
  if(error)throw Error(error.split('\n')[0])
  if(!sample||performance.now()-received>700)return null
  ;[x,y]=sample.odom.position
  return sample
}
const ray=new T.Ray(),hit=new T.Vector3(),q=new T.Quaternion()
const lamp=new T.SpotLight(0xfff6dd,1.8,3,Math.PI/6,.5)
cameraScene.add(lamp,lamp.target)
export function sense(camera,tof,beams,canvas,lit){
  markersAtPose()
  lamp.visible=!!lit
  surroundings.position.set(-x,-y,0)
  if(!renderer)renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true})
  const offset=new T.Vector3(x,y,0)
  camera.getWorldPosition(lens.position).add(offset)
  camera.getWorldQuaternion(lens.quaternion)
  lens.rotateX(Math.PI) // OpenCV to Three camera axes
  lamp.position.copy(lens.position)
  lamp.target.position.copy(lens.position).add(lens.getWorldDirection(new T.Vector3()))
  renderer.render(cameraScene,lens)
  tof.getWorldPosition(ray.origin).add(offset)
  tof.getWorldQuaternion(q)
  const distance_mm=[],status=[]
  for(const beam of beams){
    ray.direction.fromArray(beam).applyQuaternion(q)
    let range=ray.direction.z<0?-ray.origin.z/ray.direction.z:Infinity
    for(const box of boxes)if(ray.intersectBox(box,hit))range=Math.min(range,hit.distanceTo(ray.origin))
    if(ball.visible&&ray.intersectSphere(ballBounds,hit))range=Math.min(range,hit.distanceTo(ray.origin))
    const valid=range>0&&range<=4
    if(recording&&valid&&!sample.safety.fallen)traceRange(range)
    status.push(valid?5:255)
    distance_mm.push(valid?Math.round(range*1000):0)
  }
  return {rows:8,cols:8,distance_mm,status}
}

// The duck touches an obstacle when its trunk is this close to one.
const trunk=new T.Vector3()
export function bumped(){return !!sample&&boxes.some(b=>b.distanceToPoint(trunk.set(x,y,b.getCenter(trunk).z))<.1)}
export function action(name){worker?.postMessage({action:name})}
const ball=new T.Mesh(new T.SphereGeometry(.035,24,16),new T.MeshStandardMaterial({color:0xb536ff}))
const spot=new T.Mesh(new T.SphereGeometry(.013),new T.MeshBasicMaterial({color:0xff162e}))
const ballBounds=new T.Sphere(ball.position,.035)
cameraScene.add(ball,spot)
export const markers=[ball.clone(),spot.clone()]
export let target=null
export function mark(point){target=point?[point.x+x,point.y+y,.013]:null}
function markersAtPose(){
  const coords=[sample?.ball,target]
  for(const [i,obj] of [ball,spot].entries()){
    obj.visible=markers[i].visible=!!coords[i]
    if(!obj.visible)continue
    obj.position.fromArray(coords[i])
    markers[i].position.copy(obj.position).sub(new T.Vector3(x,y,0))
  }
}

// Sim-only occupancy grid. Project the same ToF rays the viewer displays.
const width=96,height=76,res_m=.04,origin=[-1.92,-1.52]
const cells=Array(width*height).fill('?'),point=new T.Vector3()
function traceRange(range){
  const steps=Math.ceil(2*range/res_m)
  for(let i=0;i<=steps;i++){
    ray.at(range*i/steps,point)
    const col=Math.floor((point.x-origin[0])/res_m)
    const row=Math.floor((point.y-origin[1])/res_m)
    if(col<0||row<0||col>=width||row>=height)break
    const index=row*width+col
    if(i===steps&&point.z>.025)cells[index]='#'
    else if(cells[index]==='?')cells[index]='.'
  }
}
let recording=false
export function record(on){recording=on}
export function mapGrid(){
  return {width,height,res_m,origin,cells:cells.join(''),pose:{x,y,yaw:sample?.odom.yaw||0}}
}
