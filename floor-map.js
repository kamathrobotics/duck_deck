import * as T from 'three'

// Grid row zero is the lowest map Y. DataTexture starts at the lower left.
export function floorMap(scene){
  const material=new T.MeshBasicMaterial({transparent:true,depthWrite:false,fog:false})
  const plane=new T.Mesh(new T.PlaneGeometry(1,1),material)
  plane.visible=false
  plane.renderOrder=-4
  scene.add(plane)
  let center=null
  function clear(){
    center=null
    plane.visible=false
  }
  function position(odom){
    plane.visible=!!(center&&odom?.position)
    if(plane.visible)plane.position.set(center.x-odom.position[0],center.y-odom.position[1],.0005)
  }
  function set(grid,odom){
    const {width:w,height:h,cells,res_m,origin,pose}=grid
    clear()
    if(!w||!h||cells?.length!==w*h||!origin||!(res_m>0))return 'No map cells yet'
    if(!pose||!odom?.position||![pose.x,pose.y,pose.yaw,odom.yaw].every(Number.isFinite))return 'Waiting for map localization'
    // Anchor the map snapshot in odometry. Between snapshots only translate
    // by the duck's travel. Turning the duck must not rotate the floor.
    const angle=odom.yaw-pose.yaw
    const dx=origin[0]+w*res_m/2-pose.x,dy=origin[1]+h*res_m/2-pose.y
    const c=Math.cos(angle),s=Math.sin(angle)
    center={x:odom.position[0]+c*dx-s*dy,y:odom.position[1]+s*dx+c*dy}
    plane.rotation.z=angle
    plane.scale.set(w*res_m,h*res_m,1)
    if(material.map?.image.width!==w||material.map.image.height!==h){
      material.map?.dispose()
      material.map=new T.DataTexture(new Uint8Array(w*h*4),w,h)
      material.map.colorSpace=T.SRGBColorSpace
      material.needsUpdate=true
    }
    const pixels=material.map.image.data
    const free=[43,185,186,115],occupied=[255,132,52,245],unknown=[0,0,0,0]
    for(let i=0;i<cells.length;i++)pixels.set(cells[i]==='#'?occupied:cells[i]==='.'?free:unknown,i*4)
    material.map.needsUpdate=true
    position(odom)
    return 'Floor map · teal clear · orange occupied'
  }
  return {clear,position,set}
}
