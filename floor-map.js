import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {strToU8,zipSync} from 'three/addons/libs/fflate.module.js'

// Squares ("i,j" → '#' or '.') in `map.grid`'s form, in their own frame.
function gridOf(squares,res){
  if(!squares.size)return {width:0,height:0,cells:'',res_m:res,origin:[0,0],pose:null}
  const list=[...squares].map(([key,v])=>[...key.split(',').map(Number),v])
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity
  for(const [i,j] of list){x0=Math.min(x0,i);y0=Math.min(y0,j);x1=Math.max(x1,i);y1=Math.max(y1,j)}
  const width=x1-x0+1,height=y1-y0+1,out=Array(width*height).fill('?')
  for(const [i,j,v] of list)out[(j-y0)*width+i-x0]=v
  return {width,height,cells:out.join(''),res_m:res,origin:[x0*res,y0*res],
    pose:{x:0,y:0,yaw:0},at:{position:[0,0],yaw:0}}
}

// The browser's own copy of the robot's map, put in place by the tags. It stays when the robot starts
// a new map. A robot snapshot is right close to where the duck is now, so there it replaces what the
// copy has. Farther away it only fills what the copy does not have.
// ponytail: cells filled far away stay wrong until the duck comes near; no alignment of old to new.
const NEAR=1
function keptMap(){
  const cells=new Map() // "i,j" → '#' or '.'
  let res=0
  // `odom`: [x,y,yaw] that goes with `grid.pose`, in the frame that `fix` takes to the copy. The page
  // passes the pose itself, so `fix` takes the robot's map to the copy.
  function add(grid,odom,fix){
    const {width:w,height:h,cells:data,res_m,origin,pose}=grid
    if(!pose||!odom||!fix||!w||data?.length!==w*h||!(res_m>0))return
    if(res_m!==res)cells.clear(),res=res_m
    const a=odom[2]-pose.yaw,c=Math.cos(a),s=Math.sin(a),fc=Math.cos(fix[2]),fs=Math.sin(fix[2])
    const toCopy=(x,y)=>[fix[0]+fc*x-fs*y,fix[1]+fs*x+fc*y]
    const duck=toCopy(odom[0],odom[1])
    const corners=[[0,0],[w,0],[0,h],[w,h]].map(([i,j])=>{
      const x=origin[0]+i*res_m-pose.x,y=origin[1]+j*res_m-pose.y
      return toCopy(odom[0]+c*x-s*y,odom[1]+s*x+c*y)
    })
    const [i0,i1,j0,j1]=[0,0,1,1].map((axis,n)=>Math.floor((n%2?Math.max:Math.min)(...corners.map(p=>p[axis]))/res))
    // Each square of the copy asks the robot's map what is there, so a turned map leaves no holes.
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const at=[(i+.5)*res,(j+.5)*res],fx=at[0]-fix[0],fy=at[1]-fix[1]
      const ox=fc*fx+fs*fy-odom[0],oy=fc*fy-fs*fx-odom[1]
      const u=Math.floor((pose.x+c*ox+s*oy-origin[0])/res_m),v=Math.floor((pose.y+c*oy-s*ox-origin[1])/res_m)
      const value=u>=0&&u<w&&v>=0&&v<h?data[v*w+u]:'?',key=i+','+j
      if(value!=='?'&&(!cells.has(key)||Math.hypot(at[0]-duck[0],at[1]-duck[1])<NEAR))cells.set(key,value)
    }
  }
  // The copy, with what the depth blocks (`own`, a grid in the same frame, made from the robot's depth and odometry) know on top:
  // that is newer and finer, so it wins. The robot's map fills the rest.
  function grid(own){
    const fine=own?.width?own.res_m:res||.05,found=new Map()
    for(const [key,v] of cells){
      // Every square of the result whose middle is in this square of the copy.
      const [i,j]=key.split(',').map(Number),from=n=>Math.ceil(n*res/fine-.5)
      for(let y=from(j);y<from(j+1);y++)for(let x=from(i);x<from(i+1);x++)found.set(x+','+y,v)
    }
    if(own?.width){
      const x0=Math.round(own.origin[0]/fine),y0=Math.round(own.origin[1]/fine)
      for(let n=0;n<own.cells.length;n++)if(own.cells[n]!=='?')found.set((x0+n%own.width)+','+(y0+Math.floor(n/own.width)),own.cells[n])
    }
    return gridOf(found,fine)
  }
  return {add,grid,clear(){cells.clear()}}
}

