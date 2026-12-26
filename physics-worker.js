import load from '@mujoco/mujoco'
import * as ort from 'onnxruntime-web/dist/ort.wasm.bundle.min.mjs'

const home=new Float32Array([0,-Math.PI/36,-.457924,-.004940,.452984,Math.PI/9,Math.PI/9,0,0,0,Math.PI/36,.457924,.004940,-.452984])
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
let input=[0,0,0],epoch=0,stamp=0,paused=false,reset=true
function fail(e){postMessage({error:String(e?.stack||e)})}
async function boot({assets,course,robot,ballAt,start=[0,0,0],startEpoch=0}){
  // The robot's own observation builder and safety layer (brain/src/control.rs).
  const duck=(await WebAssembly.instantiate(bytes(robot))).instance.exports
  epoch=startEpoch
  ort.env.wasm.numThreads=1
  ort.env.wasm.wasmBinary=bytes(assets.ort)
  const session=name=>ort.InferenceSession.create(bytes(assets[name]),{executionProviders:['wasm']})
  const mj=await load({wasmBinary:bytes(assets.mj),locateFile:p=>p})
  const walk=await session('walk'),stand=await session('stand')
  const policies={walk,stand}
  for(const name of ['sit','ground_pick','kick_left','kick_right','roulade'])policies[name]=await session(name)
  const detector=await session('pickup') // duck-control's pick-up classifier
  const fs=new mj.MjVFS()
  for(const [name,b64] of Object.entries(assets.meshes))fs.addBuffer('assets/'+name,bytes(b64))
  const xml=assets.xml.replace('</worldbody>',course+'<body name="ball" pos="0 0 -4"><freejoint/><geom type="sphere" size=".035" mass=".03" friction=".4 .01 .003" condim="6"/></body></worldbody>')
  const model=mj.MjModel.from_xml_string(xml,fs)
  const data=new mj.MjData(model)
  const gyro=Number(model.sensor('imu_ang_vel').adr)
  const trunk=mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,'trunk_base')
  const obs=new Float32Array(61),head=new Float32Array(4)
  let mode='walk',steps=0,upright=0,due=performance.now()
  let requested='',elapsed=0,push=0,tipped=false,resets=0
  // The hand that picks the duck up: it pulls the trunk with a soft force, as a held object.
  let hand=null,picked=false,legs=[0,0,0,0],steered=0
  const seed=1+Math.floor(Math.random()*1e9)
  const lift=.25,floor=.122
  // 'held' is policy off with stiff motors, 'limp' is motors off.
  let seated=false,resting=false,stance=null
  function enter(next){
    mode=next;elapsed=0;tipped=false
    // ponytail: the sim pins a standing trunk while the policy is off. Open-loop home pose
    // tips over in MuJoCo; drop this if the model learns to balance like the stiff robot.
    stance=null
    if(next==='held'&&!seated){
      const [x,y,z]=data.qpos,[w,,,k]=data.qpos.subarray(3,7),half=Math.atan2(k,w)
      stance=[x,y,z,Math.cos(half),0,0,Math.sin(half)]
    }
    if(['sit','walk','stand'].includes(next))obs.fill(0,34,48)
  }
  function initialize(){
    requested='';elapsed=push=0;hand=null;picked=false;duck.pickup_forget();resets++;seated=resting=false
    mj.mj_resetData(model,data)
    // Where the duck was left, the first time; a reset after that starts at the middle.
    const [sx,sy,yaw]=resets>1?[0,0,0]:start
    data.qpos.set([sx,sy,.12,Math.cos(yaw/2),0,0,Math.sin(yaw/2),...home,...ballAt,1,0,0,0])
    data.ctrl.set(home)
    mj.mj_forward(model,data)
    duck.control_reset()
    obs.fill(0);head.fill(0);mode='walk';steps=upright=0
    due=performance.now();reset=false
  }
  async function advance(){
    const pos=data.qpos,vel=data.qvel
    const event=requested
    requested=''
    if(event==='stop'&&!['stand','fallen','sit','rise','held','limp'].includes(mode))enter('walk')
    const up=mode==='walk'||mode==='sit'
    if(event==='policy_off'&&up){seated=mode==='sit';if(!seated)data.ctrl.set(home);enter('held')}
    else if(event==='policy_on'&&mode==='held')enter(seated?'rise':obs[5]<-.85?'walk':'stand')
    else if(event==='home'&&(up||mode==='held')&&!seated&&mode!=='sit'){data.ctrl.set(home);enter('held')}
    else if(event==='motors_off'&&(up||mode==='held')){
      // Sit first, then cut the motors.
      if(mode==='held'&&seated)enter('limp')
      else{resting=true;if(mode!=='sit')enter('sit')}
    }else if(event==='motors_on'&&mode==='limp')enter('held')
    if(event==='sit_toggle'&&mode==='sit')enter('rise')
    else if(mode==='walk'&&event==='sit_toggle')enter('sit')
    else if(mode==='walk'&&!resting&&['kick_left','kick_right','ground_pick','roulade'].includes(event))enter(event)
    else if(event==='push'&&mode==='walk')push=20
    elapsed++
    const [w,x,y,z]=data.xquat.subarray(trunk*4,trunk*4+4)
    const active=mode==='walk'&&performance.now()-stamp<350
    const nod=active||mode==='sit'&&elapsed>120&&performance.now()-stamp<350
    for(let i=0;i<4;i++)head[i]+=.2*((nod?input[3+i]||0:0)-head[i])
    // `robotd`'s look-around: the policy has the robot, nothing asks it to move, and nobody has
    // steered the head for a while.
    // `autod` and the chasers send the head on every tick, zeros too: that is someone steering.
    if(input[10]||input.slice(3,7).some(Boolean))steered=performance.now()
    const still=mode==='walk'&&!picked&&!input.slice(0,3).some(Boolean)&&performance.now()-steered>=2000
    const look=new Float64Array(duck.memory.buffer,duck.glance(still?1:0,seed),5).slice()
    const gaze=head.map((v,i)=>(nod?v:0)*(1-look[4])+look[i])
    const at=duck.control_input()
    new Float64Array(duck.memory.buffer,at,63).set([w,x,y,z,
      ...data.sensordata.subarray(gyro,gyro+3),
      // Inverse trunk rotation applied to world gravity.
      2*(w*y-x*z),-2*(w*x+y*z),2*(x*x+y*y)-1,
      ...pos.subarray(7,21),...vel.subarray(6,20),...obs.subarray(34,48),
      ...(mode==='walk'?input.slice(0,3):[0,0,0]),
      ...gaze,
      ...(active?[input[7]||0,input[8]||0,input[9]||0]:[0,0,0]),
      performance.now()-stamp])
    const out=duck.control()
    const told=new Float32Array(duck.memory.buffer,out,66)
    legs=Array.from(told.subarray(62,66))
    obs.set(told.subarray(0,61))
    const down=told[61]===1
    if(mode==='rise'&&elapsed>100){seated=false;enter('walk')}
    if(resting&&mode==='sit'&&elapsed>120){resting=false;seated=true;enter('limp')}
    if(mode==='ground_pick'&&elapsed>140)enter('walk')
    if(mode.startsWith('kick_')&&elapsed>25)enter('walk')
    if(mode==='roulade'){
      tipped ||= obs[5]>-.3
      if(elapsed>150||(elapsed>=40&&tipped&&obs[5]<-.85))enter('walk')
    }
    if(mode==='walk'&&down){mode='fallen';steps=0}
    if(mode==='fallen'&&++steps>15){mode='stand';steps=upright=0}
    if(mode==='stand'){
      upright=obs[5]<-.85?upright+1:0
      if(upright>=50)mode='walk'
      else if(++steps>300){initialize();return}
    }
    // `robotd`'s pick-up watch: it pauses the walk policy while the duck is in a hand.
    picked=false
    if(mode!=='walk')duck.pickup_forget()
    else{
      const sense=duck.pickup_input()
      new Float64Array(duck.memory.buffer,sense,48).set([
        ...data.sensordata.subarray(gyro,gyro+3),2*(w*y-x*z),-2*(w*x+y*z),2*(x*x+y*y)-1,
        ...pos.subarray(7,21),...vel.subarray(6,20),...data.ctrl.subarray(0,14)])
      const rows=duck.pickup_row()
      if(rows){
        const window=new Float32Array(duck.memory.buffer,rows,50*63).slice()
        const scored=await detector.run({features:new ort.Tensor('float32',window,[1,50,63])})
        const verdict=duck.pickup_verdict(scored[detector.outputNames[0]].data[0])
        const [paused,...target]=new Float32Array(duck.memory.buffer,verdict,15)
        if(paused){picked=true;data.ctrl.set(target)}
      }
    }
    // 'limp' keeps the last seated target: the real rest pose is stable, and free joints here tip over.
    if(!picked&&!['fallen','held','limp'].includes(mode)){
      const policy=policies[mode==='rise'?'sit':mode]
      // A skill's own command slots, as robotd fills them.
      if(mode!=='walk'&&mode!=='sit')obs.fill(0,48,51)
      if(mode!=='walk'&&!nod)obs.fill(0,51)
      if(mode==='sit'&&elapsed>40)obs[48]=1
      if(mode==='ground_pick'){
        const phase=(elapsed-1)*Math.PI/100
        obs.set([Math.cos(phase),Math.sin(phase)],48)
      }
      const output=await policy.run({[policy.inputNames[0]]:new ort.Tensor('float32',obs,[1,61])})
      const action=output[policy.outputNames[0]].data
      if(action.length!==14||!action.every(Number.isFinite))throw Error('Invalid policy output')
      obs.set(action,34)
      // The walk policy as `robotd` runs it: scaled by 0.9, then smoothed (head 0.5, legs 0.7).
      for(let j=0;j<14;j++){
        if(mode!=='walk'){data.ctrl[j]=home[j]+action[j];continue}
        const keep=j>=5&&j<9?.5:.3
        data.ctrl[j]=(1-keep)*(home[j]+.9*action[j])+keep*data.ctrl[j]
      }
    }
    for(let k=0;k<4;k++){
      const torque=data.xfrc_applied
      torque.fill(0)
      if(push>0){
        // A brief physical tipping moment, never a pose or recovery override.
        torque[6*trunk+3]=1.7
        push--
      }
      if(hand)carry(.005,torque)
      mj.mj_step(model,data)
      if(stance){pos.set(stance);vel.fill(0,0,6)}
    }
  }
  // Lift to one height, follow at a walking pace, and on release lower gently and let go slowly.
  function carry(dt,force){
    const to=(from,goal,speed)=>from+Math.max(-speed*dt,Math.min(speed*dt,goal-from))
    hand.x=to(hand.x,hand.goal[0],.4);hand.y=to(hand.y,hand.goal[1],.4)
    hand.z=to(hand.z,hand.down?floor:lift,hand.down?.08:.2)
    // Down: the weight goes to the feet first. The hand keeps the duck level until the walk
    // policy has it back, then lets go.
    if(hand.down&&hand.z<=floor&&hand.x===hand.goal[0]&&hand.y===hand.goal[1]){
      hand.grip=Math.max(0,hand.grip-dt/.6)
      if(!hand.grip&&!picked)hand.level-=dt/.6
    }
    if(hand.level<=0){
      hand=null
      if(mode==='held'&&!seated)enter('held') // policy off pins the trunk: pin it here now
      return
    }
    const pos=data.qpos,vel=data.qvel,mass=model.body_subtreemass[trunk],at=6*trunk
    const [w,x,y,z]=data.xquat.subarray(trunk*4,trunk*4+4)
    const spin=data.cvel.subarray(at,at+3)
    const goal=[hand.x,hand.y,hand.z]
    for(let i=0;i<3;i++)force[at+i]=hand.grip*mass*(350*(goal[i]-pos[i])-30*vel[i]+(i===2?9.81:0))
    // Hold the trunk upright: turn its up axis towards the world's.
    force[at+3]=hand.level*(4*2*(y*z-w*x)-.15*spin[0])
    force[at+4]=hand.level*(-4*2*(x*z+w*y)-.15*spin[1])
    force[at+5]=hand.level*-.15*spin[2]
  }
  function publish(){
    const pos=data.qpos,vel=data.qvel
    const quat=Array.from(pos.subarray(3,7)),[w,x,y,z]=quat
    const yaw=Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z))
    const c=Math.cos(yaw),s=Math.sin(yaw)
    const joints=Array.from(pos.subarray(7,21))
    joints.splice(9,0,0)
    postMessage({epoch,state:{joints,policy:mode,seated,safety:{fallen:mode==='fallen'||mode==='stand'||(mode==='held'&&!seated&&obs[5]>-.5),limp:mode==='limp',picked_up:picked},resets,ball:Array.from(pos.subarray(21,24)),
      imu:{quat,gyro:Array.from(data.sensordata.subarray(gyro,gyro+3))},
      odom:{position:Array.from(pos.subarray(0,3)),yaw},legs,
      move:{applied:[vel[0]*c+vel[1]*s,vel[1]*c-vel[0]*s,vel[5]]},
      loop:{hz:50,missed:0},t:data.time}})
  }
  self.onmessage=({data:m})=>{
    if(m.action){requested=m.action;return}
    // The ball dragged to a new place on the floor, at rest.
    if(m.ball){data.qpos.set([...m.ball,.035,1,0,0,0],21);data.qvel.fill(0,20,26);return}
    // Pick the duck up and carry it to `m.hold`, or (`m.drop`) set it down where the hand is going.
    if(m.hold){
      stance=null
      hand||={x:data.qpos[0],y:data.qpos[1],z:data.qpos[2]}
      Object.assign(hand,{goal:m.hold,down:false,grip:1,level:1})
      return
    }
    if(m.drop){if(hand)hand.down=true;return}
    if(m.epoch!==epoch){epoch=m.epoch;reset=true}
    paused=m.paused;input=m.input;stamp=performance.now()
  }
  async function run(){
    if(!paused){
      if(reset)initialize()
      if(performance.now()-due>100)due=performance.now()
      await advance()
      if(!reset)publish()
      due+=20
    }
    setTimeout(()=>run().catch(fail),paused?80:Math.max(0,due-performance.now()))
  }
  await run()
}
self.onmessage=event=>{self.onmessage=null;boot(event.data).catch(fail)}
