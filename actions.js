// Actions share labels across modes, never a transport. Only the simulator
// accepts scene clicks. Head gestures use the same commands as the right stick.
const skillLabels={sit_toggle:'Sit / stand',ground_pick:'Ground pick',kick_left:'Kick left',kick_right:'Kick right',roulade:'Forward roll',excited:'Excited',yes:'Yes',no:'No'}
const routes={explore:'robot.autonomous',laser:'robot.laserTrack',soccer:'robot.soccer'}
let seated=null,auto='',mapTime=0,actionWait=0,turnUntil=0,kickAfter=0,feedback='',until=0
function feedbackFor(msg){feedback=msg;until=performance.now()+2400}
let gesture='',gestureStart=0
function toggleLight(){
  if(demo)light=!light
  else if(session?.ready)rpc('robot.flashlight',{toggle:true})
}
function cancelGesture(){
  gesture=''
}
function gestureAim({drive,head}){
  if(!gesture)return head
  if(!actionAllowed()||!document.hasFocus()||document.hidden||drive.some(Boolean)||head.some(Boolean)||
    (demo?state.policy!=='walk':seated||liveMode())){
    cancelGesture()
    return head
  }
  const elapsed=(demo?state.t:now()/1000)-gestureStart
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
  if(!installed.has(name))return feedbackFor('Skill unavailable · '+name)
  if(demo&&emotions.includes(name))startGesture(name)
  else if(demo)window.practice.action(name)
  else rpc('robot.do',{skill:name})
  actionWait=now()+450
}
function installSkills(names=skillNames){
  skillNames=names
  installed=new Set(names)
  if(scheme==='deck')names=names.filter(name=>!Object.values(padSkills).includes(name))
  const buttons=names.map(name=>{
    const button=document.createElement('button')
    button.dataset.skill=name
    button.textContent=skillLabels[name]||name.replaceAll('_',' ')
    button.onclick=()=>runSkill(name)
    return button
  })
  const flashlight=document.createElement('button')
  flashlight.dataset.extra='light'
  flashlight.textContent='Flashlight'
  flashlight.onclick=()=>{
    if(actionAllowed()&&!auto&&!gesture&&now()>=actionWait)toggleLight()
  }
  buttons.push(flashlight)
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
  gesture='';seated=null;auto='';feedback='';until=actionWait=turnUntil=kickAfter=mapTime=0
  setMapping(false)
  installSkills(demo?Object.keys(skillLabels):[])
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
  feedbackFor('Push applied · Watch the recovery')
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
  for(const b of document.querySelectorAll('[data-mode]')){
    const selected=b.dataset.mode===running
    b.setAttribute('aria-pressed',String(selected))
    b.disabled=!selected&&(!actionAllowed()||sitting||!!gesture||!!running)
  }
  const status=gesture?'Head gesture · Move a stick to cancel':demo&&running==='explore'&&(!document.hasFocus()||document.hidden)?'Explore paused · return to resume':
    demo&&running==='explore'&&state.safety?.fallen?'Recovering · Explore will resume':
    running==='laser'&&demo?'Tap the floor to move the red dot':running?(demo?'Active · ':'Onboard · ')+running+' · tap again to stop':
    demo?({fallen:'Fallen · settling',stand:'Recovering balance',walk:'Tap the duck to tip it over',sit:scheme==='deck'?'Seated · A to stand':'Seated · Sit / stand to get up',rise:'Standing up'}[state.policy]||state.policy||'Loading policies…'):
    !session?.ready?'Connect to a robot':armed?'Tap to run a behavior':'Arm drive to start a behavior'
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
