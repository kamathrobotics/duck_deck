import {floorMap} from './floor-map.js'
import {action,mapGrid,record,mark,markers,target,surroundings,step,restart,bumped,sense} from './simulation.js'
window.practice={step,restart,action,bumped,mapGrid,record,mark,get target(){return target}}
import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {toCreasedNormals} from 'three/addons/utils/BufferGeometryUtils.js'

const el=id=>document.getElementById(id)
const V=T.Vector3
const renderer=new T.WebGLRenderer({antialias:true,canvas:el('world')})
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5))
const scene=new T.Scene(),eye=new T.PerspectiveCamera(40,1,.005,35)
eye.up.set(0,0,1)
scene.background=new T.Color(0x0d1219)
scene.fog=new T.FogExp2(0x0d1219,.36)
const orbit=new OrbitControls(eye,renderer.domElement)
orbit.enableDamping=true
orbit.dampingFactor=.08
orbit.minDistance=.25
orbit.maxDistance=3
orbit.maxPolarAngle=Math.PI/2-.03
orbit.zoomToCursor=true
orbit.touches.ONE=T.TOUCH.ROTATE
orbit.touches.TWO=T.TOUCH.DOLLY_PAN
scene.add(surroundings,...markers)
surroundings.traverse(o=>{
  if(!o.isMesh)return
  o.material=o.material.clone()
  o.material.transparent=true
  o.material.opacity=.32
  o.material.depthWrite=false
  o.renderOrder=-2
})
window.floorOverlay=floorMap(scene)
const grid=new T.GridHelper(16,320,0x345268,0x192f3e)
grid.rotation.x=Math.PI/2
grid.material.depthWrite=false
scene.add(grid,new T.HemisphereLight(0xfffaff,0xc6d4eb,2.1))
for(const [x,y,z,k] of [[1,-2,3,2.7],[-1,2,1,1.4]]){
  const light=new T.DirectionalLight(0xfff8ea,k)
  light.position.set(x,y,z);scene.add(light)
}
function group(parent){
  const o=new T.Group();parent.add(o);return o
}
function place(o,[p,[w,x,y,z]]){
  o.position.fromArray(p);o.quaternion.set(x,y,z,w).normalize()
}
// The mouth hinge in the head frame: the axis of the head's side bearing, along Y.
const jaw=new T.Group(),hinge=[.0032,0,-.018]
jaw.position.fromArray(hinge)
const base=group(scene), joints={},sites={},geos={}
const [tree,data]=duckModel
function bytes(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer}
const robotMeshes=[]
function build(n,parent){
  const body=group(parent)
  if(parent!==base)place(body,n.pose)
  const pivot=group(body)
  if(n.joint)joints[n.joint]=pivot
  for(const [key,p] of Object.entries(n.sites))place(sites[key]=group(pivot),p)
  for(const [name,p,rgb] of n.parts){
    if(!geos[name]){
      const [v,f]=data[name],g=geos[name]=new T.BufferGeometry()
      g.setAttribute('position',new T.Float32BufferAttribute(Float32Array.from(new Int16Array(bytes(v)),x=>x/200000),3))
      g.setIndex(new T.Uint32BufferAttribute(new Uint32Array(bytes(f)),1))
      // Keep CAD edges sharp: smooth only across faces less than 35° apart.
      // The helper merges points on a 0.01 grid, so work in millimetres.
      geos[name]=toCreasedNormals(g.scale(1000,1000,1000),35*Math.PI/180).scale(.001,.001,.001)
    }
    // Pollen's model has a lavender mouth lining; the real one is yellow like the soles.
    const lining=name==='jaw_soft'||name==='soft_mouth_top'
    const color=new T.Color(...(lining?[.957,.686,.137]:rgb)).convertSRGBToLinear()
    const mesh=new T.Mesh(geos[name],new T.MeshStandardMaterial({color,roughness:.58,metalness:.09}))
    robotMeshes.push(mesh)
    place(mesh,p);pivot.add(mesh)
    if(name==='jaw'||name==='jaw_soft'){
      mesh.position.sub(jaw.position);jaw.add(mesh);pivot.add(jaw)
    }
  }
  n.children.forEach(child=>build(child,pivot))
}
build(tree,base)
// Turbo from 0.1 to 4 m, styled as in kiwi_web. The legend in index.html shows the same scale.
const turbo=[0x30123b,0x4686fa,0x1ae4b6,0xa2fc3c,0xfaba39,0xe4460a,0x7a0403].map(c=>new T.Color(c))
function byDistance(m){
  const x=Math.max(0,Math.min(1,(m-.1)/3.9))*(turbo.length-1),i=Math.min(turbo.length-2,Math.floor(x))
  return turbo[i].clone().lerp(turbo[i+1],x-i)
}
const tof=group(base),cam=group(base)
const sensor=group(tof)
const dots=new T.InstancedMesh(new T.SphereGeometry(.005,12,8),new T.MeshBasicMaterial({fog:false}),64)
dots.frustumCulled=false
sensor.add(dots)
function lines(parent,count,color,opacity){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(count*6),3))
  const l=new T.LineSegments(g,new T.LineBasicMaterial({color,transparent:true,opacity,depthWrite:false}))
  l.frustumCulled=false;parent.add(l);return l
}
const rays=lines(sensor,64,0x46e0ff,.42)
scene.add(eye)
const defaults='left_hip_yaw left_hip_roll left_hip_pitch left_knee left_ankle neck_pitch head_pitch head_yaw head_roll mouth right_hip_yaw right_hip_roll right_hip_pitch right_knee right_ankle'.split(' ')
const beams=Array.from({length:64},(_,i)=>{
  const a=(3.5-i%8)*Math.PI/32,b=(3.5-Math.floor(i/8))*Math.PI/32
  return [Math.cos(b)*Math.cos(a),Math.cos(b)*Math.sin(a),Math.sin(b)]
})
function fromSite(target,site){
  target.position.copy(site.getWorldPosition(new V()))
  base.worldToLocal(target.position)
  target.quaternion.copy(base.quaternion).invert().multiply(site.getWorldQuaternion(new T.Quaternion()))
}
function update(s,model,frame,demo,turn=0){
  turning=Math.abs(turn)>.05
  canPush=demo&&!!s.joints
  if(!canPush)for(const m of markers)m.visible=false
  scene.fog.density=.095
  surroundings.visible=demo&&!!s.joints
  window.floorOverlay.position(s.odom)
  base.visible=!!s.joints?.length
  if(!base.visible)return
  base.position.z=demo?s.odom.position[2]:(model?.trunk_height_m||tree.pose[0][2])
  place(base,[[0,0,base.position.z],s.imu?.quat||[1,0,0,0]])
  // Keep the origin near the duck. Translate the repeating floor by odometry.
  const [x,y]=s.odom?.position||[0,0]
  grid.position.set(-(x%.05),-(y%.05),0)
  heading=s.odom?.yaw??new T.Euler().setFromQuaternion(base.quaternion,'ZYX').z
  if(!s.imu?.quat)base.rotation.set(0,0,heading)
  syncPosition(x,y)
  const names=model?.joint_names||defaults
  jaw.rotation.y=s.joints[names.indexOf('mouth')]||0
  for(const [name,pivot] of Object.entries(joints))pivot.rotation.z=s.joints[names.indexOf(name)]||0
  if(demo){
    fromSite(tof,sites.tof)
    fromSite(cam,sites.head_camera)
    cam.quaternion.multiply(new T.Quaternion(-.5,.5,-.5,.5))
    frame=sense(cam,tof,beams,el('arena'),s.lamp)
  }else{
    for(const [key,o] of [['tof',tof],['camera',cam]]){
      const p=s.frames?.[key]
      if(p)place(o,[p.pos,p.quat])
    }
  }
  const directions=demo?beams:model?.tof_beams
  sensor.visible=el('cloud').checked&&!!frame&&!!directions&&(demo||!!s.frames?.tof)
  rays.visible=el('rays').checked
  if(sensor.visible){
    let n=0
    frame.distance_mm.forEach((mm,i)=>{
      if(![5,9].includes(frame.status[i])||mm<=0||!directions[i]||n>=64)return
      const end=new V(...directions[i]).multiplyScalar(mm/1000)
      dots.setMatrixAt(n,new T.Matrix4().makeTranslation(end.x,end.y,end.z))
      dots.setColorAt(n,byDistance(mm/1000))
      rays.geometry.attributes.position.setXYZ(n*2+1,end.x,end.y,end.z);n++
    })
    dots.count=n;dots.instanceMatrix.needsUpdate=true
    if(dots.instanceColor)dots.instanceColor.needsUpdate=true
    rays.geometry.attributes.position.needsUpdate=true;rays.geometry.setDrawRange(0,n*2)
  }
  const video=el('video')
  // The camera is a picture-in-picture: the simulator's render or the robot's video.
  el('arena').hidden=!demo
  video.hidden=!(!demo&&video.readyState>=2)
  video.style.transform=`rotate(${video.dataset.rotation||0}deg)`

  if(demo)return frame
}
// Adapted from Pollen's chase camera in app/src/game/game.js, in Z-up axes.
// Odometry moves the environment here, so compensate the camera by the same
// translation before easing its target back toward the trunk.
const homeRadius=Math.hypot(.55,.35,.7),pitch=.42
let following=true,heading=0,filtered=0,bearing=0,tracking=false,turning=false
let lastPosition=null,homePending=true,homed=false,homing=false
const up=new V(0,0,1)
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const offset=new V(),behind=new V()
function behindDuck(yaw){
  return behind.set(-Math.cos(yaw)*Math.cos(pitch),-Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch))
}
// Follow keeps the angle you choose and turns with the duck. It never changes the zoom.
// Switching it on swings the view behind the duck.
function follow(on){
  following=on
  orbit.zoomToCursor=orbit.enablePan=!on
  restUntil=0
  el('follow').setAttribute('aria-pressed',String(on))
  if(on){filtered=bearing=heading;tracking=false;homing=true}
}
function syncPosition(x,y){
  if(homePending){
    filtered=bearing=heading
    tracking=false
    const radius=homed?eye.position.distanceTo(orbit.target):homeRadius
    orbit.target.copy(base.position)
    eye.position.copy(orbit.target).addScaledVector(behindDuck(heading),radius)
    homePending=false;homed=true
  }else if(lastPosition){
    offset.set(lastPosition.x-x,lastPosition.y-y,0)
    orbit.target.add(offset)
    eye.position.add(offset)
    topOrbit.target.add(offset)
    topEye.position.add(offset)
  }
  lastPosition={x,y}
}
function chase(){
  if(!base.visible||homePending)return
  offset.copy(base.position).sub(orbit.target)
  offset.x*=.06;offset.y*=.06;offset.z*=.015
  orbit.target.add(offset)
  eye.position.add(offset)
  if(!following)return
  filtered=wrap(filtered+wrap(heading-filtered)*(turning ? .5 : .04))
  const error=wrap(filtered-bearing),before=bearing
  if(turning||Math.abs(error)>.17)tracking=true
  if(tracking){
    bearing=wrap(bearing+error*(turning ? .5 : .10))
    if(!turning&&Math.abs(error)<.03)tracking=false
  }
  offset.copy(eye.position).sub(orbit.target).applyAxisAngle(up,wrap(bearing-before))
  if(homing){
    const radius=offset.length()
    offset.normalize().lerp(behindDuck(bearing),.05)
    if(offset.angleTo(behind)<.02)homing=false
    offset.setLength(radius)
  }
  eye.position.copy(orbit.target).add(offset)
  eye.lookAt(orbit.target)
}
el('follow').onclick=()=>follow(!following)
// Top view, as in kiwi_web: a flat map that you can turn, pan and zoom. With Follow on, the duck's
// front starts up, and 1.5 s after you let go the view glides back, keeping your angle and zoom.
const topEye=new T.OrthographicCamera(-1,1,1,-1,.1,20)
topEye.up.copy(up)
const topOrbit=new OrbitControls(topEye,renderer.domElement)
topOrbit.enabled=false
topOrbit.screenSpacePanning=true
topOrbit.minPolarAngle=topOrbit.maxPolarAngle=.001
topOrbit.minZoom=.4;topOrbit.maxZoom=4
topOrbit.touches.TWO=T.TOUCH.DOLLY_PAN
let topView=false,turned=0,held=null,restUntil=0
// The direction that is up on the screen.
const topYaw=()=>Math.atan2(topOrbit.target.y-topEye.position.y,topOrbit.target.x-topEye.position.x)
function aimTop(yaw){
  topEye.position.set(topOrbit.target.x-Math.cos(yaw)*.005,topOrbit.target.y-Math.sin(yaw)*.005,topOrbit.target.z+5)
  topEye.lookAt(topOrbit.target)
}
topOrbit.addEventListener('start',()=>{held??=topYaw()})
topOrbit.addEventListener('end',()=>{
  if(held!==null)turned=wrap(turned+topYaw()-held)
  held=null;restUntil=performance.now()+1500
})
el('top').onclick=()=>{
  topView=!topView
  topOrbit.enabled=topView;orbit.enabled=!topView
  el('top').textContent=topView?'3D view':'Top view'
  if(!topView){if(following)follow(true);return}
  turned=0;held=null;restUntil=0
  topEye.zoom=1;topEye.updateProjectionMatrix()
  topOrbit.target.copy(base.position)
  aimTop(following?bearing:0)
}
function lookDown(){
  if(!following||held!==null||performance.now()<restUntil)return
  offset.copy(base.position).sub(topOrbit.target).multiplyScalar(.1)
  topOrbit.target.add(offset);topEye.position.add(offset)
  const yaw=topYaw()
  aimTop(yaw+wrap(bearing+turned-yaw)*.2)
}
let canPush=false,tap=null
const surface=renderer.domElement
surface.addEventListener('pointerdown',e=>{
  tap=e.isPrimary&&e.button===0?{x:e.clientX,y:e.clientY}:null
  homing=false // your drag wins over the swing
})
surface.addEventListener('pointermove',e=>{
  if(tap&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>5)tap=null
})
surface.addEventListener('pointercancel',()=>{tap=null})
surface.addEventListener('pointerup',e=>{
  const click=tap;tap=null
  if(!click||!canPush||Math.hypot(e.clientX-click.x,e.clientY-click.y)>5)return
  const cast=new T.Raycaster()
  cast.setFromCamera({x:2*e.clientX/innerWidth-1,y:1-2*e.clientY/innerHeight},topView?topEye:eye)
  if(cast.intersectObjects(robotMeshes,false).length)window.simTap?.(null)
  else{
    const hit=cast.ray.intersectPlane(new T.Plane(new V(0,0,1),0),new V())
    if(hit)window.simTap?.(hit)
  }
})
window.resetChase=()=>{homePending=true;lastPosition=null}
follow(true)
function resize(){
  eye.aspect=innerWidth/innerHeight;eye.updateProjectionMatrix()
  // 2.4 m from the bottom of the screen to the top.
  topEye.left=-1.2*eye.aspect;topEye.right=1.2*eye.aspect;topEye.top=1.2;topEye.bottom=-1.2
  topEye.updateProjectionMatrix()
  renderer.setSize(innerWidth,innerHeight)
}
resize();addEventListener('resize',resize)
renderer.setAnimationLoop(()=>{
  if(topView)topOrbit.update();else orbit.update()
  chase()
  if(topView)lookDown()
  renderer.render(scene,topView?topEye:eye)
})
window.updateScene=update
