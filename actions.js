// Actions share labels across modes, never a transport. Only the simulator
// accepts scene clicks. Head gestures use the same commands as the right stick.
const skillLabels={sit_toggle:'Sit / stand',ground_pick:'Ground pick',kick_left:'Kick left',kick_right:'Kick right',roulade:'Forward roll',excited:'Excited',yes:'Yes',no:'No'}
const modeLabels={explore:'Explore',laser:'Laser track',soccer:'Football'}
const routes={explore:'robot.autonomous',laser:'robot.laserTrack',soccer:'robot.soccer'}
let seated=null,auto='',mapTime=0,actionWait=0,turnUntil=0,kickAfter=0,feedback='',until=0
function feedbackFor(msg){feedback=msg;until=performance.now()+2400}
let gesture='',gestureStart=0
function toggleLight(){
  if(demo)light=!light
  else if(session?.ready)rpc('robot.flashlight',{toggle:true})
}
function flashlight(){
  if(actionAllowed()&&!auto&&!gesture&&now()>=actionWait)toggleLight()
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
// Policy on/off, motors on/off and home pose. `ask` confirms a click on a real robot;
// a gamepad hold is its own confirmation.
function runPower(name,ask){
  if(!canPower(name))return feedbackFor('Not available now')
  const off=name==='motors'?motorsOn():name==='policy'&&policyOn()
  const label=name==='home'?'Home pose':(name==='motors'?'Motors ':'Policy ')+(off?'off':'on')
  if(ask&&!demo&&!(name==='policy'&&off)&&!confirm(label+'? The robot will move. Keep the area clear.'))return
  clearAuto()
  if(armed)stop('Drive disarmed')
  if(demo)window.practice.action(name==='home'?'home':name+(off?'_off':'_on'))
  else if(name==='policy')rpc('robot.enable',{on:!off})
  else if(name==='motors')rpc(off?'robot.rest':'robot.init')
  else{if(policyOn())rpc('robot.enable',{on:false});rpc('robot.init')}
  feedbackFor(label)
}
// Look at: tap the camera picture and the head turns there. It stays until you move the head or stop.
let looking=false,lookHead=null // pitch, yaw
function setLooking(on){
  looking=on;lookHead=null
  if(on)$('image').checked=true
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
  lookHead=[turn(gaze[0],Math.atan(2*y*tall),.55),turn(gaze[1],-Math.atan(2*x*tall*w/h),1.1)]
}
// Emotes: the robot's own emotions, then three of its sounds.
const emotes={angry:'Angry',curious:'Curious',defiant:'Defiant',devastated:'Devastated',impatient:'Impatient',laugh:'Laugh',mmh:'Mmh',mock:'Mock',sad:'Sad',yes_fast:'Yes fast'}
const calls={greet:'Greet',coo:'Coo',alarm:'Honk'}
let emoteSound=null,emoteMouth=0
function playSound(name){
  emoteSound?.pause()
  emoteSound=new Audio('assets/emotions/'+name+'.wav')
  emoteSound.volume=$('volume').value/100
  emoteSound.play().catch(()=>{})
}
function runEmote(name){
  if(!calls[name]){
    runSkill(name)
    if(demo&&gesture===name)playSound(name)
    return
  }
  if(demo)playSound(name)
  else if(session?.ready)rpc('robot.sound',{tag:name})
}
// The simulator plays an emotion's keyframes. A robot plays its own.
// ponytail: the simulator has no body pitch, so that part of an emotion is not shown.
function emoteAim(elapsed){
  const frames=emoteFrames[gesture],i=frames.findIndex(f=>f[0]>elapsed)
  if(i<0){gesture='';emoteMouth=0;return [0,0]}
  const a=frames[Math.max(0,i-1)],b=frames[i],k=(elapsed-a[0])/(b[0]-a[0]||1)
  const at=n=>a[n]+(b[n]-a[n])*Math.max(0,k)
  if(a[7]){gesture='';emoteMouth=0;window.practice.action('sit_toggle');return [0,0]}
  bodyPose=[at(5),0]
  emoteMouth=at(6)
  return [at(1),at(2),at(3),at(4)]
}
function cancelGesture(){
  if(gesture)emoteSound?.pause()
  gesture=''
  emoteMouth=0
  lookHead=null
}
function gestureAim({drive,head}){
  if(head.some(Boolean))lookHead=null
  else if(lookHead&&!gesture)return lookHead
  if(!gesture)return head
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
  if(!actionAllowed()||auto||gesture||now()<actionWait||(!demo&&liveMode()))return
  if(name!=='sit_toggle'&&(demo?state.policy==='sit':seated))return feedbackFor('Stand up first')
  if(!installed.has(name))return feedbackFor('Action unavailable · '+(skillLabels[name]||name))
  if(demo&&(emotions.includes(name)||emoteFrames[name]))startGesture(name)
  else if(demo)window.practice.action(name)
  else rpc('robot.do',{skill:name})
  actionWait=now()+450
}
function installSkills(names=skillNames){
  skillNames=names
  installed=new Set(names)
  names=names.filter(name=>!Object.values(padSkills).includes(name)&&!emotes[name]) // pad, keyboard and Emotes have these
  const buttons=names.map(name=>{
    const button=document.createElement('button')
    button.dataset.skill=name
    button.textContent=skillLabels[name]||name.replaceAll('_',' ')
    button.onclick=()=>runSkill(name)
    return button
  })
  $('skills').replaceChildren(...buttons)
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
    if(auto==='soccer')window.practice.action('removeBall')
    window.practice.mark(null)
  }else{
    for(const mode of Object.keys(routes))if(mode===auto||({explore:state.autonomous,laser:state.laser,soccer:state.soccer?.autonomous})[mode])rpc(routes[mode],{active:false})
  }
  auto=''
}
function resetActions(){
  gesture='';setLooking(false);seated=null;auto='';feedback='';until=actionWait=turnUntil=kickAfter=mapTime=0
  setMapping(false)
  installSkills(demo?Object.keys({...skillLabels,...emotes}):[])
}
// The button records in the simulator. A robot records by itself (see README);
// there is no request to start or stop it, so live mode only shows its grid.
let mapping=false
function setMapping(on){
  mapping=on;mapTime=0
  window.practice.record(on)
  window.floorOverlay.clear()
  $('mapToggle').setAttribute('aria-pressed',String(on))
  show('mapStatus',on?'Waiting for map…':'')
  if(on&&!demo)rpc('map.status')
}
function bindActions(){
  resetActions()
  $('emoteList').replaceChildren(...Object.entries({...emotes,...calls}).map(([name,label])=>{
    const button=document.createElement('button')
    button.dataset.emote=name
    button.textContent=label
    button.onclick=()=>runEmote(name)
    return button
  }))
  $('look').onclick=()=>setLooking(!looking)
  $('arena').onclick=$('video').onclick=lookTap
  for(const button of document.querySelectorAll('[data-mode]')){
    const name=button.dataset.mode
    button.onclick=()=>{
      if(name===auto||(!demo&&name===liveMode())){clearAuto();return}
      if(!actionAllowed()||gesture||auto||(!demo&&liveMode()))return
      auto=name;turnUntil=kickAfter=0
      if(name==='explore'&&!mapping)setMapping(true)
      if(demo){
        if(name==='soccer')window.practice.action('ball')
        if(name==='laser'){
          const {yaw}=state.odom
          window.practice.mark({x:.45*Math.cos(yaw+.5),y:.45*Math.sin(yaw+.5)})
        }
      }else rpc(routes[name],name==='soccer'?{active:true,autonomous:true}:{active:true})
    }
  }
  $('mapToggle').onclick=()=>setMapping(!mapping)
}
window.simTap=point=>{
  if(!demo||!simReady)return
  if(point){if(auto==='laser')window.practice.mark(point);return}
  if(state.policy!=='walk')return
  if(auto!=='explore')clearAuto()
  window.practice.action('push')
  feedbackFor('Duck pushed')
}
function autonomousInput(){
  const {position:[x,y],yaw}=state.odom
  if(auto==='explore'){
    const ranges=latest?.distance_mm||[]
    const near=ranges.some((mm,i)=>i<48&&i%8>=1&&i%8<=6&&mm>0&&mm<370)
    if(near)turnUntil=state.t+.55
    return state.t<turnUntil?[0,0,1]:[.25,0,0]
  }
  const point=auto==='soccer'?state.ball:window.practice.target
  if(!point)return zero()
  const dx=point[0]-x,dy=point[1]-y,d=Math.hypot(dx,dy)
  const angle=Math.atan2(dy,dx)-yaw
  const error=Math.atan2(Math.sin(angle),Math.cos(angle))
  if(auto==='soccer'&&d<.175&&Math.abs(error)<.55&&state.t>kickAfter){
    kickAfter=state.t+1.25
    window.practice.action(error>0?'kick_left':'kick_right')
    return zero()
  }
  return [d>(auto==='soccer' ? .115 : .17)&&Math.abs(error)<.40 ? .25 : 0,0,Math.max(-1,Math.min(1,error*2.7))]
}
function updateActions(){
  const running=auto||(!demo&&liveMode())||''
  const sitting=demo?state.policy==='sit':seated===true
  for(const b of $('skills').children){
    b.disabled=!actionAllowed()||!!gesture||!!running||now()<actionWait||sitting&&b.dataset.skill!=='sit_toggle'
  }
  for(const b of $('emoteList').children){
    const name=b.dataset.emote
    b.disabled=calls[name]?!demo&&!session?.ready:!installed.has(name)||!actionAllowed()||!!gesture||!!running||sitting||now()<actionWait
  }
  $('look').disabled=!actionAllowed()||!!running
  for(const b of document.querySelectorAll('[data-mode]')){
    const selected=b.dataset.mode===running
    b.setAttribute('aria-pressed',String(selected))
    b.disabled=!selected&&(!actionAllowed()||sitting||!!gesture||!!running)
  }
  const paused=demo&&running==='explore'&&(!document.hasFocus()||document.hidden)?'Explore paused · Return to this window':
    demo&&running==='explore'&&state.safety?.fallen?'Explore paused · Recovering':''
  const posture={held:'Policy off',limp:'Motors off',fallen:'Fallen · Settling',stand:'Recovering balance',walk:'Tap the duck to tip it over',
    sit:'Seated · Press '+(scheme==='deck'?remap.button(0):keyName(remap.key('KeyT')))+' to stand',rise:'Standing up'}[state.policy]
  const status=gesture?'Head gesture · Move a stick to cancel':paused||
    (running==='laser'&&demo?'Laser track on · Tap the floor to aim':
    running?modeLabels[running]+' on · Select again to stop':
    looking&&actionAllowed()?'Tap the camera picture to look there':
    demo?posture||skillLabels[state.policy]||'Loading simulation…':
    !session?.ready?'Connect to a robot':armed?'Ready for actions':'Arm drive to use actions')
  show('activity',now()<until?feedback:status)
  $('mapToggle').disabled=demo?!simReady:!session?.ready
  if(mapping&&now()>mapTime){
    mapTime=now()+(demo?200:1500)
    if(demo){
      if(simReady)drawMap(window.practice.mapGrid())
    }else if(session?.ready&&![...session.pending.values()].some(p=>p.method==='map.grid'))rpc('map.grid',{res_m:.05})
  }
}
function drawMap(grid){
  if((!demo&&!session?.ready)||!mapping)return
  show('mapStatus',window.floorOverlay.set(grid,state.odom))
}