// Grid row zero is the lowest map Y. DataTexture starts at the lower left.
export function floorMap(scene,{z=.006,order=-4,occupied=[255,132,52,245],free=[43,185,186,115]}={}){
  const material=new T.MeshBasicMaterial({transparent:true,depthWrite:false,fog:false})
  const plane=new T.Mesh(new T.PlaneGeometry(1,1),material)
  plane.visible=false
  plane.renderOrder=order
  scene.add(plane)
  let center=null,last=null,shown=false
  const copy=keptMap()
  // Takes in a robot snapshot and gives back the browser's map: the copy and the depth blocks' map `own`.
  function keep(grid,odom,fix,own){copy.add(grid,odom,fix);return copy.grid(own)}
  function clear(){
    center=null
    plane.visible=false
  }
  function position(odom){
    plane.visible=!!(shown&&center&&odom?.position)
    if(plane.visible)plane.position.set(center.x-odom.position[0],center.y-odom.position[1],z)
  }
  function set(grid,odom){
    const {width:w,height:h,cells,res_m,origin,pose}=grid
    if(!w||!h||cells?.length!==w*h||!origin||!(res_m>0)){clear();return 'No map data yet'}
    // `grid.at`: the odometry that goes with `pose`, when the caller kept it with the snapshot.
    const at=grid.at||odom
    if(!pose||!at?.position||![pose.x,pose.y,pose.yaw,at.yaw].every(Number.isFinite)){
      // The position is unknown (sat, fell, carried): the last map stays where it was, faded.
      material.opacity=.35
      position(odom)
      return center?'Last floor map · Robot position unknown':'Waiting for robot position'
    }
    material.opacity=1
    // Anchor the map snapshot in odometry. Between snapshots only translate
    // by the duck's travel. Turning the duck must not rotate the floor.
    const angle=at.yaw-pose.yaw
    const dx=origin[0]+w*res_m/2-pose.x,dy=origin[1]+h*res_m/2-pose.y
    const c=Math.cos(angle),s=Math.sin(angle)
    last=grid
    center={x:at.position[0]+c*dx-s*dy,y:at.position[1]+s*dx+c*dy}
    plane.rotation.z=angle
    plane.scale.set(w*res_m,h*res_m,1)
    if(material.map?.image.width!==w||material.map.image.height!==h){
      material.map?.dispose()
      material.map=new T.DataTexture(new Uint8Array(w*h*4),w,h)
      material.map.colorSpace=T.SRGBColorSpace
      material.needsUpdate=true
    }
    const pixels=material.map.image.data
    const unknown=[0,0,0,0]
    for(let i=0;i<cells.length;i++)pixels.set(cells[i]==='#'?occupied:cells[i]==='.'?free:unknown,i*4)
    material.map.needsUpdate=true
    position(odom)
    return 'Floor map · Teal clear · Orange occupied'
  }
  // The last floor map as a picture, one pixel per cell, +y up.
  function picture(){
    if(!last)return null
    const {width:w,height:h,cells}=last,canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    const pen=canvas.getContext('2d'),image=pen.createImageData(w,h)
    for(let i=0;i<cells.length;i++){
      const at=4*((h-1-Math.floor(i/w))*w+i%w)
      image.data.set(cells[i]==='#'?[255,132,52,255]:cells[i]==='.'?[43,185,186,255]:[11,14,19,255],at)
    }
    pen.putImageData(image,0,0)
    return canvas.toDataURL('image/png')
  }
  // The map as ROS 2 map_server files (PGM and YAML), with the picture, in one zip.
  // free_thresh is below the 0.196 darkness of the unknown gray, so unknown stays unknown.
  function zip(name){
    if(!last)return null
    const {width:w,height:h,cells,res_m,origin}=last
    const head=strToU8('P5\n'+w+' '+h+'\n255\n'),pgm=new Uint8Array(head.length+w*h)
    pgm.set(head)
    for(let i=0;i<cells.length;i++)pgm[head.length+(h-1-Math.floor(i/w))*w+i%w]=cells[i]==='#'?0:cells[i]==='.'?254:205
    const yaml=['image: '+name+'.pgm','mode: trinary','resolution: '+res_m,'origin: ['+origin[0]+', '+origin[1]+', 0]',
      'negate: 0','occupied_thresh: 0.65','free_thresh: 0.196',''].join('\n')
    const png=Uint8Array.from(atob(picture().split(',')[1]),c=>c.charCodeAt(0))
    return zipSync({[name+'.pgm']:pgm,[name+'.yaml']:strToU8(yaml),[name+'.png']:png})
  }
  return {clear,position,set,keep,zip,get has(){return !!last},forget(){copy.clear();last=null;clear()},
    show(on,odom){shown=on;position(odom)},
    plane,get center(){return center}}
}

