import {floorMap,voxelMap,mapView} from './floor-map.js'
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
window.voxels=voxelMap(scene)
const drawMapCard=mapView(document.getElementById('map3d'),window.voxels,window.floorOverlay)
function save(name,url){Object.assign(document.createElement('a'),{href:url,download:name}).click()}
const stamp=()=>new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')
document.getElementById('savePly').onclick=()=>{
  const url=URL.createObjectURL(new Blob([window.voxels.ply()]))
  save('duck-map-'+stamp()+'.ply',url)
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
document.getElementById('savePng').onclick=()=>{
  const name='duck-floor-'+stamp(),data=window.floorOverlay.zip(name)
  if(!data)return
  const url=URL.createObjectURL(new Blob([data],{type:'application/zip'}))
  save(name+'.zip',url)
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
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
// The camera picture, turned upright, drawn into a canvas of ours.
function upright(canvas,pen,demo,size){
  const source=el(demo?'arena':'video')
  const sw=demo?source.width:source.videoWidth,sh=demo?source.height:source.videoHeight
  if(!sw||!sh)return false
  const turn=demo?0:Number(source.dataset.rotation||0),k=size?size/Math.max(sw,sh):1
  const w=Math.round((turn%180?sh:sw)*k),h=Math.round((turn%180?sw:sh)*k)
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
  pen.save()
  pen.translate(w/2,h/2);pen.rotate(turn*Math.PI/180)
  pen.drawImage(source,-sw*k/2,-sh*k/2,sw*k,sh*k)
  pen.restore()
  return true
}
// Small, to colour the 3D map.
const snap=document.createElement('canvas'),pen=snap.getContext('2d',{willReadFrequently:true})
function photo(demo){
  return upright(snap,pen,demo,160)?pen.getImageData(0,0,snap.width,snap.height):null
}
// Pictures and video of the camera, made and saved in the browser.
const film=document.createElement('canvas'),brush=film.getContext('2d')
let recorder=null,startedAt=0,shotAt=-1e9,simulated=true
el('snap').onclick=()=>{
  if(!upright(film,brush,simulated))return
  save('duck-photo-'+stamp()+'.png',film.toDataURL('image/png'))
  shotAt=performance.now()
  el('flash').classList.remove('on');void el('flash').offsetWidth;el('flash').classList.add('on')
}
function stopRecording(){if(recorder?.state==='recording')recorder.stop()}
window.stopRecording=stopRecording
el('record').onclick=()=>{
  if(recorder)return stopRecording()
  if(!upright(film,brush,simulated))return
  const type=['video/mp4','video/webm'].find(t=>MediaRecorder.isTypeSupported(t)),parts=[]
  recorder=new MediaRecorder(film.captureStream(30),{mimeType:type})
  recorder.ondataavailable=e=>parts.push(e.data)
  recorder.onstop=()=>{
    const url=URL.createObjectURL(new Blob(parts,{type}))
    save('duck-video-'+stamp()+'.'+type.split('/')[1],url)
    setTimeout(()=>URL.revokeObjectURL(url),1000)
    recorder=null;filming()
  }
  recorder.start(1000);startedAt=performance.now();filming()
}
// Draws the next video frame and keeps the recording badge up to date.
function filming(){
  const on=!!recorder
  el('pip').classList.toggle('recording',on)
  el('record').setAttribute('aria-pressed',String(on))
  el('record').title=el('record').ariaLabel=on?'Stop recording':'Record video'
  if(!on)return
  upright(film,brush,simulated)
  const s=Math.floor((performance.now()-startedAt)/1000)
  el('recTime').textContent=String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')
}
// ponytail: assumes a 62° vertical camera angle and no lens distortion, as Look at does.
function colourAt(image,point){
  const p=cam.worldToLocal(point.clone()) // x right, y down, z forward
  if(!image||p.z<=0)return null
  const f=image.height/2/Math.tan(31*Math.PI/180)
  const u=Math.floor(image.width/2+p.x/p.z*f),v=Math.floor(image.height/2+p.y/p.z*f)
  if(u<0||v<0||u>=image.width||v>=image.height)return null
  const i=4*(v*image.width+u),d=image.data
  return new T.Color().setRGB(d[i]/255,d[i+1]/255,d[i+2]/255,T.SRGBColorSpace)
}
let mapped=null,mappedAt=0
function buildMap(s,frame,directions,demo){
  const on=el('mapToggle').getAttribute('aria-pressed')==='true'
  if(window.voxels.use(demo?'sim':el('host').value))window.floorOverlay.forget()
  window.voxels.show(s.odom,el('solidView').checked)
  drawMapCard(s.odom)
  const taking=on&&window.voxels.ready(s.safety)
  el('mapCard').classList.toggle('mapping',on)
  el('mapCard').classList.toggle('paused',on&&!taking)
  el('mapBadge').textContent=taking?'Mapping':'Paused'
  el('savePly').disabled=!window.voxels.count
  el('savePng').disabled=!window.floorOverlay.has
  if(!on||!window.voxels.ready(s.safety)||!frame||frame===mapped||!directions||!s.odom?.position)return
  if(!(demo||s.frames?.tof)||performance.now()-mappedAt<150)return
  mapped=frame;mappedAt=performance.now()
  base.updateMatrixWorld(true)
  const points=[]
  frame.distance_mm.forEach((mm,i)=>{
    if([5,9].includes(frame.status[i])&&mm>0&&directions[i])
      points.push(sensor.localToWorld(new V(...directions[i]).multiplyScalar(mm/1000)))
  })
  const image=demo||s.frames?.camera?photo(demo):null
  window.voxels.add(sensor.localToWorld(new V()),points,points.map(p=>colourAt(image,p)),s.odom)
}
// The camera picture in the 3D view: 33 cm wide, 60 cm in front of the camera, as in the first version.
const reach=.6,span=.33,film3d=document.createElement('canvas'),brush3d=film3d.getContext('2d')
const screen=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({side:T.DoubleSide,fog:false,transparent:true,opacity:.9}))
screen.position.z=reach;screen.rotation.x=Math.PI // the camera frame has y down and z forward
const corners=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]].map(([x,y])=>new V(x,y,1))
const outline=new T.LineSegments(new T.BufferGeometry().setFromPoints(
  corners.flatMap((c,i)=>[new V(),c,c,corners[(i+1)%4]])),new T.LineBasicMaterial({color:0xffcd86,fog:false}))
