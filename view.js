import * as tags from './tags.js'
import {floorMap,voxelMap,mapView} from './floor-map.js'
import {action,dragBall,dragDuck,dropDuck,mark,markers,target,surroundings,step,restart,bumped,sense} from './simulation.js'
window.practice={step,restart,action,bumped,mark,get target(){return target}}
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
// Zoom out as far as the 2D view does (`topOrbit.minZoom`): 6 m from the bottom of the screen to the top.
orbit.maxDistance=3/Math.tan(20*Math.PI/180)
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
// The robot firmware's own map, as it is: its walls only, in yellow over the browser's map.
window.robotOverlay=floorMap(scene,{z:.008,order:-3,occupied:[255,222,70,235],free:[0,0,0,0]})
// Where each map believes the duck has been, shown with that map: orange for the 2D map (the
// browser's, with the tags' correction), yellow for the duck map (the robot firmware's, without it).
// The two lie on top of each other until the tags correct: `order` says which is drawn over, so they
// do not flicker.
function path(color,order,name,side){
  const max=4000,at=new Float32Array(max*6),geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(at,3));geometry.setDrawRange(0,0)
  const line=new T.LineSegments(geometry,new T.LineBasicMaterial({color,fog:false,transparent:true,depthWrite:false}))
  line.renderOrder=order
  line.frustumCulled=false;line.visible=false;scene.add(line)
  // The robot's pose at the trail's end: an arrow head that points the way it faces.
  const head=new T.Shape([[.04,0],[-.015,.018],[-.005,0],[-.015,-.018]].map(([x,y])=>new T.Vector2(x,y)))
  const arrow=new T.Mesh(new T.ShapeGeometry(head),new T.MeshBasicMaterial({color,fog:false,side:T.DoubleSide,transparent:true,depthWrite:false}))
  arrow.renderOrder=order+1
  arrow.visible=false;line.add(arrow)
  // The name of its map, the size of a tag's label. `side` 1 puts it left of the arrow and 0 right,
  // so the two stay readable when the arrows are on top of each other.
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=64
  const pen=canvas.getContext('2d')
  pen.fillStyle='#000c';pen.fillRect(0,0,128,64)
  pen.fillStyle='#'+new T.Color(color).getHexString();pen.font='600 40px ui-monospace,monospace';pen.textAlign='center';pen.textBaseline='middle';pen.fillText(name,64,34)
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace
  const label=new T.Sprite(new T.SpriteMaterial({map,fog:false,transparent:true}))
  label.scale.set(.07,.035,1);label.center.set(side?2.2:-1.2,.5);label.position.z=.03;arrow.add(label)
  // The walk sways the duck from side to side, so the line follows a smoothed point, and one last
  // segment joins it to the arrow.
  let last=null,raw=null,smooth=null
  // Only the last 30 seconds show: `times` has one entry for each line in the buffer, oldest first.
  const times=[]
  const erase=now=>{
    let old=0
    while(old<times.length&&(now-times[old]>30000||times.length-old>=max-1))old++
    if(old)times.splice(0,old),at.copyWithin(0,old*6),geometry.attributes.position.needsUpdate=true
  }
  const segment=(a,b)=>{
    at.set([a[0],a[1],.012,b[0],b[1],.012],times.length*6)
    geometry.attributes.position.needsUpdate=true
  }
  return {line,arrow,get length(){return times.length},
    add(p,yaw,now=performance.now()){
      erase(now)
      arrow.visible=!!p
      if(!p){raw=null;geometry.setDrawRange(0,times.length*2);return}
      arrow.position.set(p[0],p[1],.014);arrow.rotation.z=yaw||0
      const step=raw?Math.hypot(p[0]-raw[0],p[1]-raw[1]):Infinity
      raw=[p[0],p[1]]
      // A longer step is a reset or a correction, not a walk.
      if(step>=.2)last=smooth=raw
      else{
        const k=Math.min(1,step/.08)
        smooth=[smooth[0]+(p[0]-smooth[0])*k,smooth[1]+(p[1]-smooth[1])*k]
        if(Math.hypot(smooth[0]-last[0],smooth[1]-last[1])>=.02)segment(last,smooth),times.push(now),last=smooth
      }
      segment(last,raw)
      geometry.setDrawRange(0,(times.length+1)*2)
    },
    clear(){times.length=0;raw=null;geometry.setDrawRange(0,0)}}
}
window.trail={browser:path(0xff8434,1,'2D',1),duck:path(0xffde46,3,'DUCK',0),clear(){this.browser.clear();this.duck.clear()}}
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
const base=group(scene), joints={},sites={},geos={}
const [tree,data]=duckModel
function bytes(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer}
const robotMeshes=[]
let flashLens=null
// The colours of Pollen's Cream duck, from the part table of their simulator (Hugging Face Space
// pollen-robotics/microduck-simulator). The CAD export's own colours differ.
const cream=[.949,.937,.910],face=[.608,.596,.573],orange=[1,.478,.184],amber=[1,.710,.180],yellow=[1,.824,.247],black=[.114,.114,.122],grey=[.545,.545,.565],button=[1,.757,.055]
const paint={top_head_shell:cream,trunk_base:cream,left_shell:cream,right_shell:cream,upper_leg_left:cream,upper_leg_right:cream,face_part:face,bottom_head_shell:orange,jaw:orange,foot_left:orange,foot_right:orange,ankle_left:orange,ankle_right:orange,eye:amber,jaw_soft:amber,soft_mouth_top:amber,sole_left__insert_molding:yellow,sole_right__insert_molding:yellow,prt0001:[.03,.03,.035],cable_guide:black,knee_link_pcb_left:black,knee_link_pcb_right:black,neck_link_pcb:black,xl330_pg:black,xl330_mg:black,yaw2roll:black,np_f550_f570_3200mah:black,th_6p_l5_8_w5_8_p2_00_ls4_5_tl:button,flash_lens:[.91,.933,.949]}
function build(n,parent){
  const body=group(parent)
  if(parent!==base)place(body,n.pose)
  const pivot=group(body)
  if(n.joint)joints[n.joint]=pivot
  for(const [key,p] of Object.entries(n.sites))place(sites[key]=group(pivot),p)
  for(const [name,p] of n.parts){
    if(!geos[name]){
      const [v,f]=data[name],g=geos[name]=new T.BufferGeometry()
      g.setAttribute('position',new T.Float32BufferAttribute(Float32Array.from(new Int16Array(bytes(v)),x=>x/200000),3))
      g.setIndex(new T.Uint32BufferAttribute(new Uint32Array(bytes(f)),1))
      // Keep CAD edges sharp: smooth only across faces less than 35° apart.
      // The helper merges points on a 0.01 grid, so work in millimetres.
      geos[name]=toCreasedNormals(g.scale(1000,1000,1000),35*Math.PI/180).scale(.001,.001,.001)
    }
    // Dimmed: the scene's lights would wash the pale parts out to white.
    const color=new T.Color(...(paint[name]||grey) /* every other part is bare mechanics */).convertSRGBToLinear().multiplyScalar(.72)
    const mesh=new T.Mesh(geos[name],new T.MeshStandardMaterial({color,roughness:.58,metalness:.09}))
    // Circuit boards have a glossy solder mask. There is nothing in the scene for it to reflect, so the
    // sheen is added by hand, from a light fixed above the camera.
    if(name.includes('link_pcb')){
      mesh.material.roughness=.2;mesh.material.metalness=.3
      mesh.material.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <dithering_fragment>','#include <dithering_fragment>\n{vec3 v=normalize(vViewPosition);float h=max(dot(normal,normalize(v+vec3(.2,.55,.8))),0.);gl_FragColor.rgb+=.16*pow(h,6.)+.12*pow(1.-abs(dot(normal,v)),3.);}')}
    }
    robotMeshes.push(mesh)
    if(name==='flash_lens')flashLens=mesh.material
    place(mesh,p);pivot.add(mesh)
  }
  n.children.forEach(child=>build(child,pivot))
}
build(tree,base)
// The LEDs, in the head's frame. The five side ones are the shell's own holes: the battery gauge is
// the column of three on the duck's left, status and network the two on its right. Which of those two
// is on top, and the camera LED's place beside the flash lens, are estimates.
const glow=document.createElement('canvas');glow.width=glow.height=64
{const pen=glow.getContext('2d'),fade=pen.createRadialGradient(32,32,0,32,32,32)
fade.addColorStop(0,'#fff');fade.addColorStop(.3,'#fff6');fade.addColorStop(1,'#fff0')
pen.fillStyle=fade;pen.fillRect(0,0,64,64)}
const halo=new T.CanvasTexture(glow),ledColors={green:0x35e07c,red:0xff3b4e,white:0xdcf0ff},ledOff=0x2a2d32
const leds=[[-.043,-.0057,-.0661],[-.0437,-.0007,-.0661],
  [.0437,-.0007,-.0659],[.0432,-.0048,-.0659],[.0425,-.0088,-.0659],
  [-.018,-.0286,-.0714],[-.0319,-.0205,.0392]].map(at=>{
  const dot=new T.Mesh(new T.SphereGeometry(.0013,12,8),new T.MeshBasicMaterial({color:ledOff,toneMapped:false}))
  const shine=new T.Sprite(new T.SpriteMaterial({map:halo,transparent:true,depthWrite:false,blending:T.AdditiveBlending}))
  dot.position.fromArray(at);shine.scale.setScalar(.011);shine.visible=false
  dot.add(shine);sites.head_camera.parent.add(dot)
  return {dot,shine,look:''}
})
// The last is on the body, not the head: PWR, in the outer of the two holes on the right shell (CHG,
// in the inner one, only lights on a charger).
sites.imu.parent.add(leds[6].dot)
// The dots sit almost flush in their holes. Each glow stands clear, or the shell would cut it in half.
leds.forEach(({dot,shine},i)=>i<5?shine.position.x=Math.sign(dot.position.x)*.0012:shine.position.z=i<6?-.0012:.0012)
window.setLeds=looks=>looks.forEach((look,i)=>leds[i].look=look)
// The kernel's blink: half a second on, half a second off.
function lightLeds(){
  const phase=performance.now()%1000<500
  for(const {dot,shine,look} of leds){
    const [color,blink]=look.split(' '),on=!!color&&(!blink||phase)
    dot.material.color.setHex(on?ledColors[color]:ledOff)
    shine.material.color.setHex(on?ledColors[color]:ledOff);shine.visible=on
  }
}
// Dark covers over the two windows of the face: the ToF sensor's slot and the camera's glass.
const cover=new T.MeshStandardMaterial({color:0x07080a,roughness:.12,metalness:.35,side:T.DoubleSide})
for(const [site,width,height] of [['tof',.015,.0078],['head_camera',.013,.013]]){
  const half=height/2,end=width/2-half,shape=new T.Shape()
  shape.absarc(end,0,half,-Math.PI/2,Math.PI/2);shape.absarc(-end,0,half,Math.PI/2,Math.PI*1.5)
  const glass=new T.Mesh(new T.ShapeGeometry(shape,24),cover),at=sites[site]
  // Just in front of the sensor, which looks along the head's -Z.
  glass.position.copy(at.position).add(new T.Vector3(0,0,site==='tof'?-.0001:-.0088))
  at.parent.add(glass)
}
// Turbo from 0.1 to 4 m, styled as in kiwi_web.
const turbo=[0x30123b,0x4686fa,0x1ae4b6,0xa2fc3c,0xfaba39,0xe4460a,0x7a0403].map(c=>new T.Color(c))
function byDistance(m){
  const x=Math.max(0,Math.min(1,(m-.1)/3.9))*(turbo.length-1),i=Math.min(turbo.length-2,Math.floor(x))
  // The hue of the turbo scale at full strength: its own dark ends do not show on the dark room.
  const hue=turbo[i].clone().lerp(turbo[i+1],x-i).getHSL({},T.SRGBColorSpace).h
  return new T.Color().setHSL(hue,1,.6,T.SRGBColorSpace)
}
const tof=group(base),cam=group(base)
const sensor=group(tof)
// The real sensor sits about 3° below where the head's kinematics say, and `maploc` allows for it.
const mount=3*Math.PI/180
const dots=new T.InstancedMesh(new T.SphereGeometry(.008,12,8),new T.MeshBasicMaterial({fog:false,toneMapped:false,transparent:true}),64)
dots.frustumCulled=false;dots.renderOrder=1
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
  if(Math.max(d[i],d[i+1],d[i+2])<12)return null // a blank picture, not a colour
  return new T.Color().setRGB(d[i]/255,d[i+1]/255,d[i+2]/255,T.SRGBColorSpace)
}
let mapped=null,mappedAt=0,life=0
function buildMap(s,frame,directions,demo){
  const on=el('mapToggle').getAttribute('aria-pressed')==='true'
  // Another source has other maps. A simulator reset puts the duck back at the middle and starts its
  // odometry again: what is mapped stays.
  if(window.voxels.use(demo?'sim':el('host').value))window.floorOverlay.forget(),window.robotOverlay.forget(),window.trail.clear(),tags.forget()
  if(demo&&s.resets!==life)life=s.resets,tags.atStart()
  const place=demo?tags.placer(heading):null
  window.voxels.show(s.odom,el('solidView').checked)
  drawMapCard(s.odom,following)
  const taking=on&&window.voxels.ready(s.safety)&&(!demo||!!place)
  el('mapCard').classList.toggle('mapping',on)
  el('mapCard').classList.toggle('paused',on&&!taking)
  el('mapBadge').textContent=taking?'Mapping':'Paused'
  el('savePly').disabled=!window.voxels.count
  el('savePng').disabled=!window.floorOverlay.has
  const max=el('mapCard').querySelector('.max')
  max.disabled=!window.voxels.count&&!window.floorOverlay.has
  if(max.disabled&&el('mapCard').classList.contains('big'))enlarge(null) // nothing left to show
  if(!taking||!frame||frame===mapped||!directions||!s.odom?.position)return
  if(!(demo||s.frames?.tof)||performance.now()-mappedAt<150)return
  mapped=frame;mappedAt=performance.now()
  base.updateMatrixWorld(true)
  const points=[]
  frame.distance_mm.forEach((mm,i)=>{
    if([5,9].includes(frame.status[i])&&mm>0&&directions[i])
      points.push(sensor.localToWorld(new V(...directions[i]).multiplyScalar(mm/1000/directions[i][0])))
  })
  const image=demo||s.frames?.camera?photo(demo):null
  const origin=sensor.localToWorld(new V()),colours=points.map(p=>colourAt(image,p))
  // The simulator builds the maps as a robot would have to: from its own odometry and the tags, not
  // from where the duck really is.
  if(demo)window.voxels.add(place(origin),points.map(place),colours,{position:[0,0]})
  else window.voxels.add(origin,points,colours,s.odom)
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
// Look at: the tapped point, held in the world, so the marker stays on what you tapped.
const aim=new V(),tall=Math.tan(31*Math.PI/180)
// ponytail: a real robot has no geometry here, so its point is 5 m out. Use ToF if near things drift.
window.aimAt=(x,y)=>{
  const ray=new T.Raycaster()
  cam.getWorldPosition(ray.ray.origin)
  ray.ray.direction.set(x,y,1).normalize().applyQuaternion(cam.getWorldQuaternion(new T.Quaternion()))
  const hit=simulated&&ray.intersectObject(surroundings,true).find(h=>h.object.isMesh)
  aim.copy(surroundings.worldToLocal(hit?hit.point:ray.ray.at(5,new V())))
}
// Where it is in the picture now, 0 to 1 from the top left.
function aimed(width,height){
  if(!lookHead)return null
  const v=cam.worldToLocal(surroundings.localToWorld(aim.clone()))
  const x=.5+v.x/v.z/(2*tall*width/height),y=.5+v.y/v.z/(2*tall)
  return v.z>0&&x>=0&&x<=1&&y>=0&&y<=1?[x,y]:null
}
function markCard(demo){
  const source=el(demo?'arena':'video'),turned=!demo&&Number(source.dataset.rotation||0)%180
  let [w,h]=demo?[source.width,source.height]:[source.videoWidth,source.videoHeight]
  if(turned)[w,h]=[h,w]
  const at=el('pip').open&&!source.hidden&&w&&h&&aimed(w,h)
  el('aim').hidden=!at
  if(!at)return
  const box=source.getBoundingClientRect(),frame=el('aim').parentElement.getBoundingClientRect(),scale=Math.min(box.width/w,box.height/h)
  el('aim').style.left=box.x-frame.x+box.width/2+(at[0]-.5)*w*scale+'px'
  el('aim').style.top=box.y-frame.y+box.height/2+(at[1]-.5)*h*scale+'px'
}
// The same flash and recording badge as on the camera card. They are not part of the photo or video.
function captureMarks(){
  const {width:w,height:h}=film3d,now=performance.now(),at=aimed(w,h)
  if(at){
    const x=at[0]*w,y=at[1]*h
    for(const [color,line] of [['#000',6],['#ffcd86',3]]){
      brush3d.strokeStyle=color;brush3d.lineWidth=line
      brush3d.beginPath();brush3d.arc(x,y,11,0,2*Math.PI);brush3d.stroke()
      brush3d.beginPath();brush3d.arc(x,y,2,0,2*Math.PI);brush3d.stroke()
    }
  }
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
function update(s,model,frame,demo){
  simulated=demo
  filming()
  el('snap').disabled=el('record').disabled=demo?!s.joints:el('video').readyState<2
  canPush=demo&&!!s.joints
  if(!canPush)for(const m of markers)m.visible=false
  // Thinner fog from far away, so zooming out does not black the arena out.
  scene.fog.density=.095*Math.min(1,3/eye.position.distanceTo(orbit.target))
  surroundings.visible=demo&&!!s.joints
  window.floorOverlay.show(el('floorView').checked,s.odom)
  window.robotOverlay.show(el('robotView').checked,s.odom)
  // A real robot has one belief: its own odometry, which the browser's map uses too.
  const at=s.odom?.position,pose=at&&(demo?window.autod.pose:[...at,s.odom.yaw]),fix=demo?window.tagMap.fix:[0,0,0]
  const seen=pose&&fix&&[fix[0]+Math.cos(fix[2])*pose[0]-Math.sin(fix[2])*pose[1],fix[1]+Math.sin(fix[2])*pose[0]+Math.cos(fix[2])*pose[1]]
  window.trail.browser.add(seen,seen&&fix[2]+pose[2])
  window.trail.duck.add(pose,pose?.[2])
  for(const [{line},map] of [[window.trail.browser,'floorView'],[window.trail.duck,'robotView']]){
    line.visible=!!(el('trailView').checked&&el(map).checked&&at)
    if(at)line.position.set(-at[0],-at[1],0)
  }
  flashLens?.emissive.set((demo?s.lamp:s.flashlight)?0xfff6dd:0)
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
  for(const [name,pivot] of Object.entries(joints))pivot.rotation.z=s.joints[names.indexOf(name)]||0
  sensor.rotation.y=demo?mount:0
  if(demo){
    fromSite(tof,sites.tof)
    fromSite(cam,sites.head_camera)
    cam.quaternion.multiply(new T.Quaternion(-.5,.5,-.5,.5))
    frame=sense(cam,sensor,beams,el('arena'),s.lamp)
    // Stamped as the robot's is, 60 ms after the light was collected (`maploc` allows for it).
    frame.t=s.t+.06
    tags.look(s,cam,heading)
  }else{
    for(const [key,o] of [['tof',tof],['camera',cam]]){
      const p=s.frames?.[key]
      if(p)place(o,[p.pos,p.quat])
    }
  }
  const directions=demo?beams:model?.tof_beams
  buildMap(s,frame,directions,demo)
  markCard(demo)
  sensor.visible=el('cloud').checked&&!!frame&&!!directions&&(demo||!!s.frames?.tof)
  rays.visible=el('rays').checked
  el('rays').disabled=!el('cloud').checked
  el('frustum').disabled=!el('camView').checked
  showCamera(demo,demo||!!s.frames?.camera)
  if(sensor.visible){
    let n=0
    frame.distance_mm.forEach((mm,i)=>{
      if(![5,9].includes(frame.status[i])||mm<=0||!directions[i]||n>=64)return
      const end=new V(...directions[i]).multiplyScalar(mm/1000/directions[i][0])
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
const homeRadius=1.5,pitch=.42
let following=true,heading=0,filtered=0,bearing=0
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
  if(on){filtered=bearing=heading;homing=true}
}
function syncPosition(x,y){
  if(homePending){
    filtered=bearing=heading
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
  if(!base.visible||homePending||grab?.moved&&grab.what==='duck')return
  // With Follow off the view stays where you put it. With Follow on it waits for the rest time, then returns.
  if(following&&performance.now()>=restUntil){
    offset.copy(base.position).sub(orbit.target)
    offset.x*=.06;offset.y*=.06;offset.z*=.015
    orbit.target.add(offset)
    eye.position.add(offset)
  }
  if(!following)return
  // Two gentle filters and no start or stop threshold: the sway of each step does not reach the view.
  filtered=wrap(filtered+wrap(heading-filtered)*.05)
  const before=bearing
  bearing=wrap(bearing+wrap(filtered-bearing)*.06)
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
window.mapDrift=()=>drawMapCard.drift()
window.viewDrift=()=>Math.hypot(orbit.target.x-base.position.x,orbit.target.y-base.position.y)
window.viewBearing=()=>bearing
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
  topEye.zoom=.65;topEye.updateProjectionMatrix()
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
function rayAt(e){
  const cast=new T.Raycaster()
  cast.setFromCamera({x:2*e.clientX/innerWidth-1,y:1-2*e.clientY/innerHeight},topView?topEye:eye)
  return cast
}
// Drag the ball or the duck. These run first (capture) and stop the camera controls and the tap
// from seeing it. A press on the duck that does not move is the push, as before.
let grab=null
// Where the ball is on screen, in CSS pixels.
window.ballOnScreen=()=>{
  if(!markers[0].visible)return null
  const at=markers[0].position.clone().project(topView?topEye:eye)
  return [(at.x+1)/2*innerWidth,(1-at.y)/2*innerHeight]
}
surface.addEventListener('pointerdown',e=>{
  if(grab)return e.stopImmediatePropagation() // a second finger does not move the view
  if(!canPush||!e.isPrimary||e.button!==0)return
  const at=window.ballOnScreen()
  // The ball is small on screen, so a finger gets 30 px around it.
  const what=at&&Math.hypot(at[0]-e.clientX,at[1]-e.clientY)<=30?'ball':rayAt(e).intersectObjects(robotMeshes,false).length?'duck':''
  if(!what)return
  grab={what,id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};tap=null
  surface.setPointerCapture(e.pointerId);e.stopImmediatePropagation()
},true)
surface.addEventListener('pointermove',e=>{
  if(e.pointerId!==grab?.id)return
  const height=grab.what==='ball'?.035:.2
  const under=at=>rayAt(at).ray.intersectPlane(new T.Plane(new V(0,0,1),-height),new V())
  const hit=under(e)
  if(!hit)return
  if(grab.what==='ball')return dragBall(hit)
  if(!grab.moved){
    if(Math.hypot(e.clientX-grab.x,e.clientY-grab.y)<=8)return
    grab.moved=true
    // Take hold where the press was, not where the pointer is by now.
    const start=under({clientX:grab.x,clientY:grab.y})
    if(start)dragDuck(start)
  }
  dragDuck(hit)
},true)
for(const end of ['pointerup','pointercancel','lostpointercapture'])surface.addEventListener(end,e=>{
  if(e.pointerId!==grab?.id)return
  if(grab.what==='duck'){
    if(grab.moved)dropDuck()
    else if(end==='pointerup')window.simTap?.(null)
  }
  grab=null
})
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
  const cast=rayAt(e)
  const hit=cast.ray.intersectPlane(new T.Plane(new V(0,0,1),0),new V())
  if(hit)window.simTap?.(hit)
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
  // Until the first state places the camera, it sits inside the duck's head.
  if(!homed)return
  if(topView)topOrbit.update();else orbit.update()
  chase()
  if(topView)lookDown()
  lightLeds()
  renderer.render(scene,topView?topEye:eye)
})
window.updateScene=update
