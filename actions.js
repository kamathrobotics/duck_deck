// Actions share labels across modes, never a transport. Only the simulator
// accepts scene clicks. Head gestures use the same commands as the right stick.
const skillLabels={sit_toggle:'Sit / stand',ground_pick:'Ground pick',kick_left:'Kick left',kick_right:'Kick right',roulade:'Forward roll'}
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
  if(auto==='scan')auto=''
}
function gestureAim({drive,head}){
  if(!gesture)return head
  if(!actionAllowed()||!document.hasFocus()||document.hidden||drive.some(Boolean)||head.some(Boolean)||
    (demo?state.policy!=='walk':seated||liveMode())){
    cancelGesture()
    return head
  }
  const elapsed=(demo?state.t:now()/1000)-gestureStart
  if(gesture==='scan')return [0,.82*Math.sin(elapsed*Math.PI/3)]
  if(elapsed>=1.8){cancelGesture();return [0,0]}
  const wave=Math.sin(elapsed*4*Math.PI/1.8)*Math.sin(elapsed*Math.PI/1.8)
  if(gesture==='up')return [-.4*Math.sin(elapsed*Math.PI/1.8),0]
  return gesture==='nod'?[.32*wave,0]:[0,.62*wave]
}
function startGesture(name){
  gesture=name
  gestureStart=demo?state.t:now()/1000
}
function installSkills(names){
  const buttons=names.map(name=>{
    const button=document.createElement('button')
    button.dataset.skill=name
    button.textContent=skillLabels[name]||name.replaceAll('_',' ')
    button.onclick=()=>{
      if(!actionAllowed()||auto||gesture||now()<actionWait)return
      if(demo)window.practice.action(name)
      else rpc('robot.do',{skill:name})
      actionWait=now()+450
    }
    return button
  })
  const extras={nod:'Nod',shake:'Shake head',light:'Flashlight'}
  if(names.length%2===0)extras.up='Look up'
  for(const [name,label] of Object.entries(extras)){
    const button=document.createElement('button')
    button.dataset.extra=name
    button.textContent=label
    button.onclick=()=>{
      if(!actionAllowed()||auto||gesture||now()<actionWait)return
      if(name==='light')toggleLight()
      else startGesture(name)
    }
    buttons.push(button)
  }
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
  $('mapOption').hidden=true
  $('mapToggle').checked=false
  $('mapping').hidden=true
  window.floorOverlay.clear()
  show('mapStatus','')
  installSkills(demo?Object.keys(skillLabels):[])
}
function bindActions(){
  resetActions()
  for(const button of document.querySelectorAll('[data-mode]')){
    const name=button.dataset.mode
    button.onclick=()=>{
      if(name===auto||(!demo&&name===liveMode())){clearAuto();return}
      if(!actionAllowed()||gesture||auto||(!demo&&liveMode()))return
      auto=name;turnUntil=kickAfter=0
      if(name==='scan'){startGesture(name);return}
      if(demo){
        if(name==='soccer')window.practice.action('ball')
        if(name==='laser'){
          const {yaw}=state.odom
          window.practice.mark({x:.45*Math.cos(yaw+.5),y:.45*Math.sin(yaw+.5)})
        }
      }else rpc(routes[name],name==='soccer'?{active:true,autonomous:true}:{active:true})
    }
  }
  $('mapToggle').onchange=()=>{
    $('mapping').hidden=!$('mapToggle').checked
    window.floorOverlay.clear()
    show('mapStatus','Waiting for map…')
    mapTime=0
    if(!demo&&!$('mapping').hidden)rpc('map.status')
  }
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
  if(auto==='scan')return zero()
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
    b.disabled=!actionAllowed()||!!gesture||!!running||now()<actionWait||(sitting&&b.dataset.skill!=='sit_toggle')
    if(b.dataset.skill==='sit_toggle')b.textContent=demo||seated!=null?(sitting?'Stand':'Sit'):'Sit / stand'
  }
  for(const b of document.querySelectorAll('[data-mode]')){
    const selected=b.dataset.mode===running
    b.setAttribute('aria-pressed',String(selected))
    b.disabled=!selected&&(!actionAllowed()||sitting||!!gesture||!!running)
  }
  const status=running==='scan'?'Head scan · Tap again or use a stick to stop':
    gesture?'Head gesture · Move a stick to cancel':demo&&running==='explore'&&(!document.hasFocus()||document.hidden)?'Explore paused · return to resume':
    demo&&running==='explore'&&state.safety?.fallen?'Recovering · Explore will resume':
    running==='laser'&&demo?'Tap the floor to move the red dot':running?(demo?'Active · ':'Onboard · ')+running+' · tap again to stop':
    demo?({fallen:'Fallen · settling',stand:'Recovering balance',walk:'Tap the duck to tip it over',sit:'Seated · tap Stand',rise:'Standing up'}[state.policy]||state.policy||'Loading policies…'):
    !session?.ready?'Connect to a robot':armed?'Tap to run · Autonomy continues without L1':'Arm drive to start a behavior'
  show('activity',now()<until?feedback:status)
  $('mapOption').hidden=!demo&&!session?.ready
  if($('mapToggle').checked&&now()>mapTime){
    mapTime=now()+(demo?200:1500)
    if(demo){
      if(simReady)drawMap(window.practice.mapGrid())
    }else if(session?.ready&&![...session.pending.values()].some(p=>p.method==='map.grid'))rpc('map.grid',{res_m:.05})
  }
}
function drawMap(grid){
  if((!demo&&!session?.ready)||!$('mapToggle').checked)return
  show('mapStatus',window.floorOverlay.set(grid,state.odom))
}