// 3D map: 3 cm blocks from the depth sensor, coloured from the camera. Blocks are kept in the
// map's own frame, so they stay through falls, resets and the robot finding itself again.
// A block that the sensor sees through is removed, so a thing that moved away does not stay.
// ponytail: one ray per beam, and only beams that hit something clear space; 60000 blocks max.
// Heights are relative to the robot's own ground: a real robot does not measure how far it climbs.
export function voxelMap(scene){
  const size=.03,max=60000,cells=new Map(),gray=new T.Color(0x8a96a8),floor=new T.Color(0x2bb9ba),solid=new T.Color(0xff8434), // no picture: the 2D map's colours
    matrix=new T.Matrix4()
  const mesh=new T.InstancedMesh(new T.BoxGeometry(size*.85,size*.85,size*.85),new T.MeshBasicMaterial({fog:false}),max)
  mesh.count=0;mesh.frustumCulled=false;mesh.setColorAt(0,gray)
  const group=new T.Group();group.add(mesh);group.visible=false;scene.add(group)
  const keys=[],seen=[],color=new T.Color() // per block: its cell, and how sure we are of it
  const open=new Set() // floor squares that a beam has crossed close to the ground
  function remove(n){
    const last=--mesh.count
    cells.delete(keys[n])
    if(n!==last){
      mesh.getMatrixAt(last,matrix);mesh.setMatrixAt(n,matrix)
      mesh.getColorAt(last,color);mesh.setColorAt(n,color)
      keys[n]=keys[last];seen[n]=seen[last];cells.set(keys[n],n)
    }
    keys.length=seen.length=last
  }
  // fix: how odometry relates to the map. 'wait' until a robot says, 'odom' without a map service.
  let owner=null,fix='wait',angle=0,cx=0,cy=0,lost=false,down=false,service=true,stops=0
  // The layer at ground height is drawn as thin tiles, so the floor does not look like a slab.
  function place(n,[i,j,k]){
    matrix.makeScale(1,1,k?1:.2).setPosition((i+.5)*size,(j+.5)*size,k*size)
    mesh.setMatrixAt(n,matrix)
  }
  // Height layers are centred on 0, so noise does not split a flat floor into two.
  const cellAt=(x,y,z)=>[Math.floor(x/size),Math.floor(y/size),Math.round(z/size)]
  // Blocks made from odometry alone move into the map's frame when a mapper appears.
  function rebase(){
    const old=keys.map((key,n)=>{
      const at=new T.Vector3()
      mesh.getMatrixAt(n,matrix);at.setFromMatrixPosition(matrix)
      mesh.getColorAt(n,color)
      return {at,colour:color.clone(),sure:seen[n]}
    })
    cells.clear();keys.length=seen.length=mesh.count=0
    const c=Math.cos(angle),s=Math.sin(angle)
    for(const {at,colour,sure} of old){
      const dx=at.x-cx,dy=at.y-cy
      const cell=cellAt(c*dx+s*dy,c*dy-s*dx,at.z),key=cell.join()
      if(cells.has(key))continue
      const n=mesh.count++
      cells.set(key,n);keys[n]=key;seen[n]=sure;place(n,cell);mesh.setColorAt(n,colour)
    }
    mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true
  }
  function clear(){cells.clear();open.clear();mesh.count=0;keys.length=seen.length=0;angle=cx=cy=0;lost=down=false}
  let relocalized=0
  return {
    clear,
    get count(){return mesh.count},
    // 'sim' or a robot's address. Another source has another map.
    use(key){if(key===owner)return false;owner=key;fix=key==='sim'?'odom':'wait';service=true;stops=relocalized=0;clear();return true},
    // The robot's mapper says where it is: pose in the map, odom at the same moment.
    anchor(pose,odom){
      if(lost||!pose||!odom?.position)return
      angle=odom.yaw-pose.yaw
      const c=Math.cos(angle),s=Math.sin(angle)
      cx=odom.position[0]-(c*pose.x-s*pose.y);cy=odom.position[1]-(s*pose.x+c*pose.y)
      if(fix==='odom'&&mesh.count)rebase()
      fix='map'
    },
    // No mapper, or it is switched off: a mapper that stopped cannot say the robot is lost.
    noMapService(){service=false;lost=false;if(fix==='wait')fix='odom'},
    // `map.status`. The robot does not say that it dropped its map and began another, so read it
    // from the counts: fewer stops, or found again in a much larger map without a relocalization.
    // Old blocks have no place in a new map.
    status({state,relocalizations=0}){
      const isLost=!!state?.lost,now=state?.keyframes??stops
      // 12: the mapper's `island_takeover_keyframes`.
      if(now<stops||lost&&!isLost&&relocalizations===relocalized&&now>=Math.max(12,2*stops)){clear();fix='wait'}
      stops=now;relocalized=relocalizations
      service=true;lost=isLost;if(!isLost)down=false
    },
    // Whether new points can be placed. A fall or a lift pauses; a mapped robot must also
    // report that it knows its place again.
    ready(safety){
      if(safety?.fallen||safety?.picked_up){down=true;return false}
      if(fix==='odom'||!service)down=false
      return fix!=='wait'&&!lost&&!down
    },
    // One depth frame: where the sensor is and where each beam ended, in the view's frame,
    // which is centred on the duck's odometry position.
    add(origin,points,colors,odom){
      const [x,y]=odom.position,c=Math.cos(angle),s=Math.sin(angle)
      const cellOf=(px,py,pz)=>{
        const dx=px+x-cx,dy=py+y-cy
        return cellAt(c*dx+s*dy,c*dy-s*dx,pz)
      }
      const hit=new Map(),passed=new Set(),at=new T.Vector3()
      points.forEach((p,i)=>{
        const cell=cellOf(p.x,p.y,p.z)
        hit.set(cell.join(),{cell,colour:colors[i]})
      })
      // Stop short of the end, so a ray that grazes a surface does not eat it. A ray that comes
      // down at a shallow angle stays low for longer, so it stops further back.
      for(const p of points){
        const length=origin.distanceTo(p),drop=(origin.z-p.z)/length
        const short=drop>.02?Math.max(size*1.5,Math.min(size/drop,length/2)):size*1.5
        for(let d=0;d<length-short;d+=size/2){
          at.lerpVectors(origin,p,d/length)
          const cell=cellOf(at.x,at.y,at.z),key=cell.join()
          if(at.z<.15)open.add(cell[0]+','+cell[1])
          if(cells.has(key)&&!hit.has(key))passed.add(key)
        }
      }
      for(const key of passed){
        const n=cells.get(key)
        if(--seen[n]<=0)remove(n)
      }
      for(const [key,{cell,colour}] of hit){
        let n=cells.get(key)
        if(n===undefined){
          if(mesh.count>=max)continue
          n=mesh.count++;cells.set(key,n);keys[n]=key;seen[n]=2
          place(n,cell)
          mesh.setColorAt(n,colour||(cell[2]>0?solid:floor))
        }else{
          seen[n]=Math.min(4,seen[n]+1)
          if(colour)mesh.setColorAt(n,colour)
        }
      }
      mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true
    },
    mesh,
    // A 2D map from the same blocks, in `map.grid`'s form: occupied where something stands in the
    // duck's way (3 to 40 cm up), clear where there is floor or a beam crossed low.
    grid(){
      const found=new Map()
      for(const key of open)found.set(key,'.')
      for(const key of keys){
        const [i,j,k]=key.split(',').map(Number),at=i+','+j
        if(k>0&&k*size<=.4)found.set(at,'#')
        else if(!found.has(at))found.set(at,'.')
      }
      return gridOf(found,size)
    },
    // The duck in the map's own frame.
    where(odom){
      const dx=odom.position[0]-cx,dy=odom.position[1]-cy,c=Math.cos(angle),s=Math.sin(angle)
      return {x:c*dx+s*dy,y:c*dy-s*dx,yaw:odom.yaw-angle}
    },
    // A point cloud of the block centres, which MeshLab, CloudCompare and Blender open.
    ply(){
      const at=new T.Vector3(),rows=[]
      for(let n=0;n<mesh.count;n++){
        mesh.getMatrixAt(n,matrix);at.setFromMatrixPosition(matrix)
        mesh.getColorAt(n,color);color.convertLinearToSRGB()
        rows.push([...at.toArray().map(v=>v.toFixed(3)),...color.toArray().map(v=>Math.round(v*255))].join(' '))
      }
      return 'ply\nformat ascii 1.0\ncomment Duck Deck 3D map, metres, z up, 3 cm blocks\nelement vertex '+rows.length+
        '\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n'+
        rows.join('\n')+'\n'
    },
    show(odom,on){
      group.visible=!!(on&&odom?.position)
      if(!group.visible)return
      group.rotation.z=angle
      group.position.set(cx-odom.position[0],cy-odom.position[1],0)
    }
  }
}

