'use strict'
const $ = id => document.getElementById(id)
const show = (id,value) => $(id).textContent=value
const now = () => performance.now()
const fmt = (n,d=0) => Number.isFinite(n)?n.toFixed(d):'—'
// Five columns for -0.00, so a minus sign never shifts the speed readout.
const zero = () => [0,0,0]
let session=null, demo=true, armed=false, command=zero(), state={}, health={}
let lastState=-Infinity,lastHealth=-Infinity,lastDepth=-Infinity
const keys=new Set()
let model=null,latest=null
function depth({rows,cols,status,distance_mm,t}){
  if(!cols||!rows||rows*cols!==distance_mm.length||status.length!==distance_mm.length)return
  latest={rows,cols,status,distance_mm,t}
  lastDepth=now()
}
function render(){
  const s=state,h=health,b=h.battery
  const simulatedDepth=window.updateScene?.(s,model,now()-lastDepth<1200?latest:null,demo,command[2])
  if(simulatedDepth)depth(simulatedDepth)
  // A session swaps the address box for the link status and battery.
  $('host').hidden=!!session;$('batt').hidden=!session;$('vitals').hidden=!session;$('vet').hidden=!session
  if(!session&&$('vetCard').matches(':popover-open'))$('vetCard').hidePopover()
  $('connect').dataset.link=!session?'off':session.ready?'on':'wait'
  show('power',fmt(b?.percent)+'%')
  $('batt').querySelector('u').style.width=(b?.percent||0)+'%'
  // Each part turns red when it needs action.
  // ponytail: fixed limits, the robot reports none. Raise or lower them here.
  const bad=(id,on)=>$(id).classList.toggle('bad',!!on)
  bad('batt',b?.percent<=20)
  show('healthy',h.healthy?'Healthy':h.degraded?'Degraded':h.healthy===false?'Unhealthy':'—')
  bad('healthy',h.healthy===false||h.degraded)
  show('cpuTemp',fmt(h.cpu_temp_c));bad('cpuTemp',h.cpu_temp_c>=75)
  show('motorTemp',fmt(h.motors?.max_c));bad('motorTemp',h.motors?.max_c>=60)
  show('safety',flags()||(s.safety?'Upright':'—'));bad('safety',flags())
  $('health').title='Robot · board/motor temperature · safety. '+(h.reason||'')
}
// The robot's lifetime record, as `robot.vetbook` answers it. Read only.
let vetTime=0
$('vetCard').ontoggle=()=>vetTime=0
function showVetbook(book){
  const life=book.life||{},hours=s=>((s||0)/3600).toFixed(1)+' h',day=t=>new Date(t*1000).toLocaleDateString()
  const rows=[['Opened',book.opened?day(book.opened):'—'],['Switched on',hours(life.powered_s)],['Motors on',hours(life.torqued_s)],
    ['Walking',hours(life.walking_s)],['Distance',fmt(life.distance_m)+' m'],['Falls',life.falls||0],['Pick-ups',life.pickups||0],
    ['Boots',life.boots||0],['Charges',life.charges||0],['Updates',life.updates||0],['Hottest motor',fmt(life.hottest_motor_c)+' °C'],
    ['Servos replaced',(book.motors||[]).reduce((n,m)=>n+(m.retired?.length||0),0)],
    ...(book.events||[]).slice(-5).reverse().map(e=>[day(e.at),e.text||e.kind])]
  $('vetbook').replaceChildren(...rows.flatMap(row=>row.map((text,i)=>{
    const cell=document.createElement(i?'dd':'dt');cell.textContent=text;return cell
  })))
}
function flags(){
  return Object.entries({limp:'Limp',fallen:'Fallen',picked_up:'Picked up'}).filter(([k])=>state.safety?.[k]).map(([,label])=>label).join(' · ')
}
let stopped=false,mouth=0,light=false,triggerLocked=true
let simReady=false,simStopped=false
let gaze=[0,0,0,0],bodyPose=[0,0] // pitch, yaw, neck, roll; height and lean
function simulate(){
  let next
  // Input 7-9 is the body, 10 says that something else drives the head.
  try{next=window.practice.step([...command,gaze[2],gaze[0],gaze[1],gaze[3],...bodyPose,0,auto?1:0],document.hidden)}
  catch(e){show('note',e.message);simReady=false;state={};return}
  if(!next){simReady=false;state={};return}
  if(!simReady)show('note','Sim ready')
  simReady=true
  if(state.resets&&state.resets!==next.resets){
    // Simulation time restarts at zero. Never reuse a previous run's kick deadline.
    kickAfter=0
    if(auto!=='explore')clearAuto()
  }
  state=next
  window.autod.sense(state,now()-lastDepth<1200?latest:null,command)
  state.joints[9]=Math.max(mouth,emoteMouth,thereminMouth)*Math.PI/6
  state.lamp=light
  health={healthy:true,battery:{volts:7.92,percent:78},cpu_temp_c:46,motors:{max_c:37}}
}
function rpc(method,params={}){
  const s=session
  if(s?.dc?.readyState!=='open')return
  const id=++s.id
  s.pending.set(id,{method,time:now()})
  s.dc.send(JSON.stringify({jsonrpc:'2.0',method,params,id}))
}
function move([vx,vy,vyaw]){
  command=[vx,vy,vyaw]
  rpc('robot.move',{vx,vy,vyaw})
}
function aim(next){
  const active=next.some(Boolean)||gaze.some(Boolean)
  gaze=[next[0],next[1],next[2]||0,next[3]||0]
  if(!demo&&active)rpc('robot.head',{neck_pitch:gaze[2],head_pitch:gaze[0],head_yaw:gaze[1],head_roll:gaze[3]})
}
function pose(next){
  const active=next.some(Boolean)||bodyPose.some(Boolean)
  bodyPose=next
  if(!demo&&active)rpc('robot.pose',{z:next[0],roll:next[1],pitch:next[2]||0})
}
function beak(open){
  if(!demo&&(mouth||open))rpc('robot.mouth',{open})
  mouth=open
}
let wheee=false,chirp=false,audio
const voices=[]
// The simulator keeps its own volume here. A real robot keeps its volume itself.
const savedVolume=()=>+(localStorage.getItem('duck.volume')??100)
function showVolume(v){
  $('volume').value=v
  $('vol').dataset.level=v?v<=50?1:2:0
  $('vol').title='Volume '+v+'%'
  show('volText',v+'%')
}
$('volume').oninput=()=>showVolume(+$('volume').value)
showVolume(savedVolume())
$('volume').onchange=()=>{
  const volume=+$('volume').value
  if(demo)localStorage.setItem('duck.volume',volume)
  else if(session?.ready)rpc('robot.setVolume',{volume})
}
// The browser saves its own copy of the picture. A real robot is also asked to take and keep one.
$('snap').addEventListener('click',()=>{if(!demo)rpc('photo.take')})
// Synthesized preview. Pitch and volume follow the trigger travel.
function voice(i,level){
  let v=voices[i]
  if(!level){v?.osc.stop();voices[i]=null;return}
  audio??=new AudioContext()
  if(audio.state==='suspended'&&navigator.userActivation?.hasBeenActive)audio.resume()
  if(!v){
    v=voices[i]={osc:audio.createOscillator(),gain:audio.createGain()}
    v.osc.type=i?'square':'triangle';v.gain.gain.value=0
    v.osc.connect(v.gain).connect(audio.destination);v.osc.start()
  }
  v.osc.frequency.setTargetAtTime((i?500:300)+(i?400:600)*level,audio.currentTime,.02)
  v.gain.gain.setTargetAtTime((i?.04:.09)*level*$('volume').value/100,audio.currentTime,.02)
}
function sounds(l,r){
  const left=l>=.3,right=r>=.3
  if(!demo){
    // robot.sound has no level: the robot's voice is on or off.
    if(left||wheee)rpc('robot.sound',{tag:'wheee',hold:left})
    if(right&&!chirp)rpc('robot.sound',{tag:'chirp'})
  }else if(window.AudioContext){
    voice(0,l<.05?0:l);voice(1,r<.05?0:r)
  }
  wheee=left;chirp=right
}
function accessories(p){
  const value=i=>held(i===6?'1':'2')?1:Math.max(0,Math.min(1,p?.buttons[i]?.value??0))
  const l=value(6),r=value(7),amount=Math.max(l,r)
  if(amount<.05)triggerLocked=false
  else if(!document.hasFocus()||document.hidden||(!demo&&stopped)||!(demo?simReady:ready()))triggerLocked=true
  if(amount>=.05)wake()
  beak(triggerLocked||amount<.05?0:amount)
  sounds(triggerLocked?0:l,triggerLocked?0:r)
}
const modes={
  12:['Head','Look','Neck / roll'],
  13:['Body','Height / lean','Look'],
  14:['Drive','Walk / strafe','Turn'],
  15:['Head + Drive','Walk / turn','Look']
}
let stickMode=15
let nextMode=0 // chosen during Explore, Laser or Football: it takes effect when that ends
const autonomous=()=>auto||(!demo&&liveMode())
function chooseMode(i){
  if(autonomous()){nextMode=i===stickMode?0:i;return}
  nextMode=0
  if(armed)move(zero())
  command=zero();wake();cancelGesture();aim([0,0]);pose([0,0])
  stickMode=i
  controller.lock() // held inputs act in the new mode only after a release
}
// Keyboard twins of the pad buttons that run a skill.
const skillKeys={KeyT:0,KeyG:1,KeyX:3,KeyY:4,KeyN:5,KeyU:10,KeyO:11}
function pressSkill(button,moving){
  if((demo||armed)&&!moving&&!command.some(Boolean))runSkill(padSkills[button])
}
const mapped=[0,1,2,3,4,5,8,9,10,11,12,13,14,15]
// Start: tap for policy, hold for home pose. Select: hold 2 s and release for motors,
// or keep holding to 5 s for power off.
const holdMs={9:1500,8:5000},motorsMs=2000,holds={}
function pollHolds(down,blocked){
  for(const i of [9,8]){
    if(blocked){delete holds[i];continue}
    if(!down.has(i)){
      if(i===9&&Number.isFinite(holds[i]))runPower('policy')
      if(i===8&&Number.isFinite(holds[i])&&now()-holds[i]>=motorsMs)runPower('motors')
      delete holds[i];continue
    }
    holds[i]??=now()
    const left=holdMs[i]-(now()-holds[i])
    if(left<=0){holds[i]=Infinity;runPower(i===9?'home':'off')}
  }
}
// The LEDs on the duck's head, by the robot's own rules (architecture.md §3.2, robotd/src/leds.rs). The robot does
// not report them, so they follow from what it does report. Bluetooth and SSH blue are not known.
let robotLamp=false // the flashlight, as `robot.mode` last answered
let leds=[]
let gauge=0 // 0 unknown, 1 critical, 2 low, then 3 to 5 for one to three greens
const gaugeOf=percent=>1+[5,15,40,70].filter(above=>percent>above).length
function showLeds(){
  const live=!!session?.ready&&now()-lastState<850
  const percent=health.battery?.percent
  // 3% of hysteresis on each step, as the robot has.
  if(percent===undefined)gauge=0
  else if(gauge<gaugeOf(percent-3)||gauge>gaugeOf(percent+3))gauge=gaugeOf(percent)
  const status=demo&&!simReady?'green blink'
    :health.healthy?'green':health.degraded?'red blink':health.healthy===false?'red':''
  // In the order of view.js: status, network, battery bottom to top, camera, the body's own light.
  // The firmware does not drive that last one: it is taken to be on whenever the duck has power.
  leds=[status,demo||live?'green':'',
    ['','red blink','red','green','green','green'][gauge],gauge>3?'green':'',gauge>4?'green':'',
    (demo?$('record').getAttribute('aria-pressed')==='true':live&&$('video').readyState>=2)?'red':'',demo||live?'blue':'']
  window.setLeds?.(leds)
}
// Policy, motors and power as lamps. What to press or how long to hold goes in the bottom bar.
const dpadKeys={12:'ArrowUp',13:'ArrowDown',14:'ArrowLeft',15:'ArrowRight'}
function showStatus(){
  // Start and Select read as the Deck's back buttons here: map R5 and L5 to them in Steam Input.
  const input=(button,code)=>scheme==='deck'?remap.button(button).replace(/^(Start|Select) \/ /,''):keyName(remap.key(code))
  const known=demo?simReady:!!(session?.ready&&state.safety)
  const lamp=(id,name,on)=>{
    const el=$(id)
    el.dataset.on=String(on)
    el.title=name+' '+(on===null?'unknown':on?'on':'off')
    el.setAttribute('aria-label',el.title)
  }
  const motors=known?motorsOn():null
  showLeds()
  lamp('swPolicy','Policy',known?policyOn():null)
  lamp('swMotors','Motors',motors)
  lamp('swPower','Power',demo||session?.ready?true:poweredOff?false:null)
  const held=i=>Number.isFinite(holds[i])?now()-holds[i]:null
  const seconds=ms=>(Math.max(0,ms)/1000).toFixed(1)+' s'
  const start=held(9),select=held(8),turn='Motors '+(motors?'off':'on')
  const sitting=askedSit&&(demo?state.policy==='sit':seated===true&&policyOn())
  const hint=start!==null?'Release: Policy '+(policyOn()?'off':'on')+(canPower('home')?' · '+seconds(holdMs[9]-start)+': Home':'')
    :select===null?sitting?'Press '+input(0,'KeyT')+' to stand':''
    :select<motorsMs?'Hold '+input(8)+' '+seconds(motorsMs-select)+': '+turn
    :'Release: '+turn+' · '+seconds(holdMs[8]-select)+': Power off'
  if($('hint').textContent!==hint)show('hint',hint)
  for(const el of $('driveMode').children){
    const i=+el.dataset.pad
    el.textContent=(scheme==='deck'?remap.button(i).replace('D-pad ',''):keyName(remap.key(dpadKeys[i])))+' '+modes[i][0]
    el.toggleAttribute('data-next',i===nextMode)
    if(i===stickMode)el.setAttribute('aria-current','true')
    else el.removeAttribute('aria-current')
  }
  layoutRow()
}
// The two groups share a line if they fit, else they stack. The bars can wrap on a narrow screen, so
// the row and the side panels follow their real heights.
function layoutRow(){
  const row=$('row')
  // A group's width on one line: the same whatever the layout is now, so it never flips back and forth.
  const wide=el=>[...el.children].reduce((w,k)=>w+(k.offsetWidth&&k.offsetWidth+4),-4)
  row.classList.toggle('stack',wide($('driveMode'))+wide($('switches'))+6>row.clientWidth)
  const root=document.documentElement.style,foot=document.querySelector('footer').offsetHeight
  root.setProperty('--head',document.querySelector('header').offsetHeight+'px')
  root.setProperty('--foot',foot+'px')
  root.setProperty('--stack',foot+28+row.offsetHeight+'px') // the side panels end above the row
}
addEventListener('resize',layoutRow) // before the next paint, not at the next tick
let previousButtons=new Set()
function pollButtons(){
  const p=pad()
  const down=new Set(mapped.filter(i=>p?.buttons[i]?.pressed))
  const blocked=controller.blocked(p)
  if(!blocked&&p){
    const fresh=[...down].filter(i=>!previousButtons.has(i))
    if(fresh.includes(2))flashlight()
    const direction=fresh.find(i=>modes[i])
    if(direction)chooseMode(direction)
    else{
      const skill=fresh.find(i=>padSkills[i])
      if(skill!==undefined)pressSkill(skill,p.axes.slice(0,4).some(v=>Math.abs(v)>controller.zone()))
    }
  }
  pollHolds(down,blocked||!p)
  previousButtons=down
  requestAnimationFrame(pollButtons)
}
function stop(reason,explicit=false){
  if(explicit)controller.lock()
  cancelGesture();wake()
  if(explicit||auto)clearAuto()
  if(explicit&&demo&&['kick_left','kick_right','ground_pick','roulade'].includes(state.policy))window.practice.action('stop')
  if(explicit)stopped=true
  triggerLocked=true
  beak(0);sounds(0,0);stopTheremin();pose([0,0])
  aim([0,0])
  if(demo){command=zero();simStopped=true}
  else if(armed||explicit){move(zero());rpc('robot.stop')}
  keys.clear();armed=false;show('arm','Arm drive')
  if(reason)show('note',reason)
}
function reset(reason,preview=false){
  stop(reason)
  const old=session
  session=null
  old?.pc?.close();old?.ws.close()

  stopped=false
  light=false
  demo=preview
  showVolume(savedVolume())
  resetActions()
  window.stopRecording?.()
  window.practice.restart()
  window.resetChase()
  simReady=false
  simStopped=true
  command=zero()
  if(demo)show('note','Loading…')
  
  state={};health={};model=latest=null;robotLamp=false;rotate({})
  lastDepth=lastState=lastHealth=-Infinity
  $('video').srcObject=null
  show('status',demo?'':'OFFLINE')
  show('connect','Connect')
  $('host').disabled=false
  render()
}
function rotate({rotate=0}){
  $('video').dataset.rotation=rotate
}
function receive(s,msg){
  const {method,params,id,result,error}=msg
  if(method==='robot.state'){
    state=params;lastState=now()
    state.flashlight=robotLamp
    if(armed&&state.safety?.fallen)stop('Disarmed · Robot fell')
    return
  }
  if(method==='tof.frame'){depth(params);return}
  if(method==='media.video'){rotate(params);return}
  const request=s.pending.get(id)
  if(!request)return
  s.pending.delete(id)
  const name=request.method
  if(error||result?.accepted===false){
    if(name==='robot.shutdown')poweredOff=false
    const what={'robot.move':'Drive','robot.head':'Head','robot.pose':'Body','robot.do':'Action','robot.enable':'Policy','robot.init':'Motors','robot.rest':'Motors off','robot.shutdown':'Power off','robot.autonomous':'Explore','robot.laserTrack':'Laser track','robot.soccer':'Football','tof.stream':'Depth sensor','robot.volume':'Volume','robot.setVolume':'Volume','robot.theremin':'Theremin','robot.vetbook':'Vet book','photo.take':'Robot photo','map.wipe':'Map wipe'}[name]||(name.startsWith('map.')?'Map':'Request')
    const why=what+' refused · '+(error?.message||result?.reason||'No reason given')
    if(Object.values(routes).includes(name)){auto='';show('note',why)}
    else if(name.startsWith('map.')&&name!=='map.wipe'){window.floorOverlay.clear();window.robotOverlay.clear();window.voxels.noMapService()}
    else if(name==='robot.move'||name==='robot.head'||name==='robot.pose')stop(why)
    else{if(name==='robot.theremin')theremin=false;show('note',why)}
    return
  }
  if(name==='robot.skills'){
    const list=[...new Set([...(result.built_in||[]),...(result.skills||[]).map(skill=>skill.name)])]
    installSkills(list)
  }
  if(name==='map.grid'){drawMap(result);window.voxels.anchor(result.pose,state.odom)}
  if(name==='map.status'){
    if(result.unavailable)window.voxels.noMapService()
    else window.voxels.status(result)
  }
  if(name==='robot.do')rpc('robot.policies')
  if(name==='photo.take')show('note','Photo also saved on the robot')
  if(name==='robot.vetbook')showVetbook(result)
  if(name==='robot.policies')seated=result.sitting??null
  if(name==='robot.model')model=result
  if(name==='robot.health'){health=result;lastHealth=now()}
  if(name==='robot.mode')robotLamp=!!result.flashlight
  if(name==='tof.stream'&&result.unavailable)show('note',result.unavailable)
  if(name==='media.video')rotate(result)
  if(name==='robot.volume'||name==='robot.setVolume'){
    showVolume(result.volume)
    if(result.applies===false)show('note','Volume is fixed on this robot')
  }
  if(name==='robot.enable')show('note',result.reason||'Policy updated')
}
$('connect').onclick=()=>{
  if(session){linked=false;return reset('Disconnected')} // chosen, so no warning
  const host=$('host').value.trim()
  poweredOff=false
  if(!/^[a-z0-9._-]+$/i.test(host))return show('note','Enter robot IP')
  reset('Connecting · '+host)
  let ws
  try{ws=new WebSocket('ws://'+host+':8443')}catch(e){return reset(e.message)}
  const s=session={ws,id:0,pending:new Map(),started:now()}
  $('host').disabled=true
  show('connect','Disconnect');show('status','LINKING')
  const fail=reason=>{if(session===s)reset(reason)}
  const send=data=>{if(session===s)ws.send(JSON.stringify(data))}
  ws.onclose=()=>fail('Link closed · Check IP')
  let queue=Promise.resolve()
  ws.onmessage=e=>{
    queue=queue.then(async()=>{
      if(session!==s)return
      const msg=JSON.parse(e.data)
      if(msg.type==='welcome')send({type:'list'})
      if(msg.type==='list'){
        if(msg.producers?.length!==1)return fail('No robot camera')
        send({type:'startSession',peerId:msg.producers[0].id})
      }
      if(['error','sessionRejected','endSession'].includes(msg.type))return fail(msg.reason||msg.details||msg.type)
      if(msg.type==='sessionStarted'){
        const pc=s.pc=new RTCPeerConnection()
        s.sid=msg.sessionId
        pc.onicecandidate=({candidate})=>{
          if(candidate)send({type:'peer',sessionId:s.sid,ice:{candidate:candidate.candidate,sdpMLineIndex:candidate.sdpMLineIndex}})
        }
        pc.onconnectionstatechange=()=>{if(['disconnected','failed'].includes(pc.connectionState))fail('Link lost')}
        pc.ontrack=({track})=>{
          if(session===s&&track.kind==='video')$('video').srcObject=new MediaStream([track])
        }
        pc.ondatachannel=({channel})=>{
          if(session!==s)return
          s.dc=channel
          channel.onclose=()=>fail('Link lost')
          channel.onmessage=event=>{
            if(session!==s)return
            try{receive(s,JSON.parse(event.data))}catch{fail('Bad robot data')}
          }
          function start(){
            if(session!==s||s.ready)return
            s.ready=true;show('status','LIVE');show('note','Connected · Tap Arm drive')
            rpc('robot.subscribe',{hz:10});rpc('robot.model');rpc('robot.skills');rpc('robot.policies');rpc('tof.stream');rpc('media.video');rpc('robot.health');rpc('robot.volume')
          }
          channel.onopen=start
          if(channel.readyState==='open')start()
        }
      }
      if(msg.type==='peer'){
        if(msg.sdp){
          await s.pc.setRemoteDescription(msg.sdp)
          const answer=await s.pc.createAnswer()
          await s.pc.setLocalDescription(answer)
          send({type:'peer',sessionId:s.sid,sdp:answer})
        }else if(msg.ice)await s.pc.addIceCandidate(msg.ice)
      }
    }).catch(e=>fail(e.message))
  }
}
// Only use the browser's standard layout. Raw device axis order varies.
// Remapping translates the input where it is read, so the rest of the app only sees default controls.
// As in games: a used input is refused, and an action can be left unbound to free its input.
const keyNames={'':'—',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',
  Backslash:'\\',IntlBackslash:'§',BracketLeft:'[',BracketRight:']',Backquote:'`',Minus:'-',Equal:'=',ShiftLeft:'L Shift',ShiftRight:'R Shift',
  CapsLock:'Caps',ContextMenu:'Menu'}
