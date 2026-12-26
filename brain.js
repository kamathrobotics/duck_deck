// Explore in the simulator is the robot's own brain (brain-wasm.js, built by brain/build.sh).
// This file does what autod's main.rs does around it: feed it, and pass on what it says.
window.autod=(()=>{
  let wasm=null,running=false,last=0,seen=null,seenByBrain=null,seq=0,label='',playing=false,kicks=0,wheee=null,context
  WebAssembly.instantiate(Uint8Array.from(atob(brainWasm),c=>c.charCodeAt(0)))
    .then(m=>wasm=m.instance.exports).catch(e=>console.error(e))
  const buffer=()=>wasm.memory.buffer
  function write(text){
    const bytes=new TextEncoder().encode(text),at=wasm.input(bytes.length)
    new Uint8Array(buffer(),at,bytes.length).set(bytes)
  }
  const read=length=>new Uint8Array(buffer(),wasm.output(),length).slice()
  function say(tag){
    if(!window.AudioContext||!navigator.userActivation?.hasBeenActive)return null
    write(tag)
    const length=wasm.voice(Math.floor(Math.random()*6))
    if(!length)return null
    const samples=new Float32Array(read(length).buffer)
    context??=new AudioContext();context.resume()
    const clip=context.createBuffer(1,samples.length,wasm.sample_rate()),volume=context.createGain()
    clip.copyToChannel(samples,0);volume.gain.value=$('volume').value/100
    const source=context.createBufferSource()
    source.buffer=clip;source.connect(volume).connect(context.destination);source.start()
    return source
  }
  const json=length=>length?JSON.parse(new TextDecoder().decode(read(length))):null
  // The robot's odometry and mapper follow the simulated duck all the time, Explore or not.
  let recording=false,at=null,resets=0,tofAt=0,stops=0,map=null,mapAge=0,odom=null,lost=null
  const noMap={width:0,height:0,cells:'',res_m:.05,origin:[0,0],pose:null}
  // The browser's maps sit on the robot mapper's position, not on its odometry: the mapper finds itself
  // again after a carry. `frame` takes the robot's map to the browser's, and changes only when the robot
  // starts a new map, which is put where odometry has the duck. `drift` takes odometry to the browser's.
  // [x,y,yaw] each.
  const join=(a,b)=>{const c=Math.cos(a[2]),s=Math.sin(a[2]);return [a[0]+c*b[0]-s*b[1],a[1]+s*b[0]+c*b[1],a[2]+b[2]]}
  const inverse=([x,y,a])=>{const c=Math.cos(a),s=Math.sin(a);return [-c*x-s*y,s*x-c*y,-a]}
  let frame=[0,0,0],drift=[0,0,0],carried=false,renewed=true
  function wipe(){wasm?.wipe();map=null;stops=0;seen=null;at=null;renewed=true}
  // Kept while the page lives, so a connect and disconnect loses nothing. A reload maps afresh.
  let pose=null,kept=null
  function save(){
    const length=wasm&&pose?wasm.save():0
    if(length)kept={pose,map:new TextDecoder().decode(read(length))}
  }
  function forget(){pose=kept=null;wipe()}
  function sense(state,tof,command){
    if(!wasm||!state.joints||state.t===at)return
    // A reset moves the duck without walking: a new map, as after a wipe.
    if(at===null||state.t<at||state.resets!==resets){
      const first=state.resets===1 // a new body: the page loaded, or the app came back to it
      if(state.resets!==resets)drift=[0,0,0],carried=false // a new body: odometry starts again
      wipe();resets=state.resets;tofAt=0
      if(first&&kept){write(kept.map);stops=wasm.resume()}
    }
    pose=[state.odom.position[0],state.odom.position[1],state.odom.yaw]
    at=state.t
    const fresh=recording&&tof&&tof!==seen&&state.t-tofAt>=.066
    if(fresh){seen=tof;tofAt=state.t}
    write(JSON.stringify({
      t:state.t,joints:state.joints,quat:state.imu.quat,
      commanded:command.some(Boolean),sitting:state.policy==='sit',fallen:!!state.safety.fallen,
      unpowered:['held','limp'].includes(state.policy),picked_up:!!state.safety.picked_up,legs:state.legs,
      tof:fresh?{seq:++seq,at_us:0,t_ns:Math.round((tof.t??state.t)*1e9),rows:tof.rows,cols:tof.cols,distance_mm:tof.distance_mm,status:tof.status}:null
    }))
    const reply=json(wasm.sense())
    if(!reply)return
    odom=reply.odom;lost=reply.lost
    if(lost==='carried')carried=true // until the mapper gives a position again
    if(reply.stops!==stops||state.t-mapAge>1||state.t<mapAge){
      stops=reply.stops;mapAge=state.t
      map=json(wasm.grid(.05))
      // The map's pose is from this instant, so keep where the simulator had the duck at it.
      if(map)map.at={position:[...state.odom.position],yaw:state.odom.yaw}
      const p=map?.pose
      if(p&&odom&&!lost){
        carried=false
        const m=[p.x,p.y,p.yaw]
        if(renewed)frame=join(join(drift,odom),inverse(m)),renewed=false
        drift=join(join(frame,m),inverse(odom))
      }
      if(map)map.frame=frame
    }
  }
  return {
    say,sense,wipe,forget,save,
    get start(){return kept?.pose},
    record(on){recording=on},
    mapGrid:()=>map||noMap,
    get odom(){return odom},get lost(){return lost},
    // The duck in the browser's map. Null after a carry, until the robot's mapper has found it: odometry
    // missed that move. A sit or a fall moves it little, so the last correction stands through those.
    get pose(){return odom&&!carried?join(drift,odom):null},get stops(){return stops},
    // One tick. Returns null until the brain has loaded, and while the policy is off: autod never
    // re-enables what somebody else turned off.
    step(state,tof,busy){
      if(!wasm||!state.joints||['held','limp'].includes(state.policy))return null
      if(!running){wasm.start(Date.now()>>>0);running=true;last=state.t;label='';kicks=0}
      const [w,x,y,z]=state.imu.quat,t_ns=Math.round(state.t*1e9)
      const fresh=tof&&tof!==seenByBrain
      if(fresh)seenByBrain=tof
      write(JSON.stringify({
        dt:Math.max(0,state.t-last),t:state.t,
        head:[5,6,7,8].map(i=>state.joints[i]),
        gravity:[2*(w*y-x*z),-2*(w*x+y*z),2*(x*x+y*y)-1],
        busy:busy||!['walk','sit'].includes(state.policy),sitting:state.policy==='sit',
        ball:playing?kicks:null,
        tof:fresh?{seq:++seq,at_us:0,t_ns,rows:tof.rows,cols:tof.cols,distance_mm:tof.distance_mm,status:tof.status}:null
      }))
      last=state.t
      const step=json(wasm.step())
      if(!step)return null
      if(step.state!==label){label=step.state;show('note','Explore · '+label.replace(/\B[A-Z]/g,c=>' '+c.toLowerCase()))}
      if(step.groundPick)window.practice.action('ground_pick')
      if(step.sitToggle)window.practice.action('sit_toggle')
      if(step.sound)say(step.sound)
      if(step.wheee&&!wheee)wheee=say('wheee')||true
      else if(!step.wheee&&wheee){wheee.stop?.();wheee=null}
      playing=step.soccer
      return step
    },
    kicked(){kicks++},
    stop(){
      wheee?.stop?.()
      running=playing=false;wheee=null
    }
  }
})()