// The 3D map card: the same blocks in a small view of their own, with the 3D view's controls: drag to
// turn, scroll or pinch to zoom, right-drag or two fingers to move. With Follow on it glides back.
export function mapView(canvas,voxels,floorMap){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true})
  const scene=new T.Scene(),eye=new T.PerspectiveCamera(45,640/420,.05,60)
  eye.up.set(0,0,1);eye.position.set(-2.2,0,2.4)
  const orbit=new OrbitControls(eye,canvas)
  orbit.minDistance=.5;orbit.maxDistance=20;orbit.maxPolarAngle=Math.PI/2-.03
  orbit.touches.ONE=T.TOUCH.ROTATE;orbit.touches.TWO=T.TOUCH.DOLLY_PAN
  let held=false,restUntil=0,duckAt=null
  orbit.addEventListener('start',()=>{held=true})
  orbit.addEventListener('end',()=>{held=false;restUntil=performance.now()+1500})
  const source=voxels.mesh
  const blocks=new T.InstancedMesh(source.geometry,source.material,source.instanceMatrix.count)
  blocks.instanceMatrix=source.instanceMatrix;blocks.instanceColor=source.instanceColor
  blocks.frustumCulled=false
  const duck=new T.Mesh(new T.ConeGeometry(.07,.2,12),new T.MeshBasicMaterial({color:0xff7a30}))
  const floor=new T.GridHelper(16,32,0x345268,0x192f3e)
  floor.rotation.x=Math.PI/2
  const sheet=new T.Mesh(floorMap.plane.geometry,floorMap.plane.material)
  sheet.renderOrder=1
  scene.add(floor,blocks,sheet,duck)
  let drawn=0
  const draw=(odom,following)=>{
    const w=canvas.clientWidth,h=canvas.clientHeight
    const now=performance.now(),busy=held||now<restUntil+1500
    if(!w||!odom?.position||!busy&&now-drawn<100)return // closed, or drawn just now
    drawn=now
    orbit.zoomToCursor=!following
    const at=voxels.where(odom),here=new T.Vector3(at.x,at.y,0)
    const move=duckAt?new T.Vector3():here.clone().sub(orbit.target)
    if(duckAt&&following){
      move.copy(here).sub(duckAt) // travel with the duck, then glide back over any pan
      if(!held&&now>=restUntil)move.add(here.clone().sub(orbit.target).sub(move).multiplyScalar(.2))
    }
    duckAt=here
    orbit.target.add(move);eye.position.add(move)
    orbit.update()
    duck.position.set(at.x,at.y,.1);duck.rotation.z=at.yaw-Math.PI/2 // a cone points along +y
    blocks.count=source.count
    const center=floorMap.center
    sheet.visible=!!center
    if(center){
      const on=voxels.where({position:[center.x,center.y],yaw:floorMap.plane.rotation.z})
      sheet.position.set(on.x,on.y,.006);sheet.rotation.z=on.yaw;sheet.scale.copy(floorMap.plane.scale)
    }
    eye.aspect=w/h;eye.updateProjectionMatrix() // the card can fill the screen
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(w,h,false)
    renderer.render(scene,eye)
  }
  // How far the view is moved away from the duck.
  draw.drift=()=>duckAt?Math.hypot(orbit.target.x-duckAt.x,orbit.target.y-duckAt.y):0
  return draw
}
