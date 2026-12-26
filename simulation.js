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

export {course}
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
  const start=window.autod.start||[0,0,0]
  worker.postMessage({assets:physicsAssets,robot:brainWasm,course,start,ballAt:ballSpot(start),startEpoch:epoch})
}
// One ball for the whole visit, at a random place the duck can walk to in a straight line.
function ballSpot([x0,y0]){
  for(;;){
    const angle=Math.random()*2*Math.PI,r=.45+Math.random()*.5
    const spot=new T.Vector3(x0+r*Math.cos(angle),y0+r*Math.sin(angle),.045),way=new T.Vector3()
    if(Math.abs(spot.x)>1.53||Math.abs(spot.y)>1.13)continue
    const from=new T.Vector3(x0,y0,.045)
    if([...Array(20).keys()].every(i=>boxes.every(box=>box.distanceToPoint(way.copy(from).lerp(spot,(i+1)/20))>.1)))return spot.toArray()
  }
}
// Carry the duck: `point` is under the pointer, relative to the duck as the view draws it. The
// first call of a grab keeps where on the duck you took hold.
let grip=null
export function dragDuck(point){
  const px=point.x+x,py=point.y+y
  grip||={x:x-px,y:y-py}
  const to=new T.Vector3(Math.max(-1.45,Math.min(1.45,px+grip.x)),Math.max(-1.05,Math.min(1.05,py+grip.y)),.12)
  if(boxes.every(box=>box.distanceToPoint(to)>.1))worker?.postMessage({hold:[to.x,to.y]})
}
export function dropDuck(){grip=null;worker?.postMessage({drop:true})}
export function restart(){
  window.autod?.save()
  epoch++;sample=null;target=null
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
    status.push(valid?5:255)
    // As the VL53L8CX reports it, and `maploc` reads it: along the sensor's axis, not the beam.
    distance_mm.push(valid?Math.round(range*beam[0]*1000):0)
  }
  return {rows:8,cols:8,distance_mm,status}
}

// A still from the duck's camera as the real one delivers it, 1280×720 and 62° wide, in grey.
export const PHOTO={width:1280,height:720}
export const lensF=PHOTO.width/2/Math.tan(31*Math.PI/180)
const still=new T.PerspectiveCamera(2*Math.atan(PHOTO.height/2/lensF)*180/Math.PI,PHOTO.width/PHOTO.height,.008,8)
let film,colour
export function photograph(camera){
  if(!renderer)return null
  if(!film){
    film=new T.WebGLRenderTarget(PHOTO.width,PHOTO.height,{samples:4})
    film.texture.colorSpace=T.SRGBColorSpace
    colour=new Uint8Array(PHOTO.width*PHOTO.height*4)
  }
  camera.getWorldPosition(still.position).add(new T.Vector3(x,y,0))
  camera.getWorldQuaternion(still.quaternion)
  still.rotateX(Math.PI)
  renderer.setRenderTarget(film)
  renderer.render(cameraScene,still)
  renderer.readRenderTargetPixels(film,0,0,PHOTO.width,PHOTO.height,colour)
  renderer.setRenderTarget(null)
  const grey=new Uint8Array(PHOTO.width*PHOTO.height)
  for(let row=0;row<PHOTO.height;row++)for(let column=0;column<PHOTO.width;column++){
    const at=4*((PHOTO.height-1-row)*PHOTO.width+column) // WebGL rows run bottom to top
    grey[row*PHOTO.width+column]=(colour[at]*77+colour[at+1]*150+colour[at+2]*29)>>8
  }
  return grey
}

// The duck touches an obstacle when its trunk is this close to one.
const trunk=new T.Vector3()
export function bumped(){return !!sample&&boxes.some(b=>b.distanceToPoint(trunk.set(x,y,b.getCenter(trunk).z))<.1)}
export function action(name){worker?.postMessage({action:name})}
// Drag the ball: `point` is on the floor, relative to the duck as the view draws it. It stays
// inside the walls, and does not go into a box or the duck, which the physics would throw it out of.
export function dragBall(point){
  const to=new T.Vector3(Math.max(-1.53,Math.min(1.53,point.x+x)),Math.max(-1.13,Math.min(1.13,point.y+y)),.035)
  if(Math.hypot(to.x-x,to.y-y)>.1&&boxes.every(box=>box.distanceToPoint(to)>.036))worker?.postMessage({ball:[to.x,to.y]})
}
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