const keyName=c=>keyNames[c]||c.replace(/^(Key|Digit)/,'').replace(/^Numpad/,'Num ')
const remap=(()=>{
  const codes=['KeyW','KeyS','KeyA','KeyD','KeyI','KeyK','KeyJ','KeyL','KeyT','KeyG','KeyF','KeyX','KeyY','KeyN','Digit1','Digit2','KeyU','KeyO','KeyP','KeyH','KeyM','KeyZ','Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']
  const names=['A','B','X','Y','L1','R1','L2','R2','Select / L5','Start / R5','LJoy click','RJoy click','D-pad ↑','D-pad ↓','D-pad ←','D-pad →']
  // For each action: its key, button or stick. '' and -1 mean unbound.
  let keys={},pad,sticks
  const defaults=()=>{keys={};pad=[...names.keys()];sticks=[0,1]}
  const unique=a=>{const used=a.filter(x=>x!==''&&x!==-1);return new Set(used).size===used.length}
  const key=c=>keys[c]??c
  defaults()
  try{
    const s=JSON.parse(localStorage.getItem('duck.map'))
    if(unique(codes.map(c=>s.keys[c]??c)))keys=s.keys
    if(s.pad.length===16&&unique(s.pad))pad=s.pad
    if(s.sticks.length===2&&unique(s.sticks))sticks=s.sticks
    // Stop, Policy and Motors must always have an input.
    if(['Space','KeyP','KeyM'].some(c=>!key(c))||pad[8]<0||pad[9]<0)defaults()
  }catch{}
  const save=()=>{try{localStorage.setItem('duck.map',JSON.stringify({keys,pad,sticks}))}catch{}}
  return {
    key,logical:p=>codes.find(c=>key(c)===p),
    button:i=>names[pad[i]]||'—',
    stick:n=>['LJoy','RJoy'][sticks[n]]||'—',
    // The action that already has this input, or undefined.
    keyOwner:(p,except)=>codes.find(c=>!except.includes(c)&&key(c)===p),
    buttonOwner:(p,except)=>{const i=pad.indexOf(p);return i<0||i===except?undefined:i},
    stickOwner:(p,except)=>{const i=sticks.indexOf(p);return i<0||i===except?undefined:i},
    setKey(c,p){keys[c]=p;save()},
    setButton(i,p){pad[i]=p;save()},
    setStick(n,p){sticks[n]=p;save()},
    reset(){defaults();save()},
    view:p=>({index:p.index,id:p.id,mapping:p.mapping,vibrationActuator:p.vibrationActuator,
      axes:sticks.flatMap(n=>n<0?[0,0]:[p.axes[2*n],p.axes[2*n+1]]),buttons:pad.map(i=>p.buttons[i])})
  }
})()
const binder=(()=>{
  const help='Tap a box to change it'
  let pending=null
  const rows=()=>[...document.querySelectorAll('#tester [data-bind]')]
  const parts=li=>li.dataset.bind.split(' ')
  const title=li=>li.querySelector('span').textContent
  const say=text=>show('bindNote',text)
  function draw(){
    for(const li of rows()){
      const [kind,...b]=parts(li),names=kind==='keys'?b.map(c=>keyName(remap.key(c))):
        [kind==='button'?remap.button(+b[0]):remap.stick(+b[0])]
      li.querySelector('b').textContent=names.every(n=>n==='—')?'—':names.join('/')
      li.classList.toggle('binding',li===pending?.li)
    }
  }
  function cancel(text=help){pending=null;say(text);draw()}
  function ask(){
    const [kind,...b]=parts(pending.li)
    say((kind==='keys'?'Press a key'+(b.length>1?' '+(pending.keys.length+1)+'/'+b.length:''):
      kind==='button'?'Press a button':'Move a stick')+' for '+title(pending.li)+' · tap again to unbind')
  }
  // Name the action that has the input, and keep listening.
  function refuse(name,kind,owner){
    const li=rows().find(li=>{const [k,...b]=parts(li);return k===kind&&b.includes(String(owner))})
    say(name+' is already used by '+title(li||pending.li))
  }
  function unbind(){
    const [kind,...b]=parts(pending.li)
    // These stop the robot or cut its power: they can move, never be empty.
    if(['keys Space','keys KeyP','keys KeyM','button 9','button 8'].includes(pending.li.dataset.bind))
      return cancel(title(pending.li)+' cannot be unbound')
    if(kind==='keys')for(const c of b)remap.setKey(c,'')
    else kind==='button'?remap.setButton(+b[0],-1):remap.setStick(+b[0],-1)
    cancel(title(pending.li)+' is unbound')
  }
  for(const li of rows())li.onclick=()=>{
    if(pending?.li===li)return unbind()
    pending={li,keys:[],released:false};ask();draw()
  }
  $('unbind').onclick=()=>{remap.reset();cancel('Default controls restored')}
  draw()
  return {
    cancel,
    key(e){
      if(!pending||parts(pending.li)[0]!=='keys'||e.ctrlKey||e.metaKey||e.altKey)return
      e.preventDefault()
      if(e.code==='Escape')return cancel()
      if(e.code==='Backspace'||e.code==='Delete')return unbind()
      if(e.repeat||!e.code||/^(Control|Meta|Alt|Tab|F\d)/.test(e.code))return
      const b=parts(pending.li).slice(1),owner=remap.keyOwner(e.code,b)
      if(owner)return refuse(keyName(e.code),'keys',owner)
      if(pending.keys.includes(e.code))return say(keyName(e.code)+' is already used in this box')
      pending.keys.push(e.code)
      if(pending.keys.length<b.length)return ask()
      b.forEach((c,i)=>remap.setKey(c,pending.keys[i]))
      cancel()
    },
    pad(raw){
      if(!pending||!raw)return
      const [kind,n]=parts(pending.li)
      if(kind==='keys')return
      const button=raw.buttons.findIndex((x,i)=>i<16&&(x?.pressed||x?.value>.5))
      const stick=[0,2].findIndex(i=>Math.hypot(raw.axes[i]||0,raw.axes[i+1]||0)>.6)
      // Wait for a release first, so a held input is not taken.
      if(button<0&&stick<0){pending.released=true;return}
      const input=kind==='button'?button:stick
      if(!pending.released||input<0)return
      pending.released=false
      const owner=kind==='button'?remap.buttonOwner(input,+n):remap.stickOwner(input,+n)
      if(owner!==undefined)return refuse(kind==='button'?'That button':['LJoy','RJoy'][input],kind,owner)
      kind==='button'?remap.setButton(+n,input):remap.setStick(+n,input)
      cancel()
    }
  }
})()
const controller=(()=>{
  const zone=()=>.2 // stick dead zone; worn Xbox sticks rest past .1
  const dialog=$('tester'), select=$('device')
  let selected=null, signature='', waiting=false
  // Steam's own browser names itself. Desktop browsers on a Deck do not, so also
  // accept its 1280×800 Linux screen, or any standard gamepad once one reports in.
  const ua=navigator.userAgent
  const onDeck=/Steam ?Deck|SteamGameOverlay|Valve Steam/i.test(ua)||
    /Linux x86_64/.test(ua)&&screen.width===1280&&screen.height===800
  // Chosen by hand in Controls, until the page reloads. Without it: the Deck or a controller, else the keyboard.
  let picked=null
  const deckButton=document.querySelector('[data-scheme-pick=deck]')
  function setScheme(name){
    scheme=name;selected=null;signature='';waiting=true
    document.body.dataset.scheme=name
    for(const b of document.querySelectorAll('[data-scheme-pick]'))
      b.setAttribute('aria-pressed',String(b.dataset.schemePick===name))
    installSkills()
  }
  for(const b of document.querySelectorAll('[data-scheme-pick]'))b.onclick=()=>{
    picked=b.dataset.schemePick
    stop('Stopped · Controls changed',true)
    binder.cancel()
    setScheme(picked)
  }
  const key=p=>JSON.stringify([p.index,p.id])
  function read(){
    let pads=[]
    try{pads=Array.from(navigator.getGamepads()).filter(p=>p&&p.connected!==false)}catch{}
    const supported=pads.filter(p=>p.mapping==='standard')
    // A browser shows a pad only after a button press. The Deck's own controls are always there.
    const available=onDeck||supported.length>0
    deckButton.disabled=!available
    deckButton.title=available?'Game Controller':pads.length?'Unsupported controller layout':'No controller: connect one and press a button'
    const want=available?picked??'deck':'keyboard'
    if(want!==scheme){
      if(want==='keyboard'&&selected)stop('Stopped · Controller lost',true)
      setScheme(want)
    }
    if(scheme==='keyboard')return
    if(selected&&!supported.some(x=>key(x)===selected)){
      selected=null
      waiting=true
      stop('Stopped · Controller lost',true)
    }
    // Always have one selected. It still has to be released before it drives.
    if(!selected&&supported.length){
      selected=key(supported[0])
      waiting=true
      if(armed)stop('Controller found · Arm again',true)
    }
    const raw=supported.find(x=>key(x)===selected)
    if(dialog.open)binder.pad(raw)
    const p=raw&&remap.view(raw)
    if(dialog.open){
      const none=pads.length?'Unsupported layout: use Steam’s Gamepad template':'No controller: press any button'
      const ids=JSON.stringify([none,selected,supported.map(key)])
      if(ids!==signature){
        signature=ids
        select.replaceChildren(...(supported.length?supported.map((x,i)=>new Option((i+1)+' · '+x.id,key(x))):[new Option(none,'')]))
        select.value=selected||''
      }
      for(const i of mapped)$('btn'+i).classList.toggle('on',!!p?.buttons[i]?.pressed)
    }
    if(waiting&&document.hasFocus()&&!document.hidden&&!dialog.open&&p&&!p.axes.slice(0,4).some(v=>Math.abs(v)>zone())&&
      ![...mapped,6,7].some(i=>p.buttons[i]?.pressed||p.buttons[i]?.value>.04))waiting=false
    return p
  }
  select.onchange=()=>{selected=select.value;waiting=true}
  $('pad').onclick=()=>{
    stop('Stopped · Controls open',true)
    waiting=true
    dialog.showModal()
  }
  dialog.onclose=()=>{binder.cancel();keys.clear();show('note',demo?'Stopped':'Disarmed')}
  setScheme(onDeck?'deck':'keyboard')
  return {read,zone,lock:()=>{waiting=true},
    blocked:p=>dialog.open||document.hidden||!document.hasFocus()||!!(waiting&&p)}
})()

