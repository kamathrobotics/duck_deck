// Actions share labels across modes, never a transport. Only the simulator
// accepts scene clicks. Head gestures use the same commands as the right stick.
const skillLabels={sit_toggle:'Sit / stand',ground_pick:'Ground pick',kick_left:'Kick left',kick_right:'Kick right',excited:'Excited',yes:'Yes',no:'No'}
const modeLabels={explore:'Explore',laser:'Laser',soccer:'Football'}
const routes={explore:'robot.autonomous',laser:'robot.laserTrack',soccer:'robot.soccer'}
let poweredOff=false // a shutdown was sent to this robot
let askedSit=false // the user asked to sit; motors off also sits the duck, but needs no hint
let seated=null,auto='',mapTime=0,actionWait=0,kickAfter=0
let gesture='',gestureStart=0
function toggleLight(){
  if(demo)light=!light
  else if(session?.ready)rpc('robot.flashlight',{toggle:true})
}
function flashlight(){
  if(actionAllowed()&&!auto&&!busy()&&now()>=actionWait)toggleLight()
}
const motorsOn=()=>demo?state.policy!=='limp':!!state.safety&&!state.safety.limp
const policyOn=()=>motorsOn()&&!['held','homing'].includes(state.policy)
const isSeated=()=>demo?state.policy==='sit'||!!state.seated:seated===true
function canPower(name){
  if(demo&&!(simReady&&['walk','sit','held','limp'].includes(state.policy)))return false
  if(!demo&&!(session?.ready&&state.safety))return false
  if(name==='motors')return true
  if(!motorsOn())return false
  if(name==='policy'&&policyOn())return true
  if(!demo&&(state.safety.fallen||state.safety.picked_up))return false
  return name!=='home'||!isSeated()
}
// Policy on/off, motors on/off, home pose and power off. `ask` confirms a click on a real robot;
// a gamepad hold is its own confirmation.
function runPower(name,ask){
  if(name==='off'){
    askedSit=false
    // Nothing to power off in the simulator. A robot sits down first, then switches itself off.
    if(demo)return show('note','Sim cannot power off')
    if(!session?.ready)return
    if(ask&&!confirm('Power off the robot? It sits down and switches off. You must switch it on by hand.'))return
    clearAuto()
    if(armed)stop('Disarmed')
    rpc('robot.shutdown')
    poweredOff=true
    return
  }
  if(!canPower(name))return
  if(name==='motors')askedSit=false
  const off=name==='motors'?motorsOn():name==='policy'&&policyOn()
  const label=name==='home'?'Home pose':(name==='motors'?'Motors ':'Policy ')+(off?'off':'on')
  if(ask&&!demo&&!(name==='policy'&&off)&&!confirm(label+'? The robot will move. Keep the area clear.'))return
  clearAuto()
  if(armed)stop('Disarmed')
  if(demo)window.practice.action(name==='home'?'home':name+(off?'_off':'_on'))
  else if(name==='policy')rpc('robot.enable',{on:!off})
  else if(name==='motors')rpc(off?'robot.rest':'robot.init')
  else{if(policyOn())rpc('robot.enable',{on:false});rpc('robot.init')}
}
// Look at: tap the camera picture and the head turns there. It stays until you move the head or stop.
let looking=false,lookHead=null // pitch, yaw
function setLooking(on){
  looking=on;lookHead=null
  if(on)$('pip').open=true
  $('look').setAttribute('aria-pressed',String(on))
  document.body.classList.toggle('looking',on)
}
// ponytail: assumes the simulator's 62° camera for a real robot too. Use its intrinsics if taps miss.
function lookTap(e){
  if(!looking||!actionAllowed()||auto||(!demo&&liveMode()))return
  const box=e.currentTarget.getBoundingClientRect(),video=$('video')
  const turned=!demo&&Number(video.dataset.rotation||0)%180
  const [w,h]=demo?[640,420]:turned?[video.videoHeight,video.videoWidth]:[video.videoWidth,video.videoHeight]
  const scale=Math.min(box.width/w,box.height/h),tall=Math.tan(31*Math.PI/180)
  const x=(e.clientX-box.x-box.width/2)/(w*scale),y=(e.clientY-box.y-box.height/2)/(h*scale)
  const turn=(from,by,limit)=>Math.max(-limit,Math.min(limit,from+by))
  cancelGesture()
  window.aimAt?.(2*x*tall*w/h,2*y*tall)
  lookHead=[turn(gaze[0],Math.atan(2*y*tall),.55),turn(gaze[1],-Math.atan(2*x*tall*w/h),1.1)]
}
// Emotes: the robot's own emotions.
const emotes={angry:'Angry',curious:'Curious',defiant:'Defiant',impatient:'Impatient',laugh:'Laugh',mmh:'Mmh',mock:'Mock',sad:'Sad',yes_fast:'Yes fast'}
let emoteSound=null,emoteMouth=0
function playSound(name){
  emoteSound?.pause()
  emoteSound=new Audio('assets/emotions/'+name+'.wav')
  emoteSound.volume=$('volume').value/100
  emoteSound.play().catch(()=>{})
}
function runEmote(name){
  runSkill(name)
  if(demo&&gesture===name)playSound(name)
}
// The simulator plays an emotion's keyframes. A robot plays its own.
// ponytail: the simulator has no body pitch, so that part of an emotion is not shown.
function emoteAim(elapsed){
  const frames=emoteFrames[gesture],i=frames.findIndex(f=>f[0]>elapsed)
  if(i<0){gesture='';emoteMouth=0;return [0,0]}
  const a=frames[Math.max(0,i-1)],b=frames[i],k=(elapsed-a[0])/(b[0]-a[0]||1)
  const at=n=>a[n]+(b[n]-a[n])*Math.max(0,k)
  bodyPose=[at(5),0]
  emoteMouth=at(6)
  return [at(1),at(2),at(3),at(4)]
}
// Idle life: with no input the duck looks around and now and then says something. It never
// drives the legs. Any input ends it at once, and it comes back after a short quiet.
const idleAfter=2000
let idleHead=[0,0,0,0],idleTo=[0,0,0,0],glanceAt=0,emoteAt=0,quietUntil=0,idleEmote=false
const busy=()=>!!gesture&&!idleEmote
function wake(){
  quietUntil=now()+idleAfter;emoteAt=quietUntil+4000;glanceAt=0;idleHead=[0,0,0,0]
  if(idleEmote&&gesture)cancelGesture()
}
function idleAim(){
  const t=now(),any=limit=>(Math.random()*2-1)*limit
  if(t<quietUntil||isSeated()||looking)return [0,0]
  if(t>=emoteAt){
    emoteAt=t+8000+Math.random()*12000
    const calm=['curious','mmh'].filter(name=>installed.has(name))
    const name=calm[Math.floor(Math.random()*calm.length)]
    if(name){
      startSkill(name);actionWait=0
      // A robot plays the emotion itself: send no head commands until it ends.
      if(!demo)quietUntil=t+emoteFrames[name].at(-1)[0]*1000+500
      else if(gesture===name){idleEmote=true;playSound(name)}
      return [0,0]
    }
  }
  // The simulator's `robotd` looks around by itself, so leave its head alone.
  if(demo)return [0,0]
  if(t>=glanceAt){glanceAt=t+2000+Math.random()*3000;idleTo=[any(.2),any(.6),0,any(.15)]}
  return idleHead=idleHead.map((v,i)=>v+(idleTo[i]-v)*.04)
}
function cancelGesture(){
  if(gesture)emoteSound?.pause()
  gesture='';idleEmote=false
  emoteMouth=0
  lookHead=null
}
function gestureAim({drive,head,body=[]}){
  if([drive,head,body].some(axes=>axes.some(Boolean)))wake()
  if(head.some(Boolean))lookHead=null
  else if(lookHead&&!gesture)return lookHead
  if(busy())quietUntil=now()+idleAfter
  if(!gesture){
    const idle=actionAllowed()&&!auto&&!(!demo&&liveMode())&&!drive.some(Boolean)&&!head.some(Boolean)
    return idle?idleAim():head
  }
  if(!actionAllowed()||!document.hasFocus()||document.hidden||drive.some(Boolean)||head.some(Boolean)||
    (demo?state.policy!=='walk':seated||liveMode())){
    cancelGesture()
    return head
  }
  const elapsed=(demo?state.t:now()/1000)-gestureStart
  if(emoteFrames[gesture])return emoteAim(elapsed)
  if(elapsed>=1.8){cancelGesture();return [0,0]}
  const wave=Math.sin(elapsed*4*Math.PI/1.8)*Math.sin(elapsed*Math.PI/1.8)
  if(gesture==='excited')return [.25*wave,-.5*wave,0,.2*wave]
  return gesture==='yes'?[.32*wave,0]:[0,.62*wave]
}
function startGesture(name){
  gesture=name
  gestureStart=demo?state.t:now()/1000
}
const emotions=['excited','yes','no']
const padSkills={0:'sit_toggle',1:'ground_pick',3:'excited',4:'yes',5:'no',10:'kick_left',11:'kick_right'}
let installed=new Set(),skillNames=[]
// 'keyboard' shows every action on screen. 'deck' hides the ones on the gamepad.
let scheme='keyboard'
function runSkill(name){
  wake()
  // A robot plays the action itself: stay quiet while it does.
  if(!demo)quietUntil=now()+(emoteFrames[name]?.at(-1)[0]*1000||3000)+idleAfter
  startSkill(name)
}
function startSkill(name){
  if(!actionAllowed()||auto||gesture||now()<actionWait||(!demo&&liveMode()))return
  if(name!=='sit_toggle'&&(demo?state.policy==='sit':seated))return
  if(!installed.has(name))return
  if(name==='sit_toggle')askedSit=true
  if(demo&&(emotions.includes(name)||emoteFrames[name]))startGesture(name)
  else if(demo)window.practice.action(name)
  else rpc('robot.do',{skill:name})
  actionWait=now()+450
}
function installSkills(names=skillNames){
  skillNames=names
  installed=new Set(names)
  names=names.filter(name=>!Object.values(padSkills).includes(name)&&!emotes[name]&&!['devastated','roulade'].includes(name)) // pad, keyboard and Emotes have these; devastated and the roll are left out
  const buttons=names.map(name=>{
    const button=document.createElement('button')
    button.dataset.skill=name
    button.textContent=skillLabels[name]||name.replaceAll('_',' ')
    button.onclick=()=>runSkill(name)
    return button
  })
  $('skills').replaceChildren(...buttons)
}
// The robot's ToF theremin: a hand in front of the beak is the pitch, and closer is higher.
let theremin=false,thereminMouth=0,tone
const thereminOn=()=>theremin||!demo&&!!state.theremin
function toggleTheremin(){
  if(thereminOn())return stopTheremin()
  if(!actionAllowed())return
  theremin=true
  if(!demo)return rpc('robot.theremin',{active:true}) // the robot plays it itself
  audio??=new AudioContext();audio.resume()
}
function stopTheremin(){
  if(!demo&&thereminOn())rpc('robot.theremin',{active:false})
  theremin=false;playTheremin()
}
// The simulator's own playing, by the robot's rules (kinematics/src/hand.rs): of the zones 10 to 70 cm
// away, the fifth nearest is the hand. ponytail: a plain tone in a fixed range, not this duck's voice.
function playTheremin(){
  const frame=demo&&theremin&&latest&&now()-lastDepth<500?latest:null
  const near=(frame?.distance_mm||[]).filter((mm,i)=>[4,5,6,9,10,12,13].includes(frame.status[i])&&mm>=100&&mm<=700).sort((a,b)=>a-b)
  const closeness=near.length>=2?(700-near[Math.floor(near.length/5)])/600:null
  thereminMouth=closeness??0
  if(closeness===null){tone?.gain.gain.setTargetAtTime(0,audio.currentTime,.05);return}
  if(!tone){
    tone={osc:audio.createOscillator(),gain:audio.createGain()}
    tone.gain.gain.value=0;tone.osc.connect(tone.gain).connect(audio.destination);tone.osc.start()
  }
  tone.osc.frequency.setTargetAtTime(220*4**closeness,audio.currentTime,.03)
  tone.gain.gain.setTargetAtTime(.12*$('volume').value/100,audio.currentTime,.03)
}
function actionAllowed(){
  return demo?simReady&&['walk','sit'].includes(state.policy):armed&&ready()
}
function liveMode(){
  return state.soccer?.autonomous?'soccer':state.laser?'laser':state.autonomous?'explore':''
}
function clearAuto(){
  cancelGesture()
  if(demo){
    window.autod.stop();pose([0,0])
    window.practice.mark(null)
  }else{
    for(const mode of Object.keys(routes))if(mode===auto||({explore:state.autonomous,laser:state.laser,soccer:state.soccer?.autonomous})[mode])rpc(routes[mode],{active:false})
  }
  auto=''
}
function resetActions(){
  askedSit=false
  gesture='';idleEmote=false;theremin=false;playTheremin();wake();setLooking(false);seated=null;auto='';actionWait=kickAfter=mapTime=0
  setMapping(true) // mapping starts on
  installSkills(demo?Object.keys({...skillLabels,...emotes}):[])
}
// The button records in the simulator. A robot records by itself (see README);
// there is no request to start or stop it, so live mode only shows its grid.
let mapping=false,mapOpened=false
function setMapping(on,asked){
  // The map card opens itself the first time you switch mapping on, and then stays as you leave it.
  if(asked&&on&&!mapOpened){mapOpened=true;$('mapCard').open=true}
  mapping=on;mapTime=0
  window.autod.record(on)
  $('mapToggle').setAttribute('aria-pressed',String(on))
  if(on&&!demo)rpc('map.status')
}
function bindActions(){
  resetActions()
  $('emoteList').replaceChildren(...Object.entries(emotes).map(([name,label])=>{
    const button=document.createElement('button')
    button.dataset.emote=name
    button.textContent=label
    button.onclick=()=>runEmote(name)
    return button
  }))
  $('look').onclick=()=>setLooking(!looking)
  $('theremin').onclick=toggleTheremin
  $('arena').onclick=$('video').onclick=lookTap
  for(const button of document.querySelectorAll('[data-mode]')){
    const name=button.dataset.mode
    button.onclick=()=>{
      if(name===auto||(!demo&&name===liveMode())){clearAuto();return}
      wake()
      if(!actionAllowed()||gesture||auto||(!demo&&liveMode()))return
      auto=name;kickAfter=0
      if(name==='explore'&&!mapping)setMapping(true,true)
      if(demo){
        if(name==='laser'){
          const {yaw}=state.odom
          window.practice.mark({x:.45*Math.cos(yaw+.5),y:.45*Math.sin(yaw+.5)})
        }
      }else rpc(routes[name],name==='soccer'?{active:true,autonomous:true}:{active:true})
    }
  }
  $('mapToggle').onclick=()=>setMapping(!mapping,true)
  $('newMap').onclick=e=>{
    e.preventDefault()
    if(!demo){
      if(!session?.ready||!confirm('Wipe the map on the robot? This cannot be undone.'))return
      rpc('map.wipe')
    }
    window.autod.forget();window.tagMap.forget();window.voxels.clear();window.floorOverlay.forget();window.robotOverlay.forget();window.trail.clear()
  }
}
window.simTap=point=>{
  if(!demo||!simReady)return
  if(point){if(auto==='laser')window.practice.mark(point);return}
  if(state.policy!=='walk')return
  if(auto!=='explore')clearAuto()
  window.practice.action('push')
}
function autonomousInput(mode=auto){
  const {position:[x,y],yaw}=state.odom
  const point=mode==='soccer'?state.ball:window.practice.target
  if(!point)return zero()
  const dx=point[0]-x,dy=point[1]-y,d=Math.hypot(dx,dy)
  const angle=Math.atan2(dy,dx)-yaw
  const error=Math.atan2(Math.sin(angle),Math.cos(angle))
  if(mode==='soccer'&&d<.175&&Math.abs(error)<.55&&state.t>kickAfter){
    kickAfter=state.t+1.25
    window.autod.kicked()
    window.practice.action(error>0?'kick_left':'kick_right')
    return zero()
  }
  return [d>(auto==='soccer' ? .115 : .17)&&Math.abs(error)<.40 ? .25 : 0,0,Math.max(-1,Math.min(1,error*2.7))]
}
function updateActions(){
  const running=auto||(!demo&&liveMode())||''
  const sitting=demo?state.policy==='sit':seated===true
  for(const b of $('skills').children){
    b.disabled=!actionAllowed()||busy()||!!running||now()<actionWait||sitting&&b.dataset.skill!=='sit_toggle'
  }
  for(const b of $('emoteList').children){
    const name=b.dataset.emote
    b.disabled=!installed.has(name)||!actionAllowed()||busy()||!!running||sitting||now()<actionWait
  }
  $('look').disabled=!actionAllowed()||!!running
  $('theremin').setAttribute('aria-pressed',String(thereminOn()))
  $('theremin').disabled=!thereminOn()&&!actionAllowed()
  for(const b of document.querySelectorAll('[data-mode]')){
    const selected=b.dataset.mode===running
    b.setAttribute('aria-pressed',String(selected))
    b.disabled=!selected&&(!actionAllowed()||sitting||busy()||!!running)
  }
  $('mapToggle').disabled=demo?!simReady:!session?.ready
  $('newMap').disabled=!demo&&!session?.ready
  if(mapping&&now()>mapTime){
    mapTime=now()+(demo?200:1500)
    if(demo){
      if(simReady)drawMap(window.autod.mapGrid())
    }else if(session?.ready&&![...session.pending.values()].some(p=>p.method==='map.grid')){
      rpc('map.status');rpc('map.grid',{res_m:.05})
    }
  }
}
// The 2D map shown is the browser's: its copy of the robot's map, the map it makes from the robot's
// depth readings on top, and the tags' correction. Both sit on the position of the robot's mapper.
// The simulator stands in for a missing robot.
function drawMap(grid){
  if((!demo&&!session?.ready)||!mapping)return
  // A real robot's blocks are already in its map's frame.
  const fix=demo?window.tagMap.over(grid.frame):[0,0,0],p=grid.pose
  const map=window.floorOverlay.keep(grid,p&&[p.x,p.y,p.yaw],fix,window.voxels.grid())
  if(!demo&&map.pose)map.pose=window.voxels.where(state.odom),map.at=state.odom
  window.floorOverlay.set(map,state.odom)
  // The duck map lies where the robot believes it is. In the simulator that is not quite where the duck is.
  const f=demo&&grid.frame,own=f&&p&&{position:[f[0]+Math.cos(f[2])*p.x-Math.sin(f[2])*p.y,f[1]+Math.sin(f[2])*p.x+Math.cos(f[2])*p.y],yaw:f[2]+p.yaw}
  window.robotOverlay.set(own?{...grid,at:own}:grid,state.odom)
}
