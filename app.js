'use strict'
const $ = id => document.getElementById(id)
const show = (id,value) => $(id).textContent=value
const now = () => performance.now()
const fmt = (n,d=0) => Number.isFinite(n)?n.toFixed(d):'—'
const degrees = r => r*180/Math.PI
const zero = () => [0,0,0]
let session=null, demo=true, armed=false, command=zero(), state={}, health={}
let lastState=-Infinity,lastHealth=-Infinity,lastDepth=-Infinity
const keys=new Set()
function rows(id,entries){
  const root=$(id)
  entries.forEach(([label,value],i)=>{
    let row=root.children[i]
    if(!row){
      row=document.createElement('div')
      row.className='row'
      row.append(document.createElement('span'),document.createElement('b'))
      root.append(row)
    }
    row.firstChild.textContent=label
    row.lastChild.textContent=value
  })
}
let model=null,latest=null
function depth({rows,cols,status,distance_mm}){
  if(!cols||!rows||rows*cols!==distance_mm.length||status.length!==distance_mm.length)return
  latest={rows,cols,status,distance_mm}
  lastDepth=now()
}
function render(){
  const s=state,h=health,b=h.battery,m=s.move?.applied
  const [w,x,y,z]=s.imu?.quat||[]
  const roll=Math.atan2(2*(w*x+y*z),1-2*(x*x+y*y))
  const pitch=Math.asin(Math.max(-1,Math.min(1,2*(w*y-z*x))))
  const simulatedDepth=window.updateScene?.(s,model,now()-lastDepth<1200?latest:null,demo,command[2])
  if(simulatedDepth)depth(simulatedDepth)
  rows('imu',[['Roll / pitch',fmt(degrees(roll),1)+'° / '+fmt(degrees(pitch),1)+'°'],
    ['Gyro °/s',s.imu?.gyro.map(v=>fmt(degrees(v),1)).join('  ')||'—'],
    ['Heading',fmt(degrees(s.odom?.yaw))+'°']])
  rows('state',[['Policy',s.policy||'—'],['Loop',demo?'50 Hz policy':fmt(s.loop?.hz)+' Hz · '+(s.loop?.missed??'—')+' missed']])
  rows('power',[[fmt(b?.volts,2)+' V',fmt(b?.percent)+'%']])
  const meter=document.querySelector('meter')
  meter.value=b?.percent??0
  $('power').querySelector('b').style.color=b?.percent<=15?'#ff7166':b?.percent<=30?'#ffbf59':''
  rows('health',[['Robot',h.healthy?'Healthy':h.degraded?'Degraded':h.healthy===false?'Unhealthy':'—'],
    ['Board / motor max',fmt(h.cpu_temp_c)+' / '+fmt(h.motors?.max_c)+' °C'],
    ['Safety',flags()|| (s.safety?'Upright':'—')]])
  $('health').title=h.reason||''
  show('motion',m?(s.move.blocked?'Blocked · ':'')+'X '+fmt(m[0],2)+'  Y '+fmt(m[1],2)+' m/s  ↻ '+fmt(m[2],2)+' rad/s':'Waiting for robot state')
}
function flags(){
  return ['limp','fallen','picked_up'].filter(k=>state.safety?.[k]).join(' · ')
}
let stopped=false,mouth=0,light=false,lightHeld=false,triggerLocked=true
let simReady=false,simStopped=false
let gaze=[0,0] // pitch down, yaw left in radians
function simulate(){
  let next
  try{next=window.practice.step([...command,0,...gaze,0],document.hidden)}
  catch(e){show('note',e.message);simReady=false;state={};return}
  if(!next){simReady=false;state={};return}
  if(!simReady)show('note','MuJoCo • C toggles Follow · Reset sim returns to the start')
  simReady=true
  if(state.resets&&state.resets!==next.resets){
    // Simulation time restarts at zero. Never reuse a previous run's turn deadline.
    turnUntil=0
    if(auto!=='explore')clearAuto()
    feedbackFor(auto==='explore'?'Simulation reset · Resuming Explore':'Recovery timed out · Simulation reset')
  }
  state=next
  state.joints[9]=mouth*Math.PI/6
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
  gaze=next
  if(!demo&&active)rpc('robot.head',{neck_pitch:0,head_pitch:gaze[0],head_yaw:gaze[1],head_roll:0})
}
function beak(open){
  if(!demo&&(mouth||open))rpc('robot.mouth',{open})
  mouth=open
}
function accessories(p,b){
  const focus=document.hasFocus()&&!document.hidden
  const trigger=p?.buttons[7]
  const amount=trigger?.value??(trigger?.pressed?1:0)
  if(amount<.05)triggerLocked=false
  if(amount>=.05&&(!focus||b||(!demo&&stopped)||!(demo?simReady:ready())))triggerLocked=true
  beak(triggerLocked||amount<.05?0:Math.min(1,amount))
}
// W3C standard mapping only. Leave Steam's system, rear and pointer controls alone.
const bindings={
  0:['A · Sit / stand','[data-skill="sit_toggle"]'],
  1:['B · Stop','#stop'],
  2:['X · Nod','[data-extra="nod"]'],
  3:['Y · Shake head','[data-extra="shake"]'],
  4:['L1 · Hold to drive'],5:['R1 · Light'],
  10:['L3 · Follow','#follow'],11:['R3 · Focus','#focusView'],
  12:['↑ Camera','#image'],13:['↓ 2D map','#mapToggle'],
  14:['← ToF points','#cloud'],15:['→ Rays','#rays']
}
const mapped=Object.keys(bindings).map(Number)
for(const i of mapped){
  const badge=document.createElement('span')
  badge.id='btn'+i
  badge.textContent=bindings[i][0]
  $('padButtons').append(badge)
}
let previousButtons=new Set()
function pollButtons(){
  const p=pad()
  const down=new Set(mapped.filter(i=>p?.buttons[i]?.pressed))
  const blocked=controller.blocked(p)
  if(down.has(1)){
    if(!previousButtons.has(1)&&!$('tester').open)$('stop').click()
  }else if(!blocked&&p){
    for(const i of down){
      if(previousButtons.has(i)||i===4)continue
      if(i===5){toggleLight();continue}
      if(i<4){
        if(!demo&&(!armed||!down.has(4))){feedbackFor('Arm and hold L1 for skills');continue}
        if(p.axes.slice(0,4).some(v=>Math.abs(v)>controller.zone())||command.some(Boolean)){
          feedbackFor('Release sticks and stop walking first');continue
        }
      }
      const target=document.querySelector(bindings[i][1])
      if(!target||target.disabled||(i===13&&$('mapOption').hidden)){
        feedbackFor('Action unavailable');continue
      }
      target.click()
    }
  }
  previousButtons=down
  lightHeld=down.has(5)
  requestAnimationFrame(pollButtons)
}
function stop(reason,explicit=false){
  if(explicit)controller.lock()
  cancelGesture()
  if(explicit||auto)clearAuto()
  if(explicit&&demo&&['kick_left','kick_right','ground_pick','roulade'].includes(state.policy))window.practice.action('stop')
  if(explicit)stopped=true
  triggerLocked=true
  beak(0)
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
  resetActions()
  window.practice.restart()
  window.resetChase()
  simReady=false
  simStopped=true
  command=zero()
  if(demo)show('note','Loading MuJoCo and walking policy…')
  show('demo',demo?'Reset sim':'Simulate')
  $('enable').hidden=demo
  state={};health={};model=latest=null;rotate({})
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
    if(armed&&state.safety?.fallen)stop('Fall detected • Drive disarmed · Robot handles recovery')
    return
  }
  if(method==='tof.frame'){depth(params);return}
  if(method==='media.video'){rotate(params);return}
  const request=s.pending.get(id)
  if(!request)return
  s.pending.delete(id)
  const name=request.method
  if(error||result?.accepted===false){
    const why=name+' • '+(error?.message||result?.reason||'refused')
    if(Object.values(routes).includes(name)){auto='';feedbackFor(why)}
    else if(name.startsWith('map.')){window.floorOverlay.clear();show('mapStatus',why)}
    else if(name==='tof.stream')feedbackFor(why)
    else if(name==='robot.move'||name==='robot.head')stop(why)
    else show('note',why)
    return
  }
  if(name==='robot.skills'){
    const list=[...new Set([...(result.built_in||[]),...(result.skills||[]).map(skill=>skill.name)])]
    installSkills(list)
  }
  if(name==='map.grid')drawMap(result)
  if(name==='map.status'&&result.unavailable)show('mapStatus',result.unavailable)
  if(name==='robot.do'){feedbackFor('Skill accepted');rpc('robot.policies')}
  if(name==='robot.policies')seated=result.sitting??null
  if(name==='robot.model')model=result
  if(name==='robot.health'){health=result;lastHealth=now()}
  if(name==='tof.stream'&&result.unavailable)feedbackFor(result.unavailable)
  if(name==='media.video')rotate(result)
  if(name==='robot.enable')show('note',result.reason||'Enable acknowledged')
}
$('connect').onclick=()=>{
  if(session)return reset('Disconnected')
  const host=$('host').value.trim()
  if(!/^[a-z0-9._-]+$/i.test(host))return show('note','Enter a LAN hostname or IPv4 address')
  reset('Connecting to '+host)
  let ws
  try{ws=new WebSocket('ws://'+host+':8443')}catch(e){return reset(e.message)}
  const s=session={ws,id:0,pending:new Map(),started:now()}
  $('host').disabled=true
  show('connect','Disconnect');show('status','LINKING')
  const fail=reason=>{if(session===s)reset(reason)}
  const send=data=>{if(session===s)ws.send(JSON.stringify(data))}
  ws.onclose=()=>fail('Signalling closed • Check LAN address and mediad')
  let queue=Promise.resolve()
  ws.onmessage=e=>{
    queue=queue.then(async()=>{
      if(session!==s)return
      const msg=JSON.parse(e.data)
      if(msg.type==='welcome')send({type:'list'})
      if(msg.type==='list'){
        if(msg.producers?.length!==1)return fail('Expected one camera producer')
        send({type:'startSession',peerId:msg.producers[0].id})
      }
      if(['error','sessionRejected','endSession'].includes(msg.type))return fail(msg.reason||msg.details||msg.type)
      if(msg.type==='sessionStarted'){
        const pc=s.pc=new RTCPeerConnection()
        s.sid=msg.sessionId
        pc.onicecandidate=({candidate})=>{
          if(candidate)send({type:'peer',sessionId:s.sid,ice:{candidate:candidate.candidate,sdpMLineIndex:candidate.sdpMLineIndex}})
        }
        pc.onconnectionstatechange=()=>{if(['disconnected','failed'].includes(pc.connectionState))fail('WebRTC lost')}
        pc.ontrack=({track})=>{
          if(session===s&&track.kind==='video')$('video').srcObject=new MediaStream([track])
        }
        pc.ondatachannel=({channel})=>{
          if(session!==s)return
          s.dc=channel
          channel.onclose=()=>fail('Control channel closed')
          channel.onmessage=event=>{
            if(session!==s)return
            try{receive(s,JSON.parse(event.data))}catch{fail('Invalid telemetry')}
          }
          function start(){
            if(session!==s||s.ready)return
            s.ready=true;show('status','LIVE');show('note','Connected • Drive disarmed')
            rpc('robot.subscribe',{hz:10});rpc('robot.model');rpc('robot.skills');rpc('robot.policies');rpc('tof.stream');rpc('media.video');rpc('robot.health')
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
$('demo').onclick=()=>reset('Loading MuJoCo…',true)
$('enable').onclick=()=>{
  stop()
  if(confirm('Enable the robot? The robot may move. Ensure clear space and secure footing.'))rpc('robot.enable',{on:true})
}
// Only use the browser's standard layout. Raw device axis order varies.
const controller=(()=>{
  const dialog=$('tester'), select=$('device'), slider=$('zone')
  let selected=null, signature='', waiting=false, error=''
  try{slider.value=localStorage.getItem('duck.deadzone')||15}catch{}
  function zone(){return Number(slider.value)/100}
  slider.oninput=()=>{
    show('percent',slider.value+'%')
    try{localStorage.setItem('duck.deadzone',slider.value)}catch{}
  }
  slider.oninput()
  const key=p=>JSON.stringify([p.index,p.id])
  function read(){
    let pads=[]
    try{pads=Array.from(navigator.getGamepads()).filter(p=>p&&p.connected!==false);error=''}
    catch{error='Gamepad access unavailable. Try a local file or localhost in Chrome or Edge.'}
    const supported=pads.filter(p=>p.mapping==='standard')
    if(selected===null&&supported.length){
      selected=key(supported[0])
      waiting=true
      if(armed)stop('Controller connected • Re-arm drive',true)
    }
    const p=supported.find(x=>key(x)===selected)
    if(selected&&!p){
      selected=supported.length?'':null
      waiting=true
      stop('Controller disconnected • Drive stopped',true)
    }
    if(dialog.open){
      const ids=JSON.stringify(supported.map(key))
      if(ids!==signature){
        signature=ids
        select.replaceChildren(new Option('Keyboard only',''),...supported.map((x,i)=>new Option((i+1)+' · '+x.id,key(x))))
        select.value=selected||''
      }
      show('hint',error||(p?'Check both sticks and triggers. Release all controls before closing.':
        supported.length?'Select a controller above to test it.':pads.length?'Unknown layout. Use Steam Input’s Gamepad template.':
        'Move a stick here. On Deck, check Steam’s Gamepad layout and Chrome Flatpak access to /run/udev.'))
      for(let i=0;i<2;i++){
        const [x,y]=[0,1].map(j=>p?.axes[i*2+j]||0)
        $('dot'+i).style.transform='translate('+x*46+'px,'+y*46+'px)'
        show('xy'+i,[x,y].map(v=>Math.round(v*100)).join(' / '))
        const v=Math.round(100*(p?.buttons[i+6]?.value||0))
        $('bar'+i).value=v
        show('level'+i,v+'%')
      }
      for(const i of mapped)$('btn'+i).classList.toggle('on',!!p?.buttons[i]?.pressed)
    }
    if(waiting&&document.hasFocus()&&!document.hidden&&!dialog.open&&p&&!p.axes.slice(0,4).some(v=>Math.abs(v)>zone())&&
      ![...mapped,6,7].some(i=>p.buttons[i]?.pressed||p.buttons[i]?.value>.04))waiting=false
    return p
  }
  select.onchange=()=>{selected=select.value;waiting=true}
  $('pad').onclick=()=>{
    stop('Controller check • Drive stopped',true)
    waiting=true
    dialog.showModal()
  }
  dialog.onclose=()=>{keys.clear();show('note',demo?'Release controls to resume':'Drive disarmed')}
  return {read,zone,lock:()=>{waiting=true},
    blocked:p=>dialog.open||document.hidden||!document.hasFocus()||!!(waiting&&p)}
})()

const pad=()=>controller.read()

const held=k=>keys.has(k)
function input(p){
  const axis=i=>{
    const v=p?.axes[i]||0
    return Math.sign(v)*Math.max(0,Math.abs(v)-controller.zone())/(1-controller.zone())
  }
  const stick=demo||p?.buttons[4]?.pressed
  const keyboard=demo||held('shift')
  const brake=Math.min(1,Math.max(0,p?.buttons[6]?.value??0))
  const scale=drive=>drive.map(n=>n*(1-brake))
  const pitch=(stick&&axis(3))||(keyboard&&(held('k')-held('i')))||0
  const yaw=(stick&&-axis(2))||(keyboard&&(held('j')-held('l')))||0
  const head=[pitch*.55,yaw*1.1]
  if(demo){
    const down=(a,b)=>held(a)||held(b)
    const forward=down('w','arrowup')-down('s','arrowdown')||-axis(1)
    const turn=down('a','arrowleft')-down('d','arrowright')||-axis(0)
    return {drive:scale([forward*(forward>0 ? .25 : .20),0,turn]),head}
  }
  const drive=stick ? [-axis(1),0,-axis(0)] : keyboard ?
    [held('w')-held('s'),held('a')-held('d'),held('q')-held('e')] : zero()
  return {drive:scale(drive),head}
}
function ready(){
  return demo||session?.ready&&now()-lastState<850&&now()-lastHealth<5000&&state.safety&&!flags()&&health.healthy&&!(health.battery?.percent<=15)
}
$('arm').onclick=()=>{
  if(armed)return stop('Drive disarmed')
  if(controller.blocked(pad()))return show('note','Release controller inputs first')
  if(!ready()||held('shift')||pad()?.buttons[4]?.pressed)return show('note','Release L1 / Shift and check robot health')
  stopped=false;armed=true;show('arm','Disarm');show('note','Armed • Hold L1 or Shift to move')
}
$('stop').onclick=()=>stop(demo?'Stopped • Release controls before driving again':'Drive stopped • Disarmed',true)
addEventListener('keydown',e=>{
  if($('tester').open)return
  if(e.code==='Space'||e.key==='Escape'){
    e.preventDefault();if(!e.repeat)$('stop').click();return
  }
  if(e.target.matches('#host')||e.repeat)return
  if(e.code==='KeyC')$('follow').click()
  if(demo&&e.key.startsWith('Arrow'))e.preventDefault()
  keys.add(e.key.toLowerCase())
})
addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()))
function loseInput(){
  controller.lock()
  keys.clear()
  if(demo&&auto==='explore'){
    command=zero();aim([0,0]);beak(0)
    return
  }
  if(armed||demo||mouth)stop('Input lost • Disarmed')
}
for(const event of ['blur','pagehide','gamepaddisconnected'])addEventListener(event,loseInput)
document.onvisibilitychange=()=>{if(document.hidden)loseInput()}
setInterval(()=>{if(session?.ready){rpc('robot.health');rpc('robot.policies')}},2000)
let lastTick=now()
function tick(){
  const t=now(),device=pad(),blocked=controller.blocked(device),p=blocked?null:device
  const brake=Math.round(100*(p?.buttons[6]?.value||0))
  show('pad',blocked?'Release inputs':brake?'L2 brake '+brake+'%':p?'Controls · Gamepad':'Controls')
  const b=!!p?.buttons[1]?.pressed
  accessories(p,b)
  if(session){
    if(!session.ready&&t-session.started>15000)return reset('Connection timed out')
    for(const [id,r] of session.pending)if(t-r.time>5000)session.pending.delete(id)
    if(t-lastState>850)state={}
    if(t-lastHealth>5000)health={}
    if(session.dc?.bufferedAmount>4096)return reset('Control link congested')
  }
  if(armed&&(!ready()||b||t-lastTick>400||!document.hasFocus()))stop('Drive disarmed • Check link, focus and safety')

  lastTick=t
  $('enable').hidden=demo
  $('arm').disabled=!ready()
  $('enable').disabled=!session?.ready||armed||!state.safety||state.safety.fallen||state.safety.picked_up
  if(armed){
    const {drive,head}=input(p)
    aim(gestureAim({drive,head}))
    const v=drive.map((n,i)=>n*Number($('speed').value)*(i===2?1.5:.3))
    if(v.some(Boolean)||command.some(Boolean))move(v)
  }
  $('arm').hidden=$('speed').hidden=demo
  show('controls',demo?'Left drive · Right look · L2 brake · R2 beak · R1 light':'Hold L1 to drive · L2 brake · R2 beak · R1 light')
  if(demo){
    const {drive,head}=input(p)
    if(!b&&!brake&&!drive.some(Boolean)&&!head.some(Boolean))simStopped=false
    const active=!blocked&&simReady&&!b&&!simStopped&&document.hasFocus()&&!$('host').matches(':focus')
    if(active&&auto&&drive.some(Boolean))clearAuto()
    command=active&&state.policy==='walk'?(auto?autonomousInput():drive):zero()
    aim(active?gestureAim({drive,head}):[0,0])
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

$('focusView').onclick=()=>{
  const active=document.body.classList.toggle('focused')
  $('focusView').setAttribute('aria-pressed',String(active))
  show('focusView',active?'Panels':'Focus')
}
document.onfullscreenchange=()=>show('full',document.fullscreenElement?'Exit full':'Fullscreen')