cam.add(screen,outline)
screen.visible=outline.visible=false
let filmedAt=0
function showCamera(demo,placed){
  const on=el('camView').checked&&placed
  outline.visible=on&&el('frustum').checked
  if(!on){screen.visible=false;return}
  if(performance.now()-filmedAt<100)return
  filmedAt=performance.now()
  const {width,height}=film3d
  if(!upright(film3d,brush3d,demo,320))return
  captureMarks()
  if(!screen.material.map||film3d.width!==width||film3d.height!==height){
    screen.material.map?.dispose()
    screen.material.map=new T.CanvasTexture(film3d)
    screen.material.map.colorSpace=T.SRGBColorSpace
    screen.material.needsUpdate=true
  }
  screen.material.map.needsUpdate=true
  const tall=span*film3d.height/film3d.width
  screen.scale.set(span,tall,1);outline.scale.set(span,tall,reach)
  screen.visible=true
}
// The same flash and recording badge as on the camera card. They are not part of the photo or video.
function captureMarks(){
  const {width:w,height:h}=film3d,now=performance.now()
  if(recorder){
    brush3d.strokeStyle='#ff3b4e';brush3d.lineWidth=8;brush3d.strokeRect(0,0,w,h)
    brush3d.fillStyle='#000b';brush3d.fillRect(10,10,142,28)
    brush3d.fillStyle='#fff';brush3d.font='bold 18px monospace';brush3d.fillText('REC '+el('recTime').textContent,47,30)
    brush3d.fillStyle='#ff3b4e'
    if((now-startedAt)%1000<500){brush3d.beginPath();brush3d.arc(31,24,8,0,2*Math.PI);brush3d.fill()}
  }
  const flash=1-(now-shotAt)/500
  if(flash>0){brush3d.fillStyle='rgba(255,255,255,'+Math.min(flash,.95)+')';brush3d.fillRect(0,0,w,h)}
}
function update(s,model,frame,demo,turn=0){
  turning=Math.abs(turn)>.05
  simulated=demo
  filming()
  el('snap').disabled=el('record').disabled=demo?!s.joints:el('video').readyState<2
  canPush=demo&&!!s.joints
  if(!canPush)for(const m of markers)m.visible=false
  scene.fog.density=.095
  surroundings.visible=demo&&!!s.joints
  window.floorOverlay.show(el('floorView').checked,s.odom)
  base.visible=!!s.joints?.length
  if(!base.visible)return window.voxels.show(s.odom,false)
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
  buildMap(s,frame,directions,demo)
  sensor.visible=el('cloud').checked&&!!frame&&!!directions&&(demo||!!s.frames?.tof)
  rays.visible=el('rays').checked
  el('rays').disabled=!el('cloud').checked
  el('frustum').disabled=!el('camView').checked
  showCamera(demo,demo||!!s.frames?.camera)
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
// Follow keeps the angle you choose and turns with the duck. It never changes the zoom. Drag the view
// away and it glides back 1.5 s after you let go. Switching it on swings the view behind the duck.
function follow(on){
  following=on
  orbit.zoomToCursor=!on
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
  // With Follow off the view stays where you put it. With Follow on it waits for the rest time, then returns.
  if(following&&performance.now()>=restUntil){
    offset.copy(base.position).sub(orbit.target)
    offset.x*=.06;offset.y*=.06;offset.z*=.015
    orbit.target.add(offset)
    eye.position.add(offset)
  }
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
// Pan along the floor, so the slow height easing above never has a drag to undo.
orbit.screenSpacePanning=false
orbit.addEventListener('start',()=>{restUntil=Infinity})
orbit.addEventListener('end',()=>{restUntil=performance.now()+1500})
window.viewDrift=()=>Math.hypot(orbit.target.x-base.position.x,orbit.target.y-base.position.y)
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
  el('top').classList.toggle('top',topView)
  el('top').title=el('top').ariaLabel=topView?'3D view':'Top view'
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
