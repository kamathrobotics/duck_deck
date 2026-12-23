import {floorMap} from './floor-map.js'
import {action,mapGrid,record,mark,markers,target,surroundings,step,restart,sense} from './simulation.js'
window.practice={step,restart,action,mapGrid,record,mark,get target(){return target}}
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
const jawParts=[]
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
    const color=new T.Color(...rgb).convertSRGBToLinear()
    const mesh=new T.Mesh(geos[name],new T.MeshStandardMaterial({color,roughness:.58,metalness:.09}))
    robotMeshes.push(mesh)
    place(mesh,p);pivot.add(mesh)
    if(name==='jaw'||name==='jaw_soft')jawParts.push([mesh,mesh.quaternion.clone()])
  }
  n.children.forEach(child=>build(child,pivot))
}
build(tree,base)
// The visual mesh and the daemon's alpha kinematic tree differ. Use the
// daemon's named trunk-relative transforms when supplied, never array order.
const overlay=group(base),links=[],mounts=[]
const axes=new T.AxesHelper(.025)
axes.setColors(0xff5050,0x42ed86,0x479fff)
Object.assign(axes.material,{depthTest:false,depthWrite:false,transparent:true,fog:false})
axes.renderOrder=10
const tip=new T.ConeGeometry(.0025,.006,8)
const colors=[0xff5050,0x42ed86,0x479fff]
const pointers=colors.map(color=>new T.MeshBasicMaterial({color,transparent:true,depthTest:false,depthWrite:false,fog:false}))
function triad(parent){
  parent.add(axes.clone())
  for(let i=0;i<3;i++){
    const arrow=new T.Mesh(tip,pointers[i])
    arrow.position.setComponent(i,.025)
    arrow.quaternion.setFromUnitVectors(arrow.up,arrow.position.clone().normalize())
    arrow.renderOrder=11
    parent.add(arrow)
  }
}
function addFrames(node,parent){
  const origin=group(overlay)
  if(node.joint){
    triad(origin)
    links.push({origin,parent,node})
  }
  for(const [name,pose] of Object.entries(node.sites)){
    const mount=group(overlay)
    triad(mount)
    mount.scale.setScalar(1.35)
    const ring=new T.Mesh(new T.RingGeometry(.003,.0045,24),new T.MeshBasicMaterial({
      color:0xffdd85,transparent:true,depthTest:false,depthWrite:false,side:T.DoubleSide
    }))
    ring.renderOrder=12
    mount.add(ring)
    const label=document.createElement('span')
    label.className='imu-label'
    label.hidden=true
    label.textContent=name==='imu'?'Trunk IMU':'Head IMU'
    el('world').after(label)
    mounts.push({name,origin,mount,pose,ring,label})
  }
  node.children.forEach(child=>addFrames(child,origin))
}
addFrames(frameModel,null)
function updateFrames(s,model,names){
  const showJoints=el('jointFrames').checked
  const showIMUs=el('imuFrames').checked
  overlay.visible=showJoints||showIMUs
  el('axisKey').hidden=!overlay.visible
  if(!overlay.visible)return
  const poses=new Map(model?.skeleton?.map((link,i)=>[link.name,s.skeleton?.[i]]))
  for(const {origin,parent,node} of links){
    origin.visible=showJoints
    const live=poses.get(node.name)
    if(live)place(origin,[live.pos,live.quat])
    else{
      place(origin,node.pose)
      origin.rotateZ(s.joints[names.indexOf(node.joint)]||0)
      origin.position.applyQuaternion(parent.quaternion).add(parent.position)
      origin.quaternion.premultiply(parent.quaternion)
    }
  }
  for(const {name,origin,mount,pose} of mounts){
    mount.visible=showIMUs
    const live=name==='imu_head'&&s.frames?.head_imu
    if(live)place(mount,[live.pos,live.quat])
    else{
      place(mount,pose)
      mount.position.applyQuaternion(origin.quaternion).add(origin.position)
      mount.quaternion.premultiply(origin.quaternion)
    }
  }
}
function labelMounts(){
  for(const {mount,label,ring,name} of mounts){
    label.hidden=!base.visible||!overlay.visible||!mount.visible
    if(label.hidden)continue
    ring.quaternion.copy(mount.getWorldQuaternion(new T.Quaternion())).invert().multiply(eye.quaternion)
    const p=mount.getWorldPosition(new V()).project(eye)
    label.hidden=Math.abs(p.z)>1||Math.abs(p.x)>1||Math.abs(p.y)>1
    label.style.left=((1+p.x)*innerWidth/2+(name==='imu'?-94:30))+'px'
    label.style.top=((1-p.y)*innerHeight/2)+'px'
  }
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
const frustum=lines(cam,8,0xff983f,.58)
const screen=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({side:T.DoubleSide,fog:false}))
cam.add(screen)
scene.add(eye)
const driveImage=new T.Mesh(screen.geometry,screen.material)
eye.add(driveImage)
driveImage.visible=false
driveImage.renderOrder=-1
const preview=new T.CanvasTexture(el('arena')), live=new T.VideoTexture(el('video'))
for(const tex of [preview,live]){tex.colorSpace=T.SRGBColorSpace;tex.center.set(.5,.5)}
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
  scene.fog.density=following ? .095 : .36
  surroundings.visible=demo&&!!s.joints&&!following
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
  updateFrames(s,model,names)
  for(const [part,rest] of jawParts){
    part.quaternion.copy(rest)
    part.rotateX(s.joints[names.indexOf('mouth')]||0)
  }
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
      dots.setColorAt(n,new T.Color(mm<200?0xff5476:mm<350?0xffb043:0x42ebfc))
      rays.geometry.attributes.position.setXYZ(n*2+1,end.x,end.y,end.z);n++
    })
    dots.count=n;dots.instanceMatrix.needsUpdate=true
    if(dots.instanceColor)dots.instanceColor.needsUpdate=true
    rays.geometry.attributes.position.needsUpdate=true;rays.geometry.setDrawRange(0,n*2)
  }
  const video=el('video')
  cam.visible=el('image').checked&&(demo||!!s.frames?.camera&&video.readyState>=2)
  if(cam.visible){
    const tex=demo?preview:live
    const angle=demo?0:Number(video.dataset.rotation||0)
    tex.rotation=angle*Math.PI/180
    if(demo)preview.needsUpdate=true
    if(screen.material.map!==tex){screen.material.map=tex;screen.material.needsUpdate=true}
    const d=Number(el('plane').value),w=.33
    const ratio=demo?640/420:video.videoWidth/video.videoHeight
    const h=w/(angle%180?1/ratio:ratio)
    screen.position.z=d
    screen.scale.set(w,-h,1)
    screen.material.opacity=.88
    screen.material.transparent=true
    screen.material.depthWrite=false
    const corners=[[-w,-h],[w,-h],[w,h],[-w,h]]
    const a=frustum.geometry.attributes.position
    corners.forEach(([x,y],i)=>{
      const [u,v]=corners[(i+1)%4]
      a.setXYZ(2*i+1,x/2,y/2,d);a.setXYZ(8+2*i,x/2,y/2,d);a.setXYZ(9+2*i,u/2,v/2,d)
    })
    a.needsUpdate=true
  }
  grid.visible=el('floor').checked

  if(demo)return frame
}
// Adapted from Pollen's chase camera in app/src/game/game.js, in Z-up axes.
// Odometry moves the environment here, so compensate the camera by the same
// translation before easing its target back toward the trunk.
const homeRadius=Math.hypot(.55,.35,.7),pitch=.42
let following=true,heading=0,filtered=0,bearing=0,tracking=false,turning=false
let lastPosition=null,homePending=true
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const offset=new V(),behind=new V()
function behindDuck(yaw){
  return behind.set(-Math.cos(yaw)*Math.cos(pitch),-Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch))
}
function follow(on){
  following=on
  orbit.zoomToCursor=!on
  el('plane').parentElement.style.display=on?'none':''
  el('follow').setAttribute('aria-pressed',String(on))
  el('follow').textContent=on?'Following ✓':'Follow'
  if(on){
    filtered=bearing=heading
    tracking=false
  }
}
function syncPosition(x,y){
  if(homePending){
    filtered=bearing=heading
    tracking=false
    orbit.target.copy(base.position)
    eye.position.copy(orbit.target).addScaledVector(behindDuck(heading),homeRadius)
    homePending=false
  }else if(lastPosition){
    offset.set(lastPosition.x-x,lastPosition.y-y,0)
    orbit.target.add(offset)
    eye.position.add(offset)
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
  const error=wrap(filtered-bearing)
  if(turning||Math.abs(error)>.17)tracking=true
  if(tracking){
    bearing=wrap(bearing+error*(turning ? .5 : .10))
    if(!turning&&Math.abs(error)<.03)tracking=false
  }
  const radius=eye.position.distanceTo(orbit.target)
  offset.copy(eye.position).sub(orbit.target).normalize()
  offset.lerp(behindDuck(bearing),.05).setLength(radius)
  eye.position.copy(orbit.target).add(offset)
  eye.lookAt(orbit.target)
}
el('follow').onclick=()=>follow(!following)
let canPush=false,tap=null
const surface=renderer.domElement
surface.addEventListener('pointerdown',e=>{
  tap=e.isPrimary&&e.button===0?{x:e.clientX,y:e.clientY}:null
  if(!tap)follow(false)
})
surface.addEventListener('pointermove',e=>{
  if(tap&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>5){tap=null;follow(false)}
})
surface.addEventListener('pointercancel',()=>{tap=null})
surface.addEventListener('pointerup',e=>{
  const click=tap;tap=null
  if(!click||!canPush||Math.hypot(e.clientX-click.x,e.clientY-click.y)>5)return
  const cast=new T.Raycaster()
  cast.setFromCamera({x:2*e.clientX/innerWidth-1,y:1-2*e.clientY/innerHeight},eye)
  if(cast.intersectObjects(robotMeshes,false).length)window.simTap?.(null)
  else{
    const hit=cast.ray.intersectPlane(new T.Plane(new V(0,0,1),0),new V())
    if(hit)window.simTap?.(hit)
  }
})
window.resetChase=()=>{homePending=true;lastPosition=null;follow(true)}
follow(true)
function resize(){
  eye.aspect=innerWidth/innerHeight;eye.updateProjectionMatrix()
  renderer.setSize(innerWidth,innerHeight)
}
resize();addEventListener('resize',resize)
renderer.setAnimationLoop(()=>{
  orbit.update()
  chase()
  // Leave room for the video without changing the chase radius or pitch.
  const shift=following&&base.visible&&cam.visible ? innerHeight*.18 : 0
  if(shift)eye.setViewOffset(innerWidth,innerHeight,0,-shift,innerWidth,innerHeight)
  else if(eye.view?.enabled)eye.clearViewOffset()
  screen.visible=frustum.visible=!following
  driveImage.visible=following&&base.visible&&cam.visible
  // Keep the feed upright and stable as the head and depth readings change.
  if(driveImage.visible){
    const ratio=Math.abs(screen.scale.x/screen.scale.y)
    const depth=eye.position.distanceTo(orbit.target)+Number(el('plane').value)
    const units=2*depth*Math.tan(eye.fov*Math.PI/360)/innerHeight
    const width=Math.min(Math.max(240,innerWidth-600),innerHeight*.46*ratio)
    const height=width/ratio
    driveImage.position.set(0,(innerHeight/2+shift-82-height/2)*units,-depth)
    driveImage.scale.set(width*units,height*units,1)
  }
  if(cam.visible){
    const local=cam.worldToLocal(eye.position.clone())
    screen.scale.x=Math.abs(screen.scale.x)*(local.z>screen.position.z?-1:1)
  }
  labelMounts()
  renderer.render(scene,eye)
})
window.updateScene=update