const pad=()=>controller.read()

const held=k=>keys.has(k)
// W A S D are LJoy and I J K L are RJoy: a held key is a full stick push.
const stickKeys=['a','d','w','s','j','l','i','k']
function input(p){
  const axis=i=>{
    const key=held(stickKeys[2*i+1])-held(stickKeys[2*i])
    if(key)return key
    const v=p?.axes[i]||0
    return Math.sign(v)*Math.max(0,Math.abs(v)-controller.zone())/(1-controller.zone())
  }
  const [x,y,u,v]=[0,1,2,3].map(axis)
  let drive=zero(),head=[0,0,0,0],body=[0,0]
  if(stickMode===14)drive=[-y,-x,-u]
  if(stickMode===15)drive=[-y,0,-x]
  if(stickMode===12)head=[y*.55,-x*1.1,-v*.55,u*.4]
  if(stickMode===13)body=[-y*(y>0?.025:.010),x*.2618]
  if(stickMode===13||stickMode===15)head=[v*.55,-u*1.1,0,0]
  // The robot pad's full-stick values ([pad_drive] in robotd.toml).
  if(demo)drive=[drive[0]*(drive[0]>0?.4:.3),drive[1]*.3,drive[2]]
  return {drive,head,body}
}
function ready(){
  return demo||session?.ready&&now()-lastState<850&&now()-lastHealth<5000&&state.safety&&!flags()&&health.healthy&&!(health.battery?.percent<=15)
}
$('arm').onclick=()=>{
  if(armed)return stop('Disarmed')
  if(controller.blocked(pad()))return show('note','Center sticks first')
  if(!ready()||stickKeys.some(held)||pad()?.axes.slice(0,4).some(v=>Math.abs(v)>controller.zone()))return show('note','Release controls · Check health')
  stopped=false;armed=true;show('arm','Disarm');show('note',scheme==='deck'?'Armed · Sticks drive':'Armed · Keys drive')
}
// The name held() knows a default key by.
const heldName=code=>code.replace(/^(Key|Digit)/,'').toLowerCase()
addEventListener('keydown',e=>{
  if($('tester').open)return binder.key(e)
  const code=remap.logical(e.code||e.key)
  if(code==='Space'){
    e.preventDefault();if(!e.repeat)stop(demo?'Stopped':'Stopped · Disarmed',true);return
  }
  if(!code||e.target.matches('#host,#volume')||e.ctrlKey||e.metaKey||e.altKey)return
  e.preventDefault() // a mapped key must not also click the focused button
  if(e.repeat)return
  if(code==='KeyF')return flashlight()
  const power={KeyP:'policy',KeyM:'motors',KeyH:'home',KeyZ:'off'}[code]
  if(power)return runPower(power,true)
  if(code in skillKeys)return pressSkill(skillKeys[code])
  // Arrow keys are the D-pad (Steam's browser layout sends it that way too).
  const dpad={ArrowUp:12,ArrowDown:13,ArrowLeft:14,ArrowRight:15}[code]
  if(dpad)return chooseMode(dpad)
  keys.add(heldName(code))
})
addEventListener('keyup',e=>{const code=remap.logical(e.code||e.key);if(code)keys.delete(heldName(code))})
function loseInput(event){
  controller.lock()
  keys.clear()
  if(demo&&auto==='explore'){
    beak(0);sounds(0,0)
    return
  }
  if(armed||demo||mouth)stop((demo?'Stopped':'Disarmed')+' · '+(event?.type==='gamepaddisconnected'?'Controller':'Focus')+' lost')
}
for(const event of ['blur','pagehide','gamepaddisconnected'])addEventListener(event,loseInput)
document.onvisibilitychange=()=>{if(document.hidden)loseInput()}
setInterval(()=>{if(session?.ready){rpc('robot.health');rpc('robot.mode');rpc('robot.policies')}},2000)
// Rumble once when a warning starts. The pulses tell the warnings apart: [count, milliseconds].
const pulses={fall:[1,500],collision:[1,150],battery:[2,250],link:[3,150]}
const warned={},buzzed={}
let linked=false
function warn(device){
  const live=!!session?.ready&&now()-lastState<850, percent=health.battery?.percent
  if(live)linked=true
  const on={
    fall:!!state.safety?.fallen,
    link:linked&&!live,
    battery:percent===undefined?!!warned.battery:percent<=20,
    // The robot reports no contact, so a live duck warns when driving at something within 10 cm.
    collision:demo?window.practice.bumped():command[0]>0&&now()-lastDepth<500&&
      !!latest?.distance_mm.some((mm,i)=>i<48&&i%8>=1&&i%8<=6&&mm>0&&mm<100)
  }
  for(const [kind,[count,ms]] of Object.entries(pulses)){
    if(on[kind]&&!warned[kind]&&device&&!(now()-buzzed[kind]<1000)){
      buzzed[kind]=now()
      for(let i=0;i<count;i++)setTimeout(()=>device.vibrationActuator
        ?.playEffect('dual-rumble',{duration:ms,strongMagnitude:1,weakMagnitude:1}).catch(()=>{}),i*(ms+150))
    }
    warned[kind]=on[kind]
  }
}
let lastTick=now()
// One Explore tick in the simulator: the brain's outputs, or an emote somebody asked for.
function explore(input){
  const step=window.autod.step(state,now()-lastDepth<1200?latest:null,!!gesture)
  const hands=step?.soccer
  command=state.policy!=='walk'||!step?zero():hands?autonomousInput('soccer'):step.cmd
  if(gesture){aim(gestureAim(input));return}
  // The brain's head pitch is positive up, the policy's is positive down.
  aim(step?[-step.head[1],step.head[2],step.head[0],step.head[3]]:[0,0])
  pose(step?.bodyActive?[step.body[0],step.body[2],step.body[1]]:[0,0])
  emoteMouth=step?.mouth||0
}
function tick(){
  const t=now(),device=pad(),blocked=controller.blocked(device),p=blocked?null:device
  const [mode,left,right]=modes[stickMode]
  if(nextMode&&!autonomous())chooseMode(nextMode)
  showStatus()
  accessories(p)
  playTheremin()
  if(session?.ready&&$('vetCard').matches(':popover-open')&&t>vetTime){vetTime=t+10000;rpc('robot.vetbook')}
  if(session){
    if(!session.ready&&t-session.started>15000)return reset('Connect timed out')
    for(const [id,r] of session.pending)if(t-r.time>5000)session.pending.delete(id)
    if(t-lastState>850)state={}
    if(t-lastHealth>5000)health={}
    if(session.dc?.bufferedAmount>4096)return reset('Link too slow')
  }
  warn(device) // not p: a warning must not wait for the controls to be released
  if(armed&&(!ready()||t-lastTick>400||!document.hasFocus()))stop('Disarmed · Check link and safety')

  lastTick=t
  $('arm').disabled=!ready()
  if(armed){
    const {drive,head,body}=input(p)
    pose(body)
    aim(gestureAim({drive,head,body}))
    const v=drive.map((n,i)=>n*Number($('speed').value)*(i===2?1.5:.3))
    if(v.some(Boolean)||command.some(Boolean))move(v)
  }
  $('arm').hidden=$('speed').hidden=demo
  const [lname,rname]=scheme==='deck'?[remap.stick(0)[0],remap.stick(1)[0]]:
    [['KeyW','KeyA','KeyS','KeyD'],['KeyI','KeyJ','KeyK','KeyL']].map(g=>g.map(c=>keyName(remap.key(c))).join('').replace(/^—+$/,'—'))
  show('controls',lname+' '+left+'   ·   '+rname+' '+right)
  if(demo){
    const {drive,head,body}=input(p)
    if(!drive.some(Boolean)&&!head.some(Boolean)&&!body.some(Boolean))simStopped=false
    const active=!blocked&&simReady&&!simStopped&&document.hasFocus()&&!$('host').matches(':focus')
    if(active&&auto&&drive.some(Boolean))clearAuto()
    // The brain walks on without the page's focus, as autod does on the robot.
    if(auto==='explore'&&simReady)explore({drive,head,body})
    else{
      command=active&&state.policy==='walk'?(auto?autonomousInput():drive):zero()
      pose(active&&!auto&&state.policy==='walk'?body:[0,0])
      aim(active?gestureAim({drive,head,body}):[0,0])
    }
    simulate()
  }
  render()
  updateActions()
}
$('speed').onchange=()=>$('speed').blur()
bindActions()
pollButtons()
function loop(){tick();setTimeout(loop,demo?33:100)}
loop()

$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()

document.onfullscreenchange=()=>{
  const label=document.fullscreenElement?'Exit fullscreen':'Fullscreen'
  $('full').setAttribute('aria-label',label);$('full').title=label
}
// A camera or map card fills the space between the top and bottom bars. Its title line stays.
function enlarge(card){
  for(const c of [$('pip'),$('mapCard')]){
    const on=c===card
    c.classList.toggle('big',on)
    const b=c.querySelector('.max')
    b.title=on?'Make the card small':'Make the card large'
    b.setAttribute('aria-label',b.title)
  }
}
for(const card of [$('pip'),$('mapCard')]){
  card.querySelector('.max').onclick=e=>{
    e.preventDefault();e.currentTarget.blur()
    if(card.classList.contains('big'))return enlarge(null)
    card.open=true
    enlarge(card)
  }
  card.querySelector('summary').addEventListener('click',e=>{if(card.classList.contains('big'))e.preventDefault()})
}
addEventListener('keydown',e=>{if(e.key==='Escape')enlarge(null)})
