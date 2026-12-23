'use strict'
const $ = id => document.getElementById(id)
const show = (id,value) => $(id).textContent=value
const now = () => performance.now()
const fmt = (n,d=0) => Number.isFinite(n)?n.toFixed(d):'—'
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
  const simulatedDepth=window.updateScene?.(s,model,now()-lastDepth<1200?latest:null,demo,command[2])
  if(simulatedDepth)depth(simulatedDepth)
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
let stopped=false,mouth=0,light=false,triggerLocked=true
let simReady=false,simStopped=false
let gaze=[0,0,0,0],bodyPose=[0,0] // pitch, yaw, neck, roll; height and lean
function simulate(){
  let next
  try{next=window.practice.step([...command,gaze[2],gaze[0],gaze[1],gaze[3],...bodyPose],document.hidden)}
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
  gaze=[next[0],next[1],next[2]||0,next[3]||0]
  if(!demo&&active)rpc('robot.head',{neck_pitch:gaze[2],head_pitch:gaze[0],head_yaw:gaze[1],head_roll:gaze[3]})
}
function pose(next){
  const active=next.some(Boolean)||bodyPose.some(Boolean)
  bodyPose=next
  if(!demo&&active)rpc('robot.pose',{z:next[0],roll:next[1],pitch:0})
}
function beak(open){
  if(!demo&&(mouth||open))rpc('robot.mouth',{open})
  mouth=open
}
let wheee=false,chirp=false,audio
const voices=[]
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
  v.gain.gain.setTargetAtTime((i?.04:.09)*level,audio.currentTime,.02)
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
  const value=i=>Math.max(0,Math.min(1,p?.buttons[i]?.value??0))
  const l=value(6),r=value(7),amount=Math.max(l,r)
  if(amount<.05)triggerLocked=false
  else if(!document.hasFocus()||document.hidden||(!demo&&stopped)||!(demo?simReady:ready()))triggerLocked=true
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
function chooseMode(i){
  if(auto||(!demo&&liveMode()))return feedbackFor('Stop autonomy before changing mode')
  if(armed)move(zero())
  command=zero();cancelGesture();aim([0,0]);pose([0,0])
  stickMode=i
  controller.lock()
  feedbackFor(modes[i][0]+' · Release controls')
}
const mapped=[0,1,2,3,4,5,10,11,12,13,14,15]
let previousButtons=new Set()
function pollButtons(){
  const p=pad()
  const down=new Set(mapped.filter(i=>p?.buttons[i]?.pressed))
  const blocked=controller.blocked(p)
  if(!blocked&&p){
    const fresh=[...down].filter(i=>!previousButtons.has(i))
    const direction=fresh.find(i=>modes[i])
    if(direction)chooseMode(direction)
    else{
      const skill=fresh.find(i=>padSkills[i])
      if(skill!==undefined){
        if(!demo&&!armed)feedbackFor('Arm drive for skills')
        else if(p.axes.slice(0,4).some(v=>Math.abs(v)>controller.zone())||command.some(Boolean))
          feedbackFor('Center sticks and stop walking first')
        else runSkill(padSkills[skill])
      }
    }
  }
  previousButtons=down
  requestAnimationFrame(pollButtons)
}
function stop(reason,explicit=false){
  if(explicit)controller.lock()
  cancelGesture()
  if(explicit||auto)clearAuto()
  if(explicit&&demo&&['kick_left','kick_right','ground_pick','roulade'].includes(state.policy))window.practice.action('stop')
  if(explicit)stopped=true
  triggerLocked=true
  beak(0);sounds(0,0);pose([0,0])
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
    else if(name==='robot.move'||name==='robot.head'||name==='robot.pose')stop(why)
    else show('note',why)
    return
  }
  if(name==='robot.skills'){
    const list=[...new Set([...(result.built_in||[]),...(result.skills||[]).map(skill=>skill.name)])]
    installSkills(list)
  }
  if(name==='map.grid')drawMap(result)
  if(name==='map.status'&&result.unavailable&&mapping)show('mapStatus','Robot mapping is off. Press Explore, or set [map] enabled = true on the robot.')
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
  // Steam's own browser names itself. Desktop browsers on a Deck do not, so also
  // accept its 1280×800 Linux screen, or a Valve gamepad once one reports in.
  const ua=navigator.userAgent
  const onDeck=/Steam ?Deck|SteamGameOverlay|Valve Steam/i.test(ua)||
    /Linux x86_64/.test(ua)&&screen.width===1280&&screen.height===800
  let saved=null
  try{saved=localStorage.getItem('duck.scheme')}catch{}
  function setScheme(name){
    scheme=name;selected=null;signature='';waiting=true
    document.body.dataset.scheme=name
    for(const b of document.querySelectorAll('[data-scheme-pick]'))
      b.setAttribute('aria-pressed',String(b.dataset.schemePick===name))
    $('stop').textContent=name==='deck'?'■ STOP':'■ STOP · Space'
    installSkills()
  }
  for(const b of document.querySelectorAll('[data-scheme-pick]'))b.onclick=()=>{
    saved=b.dataset.schemePick
    try{localStorage.setItem('duck.scheme',saved)}catch{}
    stop('Controls changed • Drive stopped',true)
    setScheme(saved)
  }
  const key=p=>JSON.stringify([p.index,p.id])
  function read(){
    let pads=[]
    try{pads=Array.from(navigator.getGamepads()).filter(p=>p&&p.connected!==false);error=''}
    catch{error='Gamepad access unavailable. Try a local file or localhost in Chrome or Edge.'}
    const supported=pads.filter(p=>p.mapping==='standard')
    if(scheme==='keyboard'){
      if(saved||!supported.some(p=>/28de/i.test(p.id)))return
      setScheme('deck')
    }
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
        select.replaceChildren(new Option('Select a controller',''),...supported.map((x,i)=>new Option((i+1)+' · '+x.id,key(x))))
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
      ![...mapped.filter(i=>i!==2),6,7].some(i=>p.buttons[i]?.pressed||p.buttons[i]?.value>.04))waiting=false
    return p
  }
  select.onchange=()=>{selected=select.value;waiting=true}
  $('pad').onclick=()=>{
    stop('Controller check • Drive stopped',true)
    waiting=true
    dialog.showModal()
  }
  dialog.onclose=()=>{keys.clear();show('note',demo?'Release controls to resume':'Drive disarmed')}
  setScheme(saved||(onDeck?'deck':'keyboard'))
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
  const keyboard=demo||held('shift')
  const [x,y,u,v]=[0,1,2,3].map(axis)
  let drive=zero(),head=[0,0,0,0],body=[0,0]
  if(stickMode===14)drive=[-y,-x,-u]
  if(stickMode===15)drive=[-y,0,-x]
  if(stickMode===12)head=[y*.55,-x*1.1,-v*.55,u*.4]
  if(stickMode===13)body=[-y*(y>0?.025:.010),x*.2618]
  if(stickMode===13||stickMode===15)head=[v*.55,-u*1.1,0,0]
  if(keyboard){
    const down=(a,b)=>held(a)||(demo&&held(b))
    const forward=down('w','arrowup')-down('s','arrowdown')
    const horizontal=down('a','arrowleft')-down('d','arrowright')
    if(forward||horizontal||held('q')||held('e'))
      drive=[forward,horizontal,held('q')-held('e')]
    head[0]=(held('k')-held('i'))*.55||head[0]
    head[1]=(held('j')-held('l'))*1.1||head[1]
  }
  // The robot pad's full-stick values ([pad_drive] in robotd.toml).
  if(demo)drive=[drive[0]*(drive[0]>0?.4:.3),drive[1]*.3,drive[2]]
  return {drive,head,body}
}
function ready(){
  return demo||session?.ready&&now()-lastState<850&&now()-lastHealth<5000&&state.safety&&!flags()&&health.healthy&&!(health.battery?.percent<=15)
}
$('arm').onclick=()=>{
  if(armed)return stop('Drive disarmed')
  if(controller.blocked(pad()))return show('note','Release controller inputs first')
  if(!ready()||held('shift')||pad()?.axes.slice(0,4).some(v=>Math.abs(v)>controller.zone()))return show('note','Release sticks / Shift and check robot health')
  stopped=false;armed=true;show('arm','Disarm');show('note',scheme==='deck'?'Armed • Sticks drive the robot':'Armed • Hold Shift to drive')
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
    command=zero();aim([0,0]);pose([0,0]);beak(0);sounds(0,0)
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
  const [mode,left,right]=modes[stickMode]
  show('pad',blocked?'Release inputs':'Controls')
  show('leftLabel','Left · '+left)
  show('rightLabel','Right · '+right)
  for(const el of $('driveMode').children){
    if(+el.dataset.pad===stickMode)el.setAttribute('aria-current','true')
    else el.removeAttribute('aria-current')
  }
  accessories(p)
  if(session){
    if(!session.ready&&t-session.started>15000)return reset('Connection timed out')
    for(const [id,r] of session.pending)if(t-r.time>5000)session.pending.delete(id)
    if(t-lastState>850)state={}
    if(t-lastHealth>5000)health={}
    if(session.dc?.bufferedAmount>4096)return reset('Control link congested')
  }
  if(armed&&(!ready()||t-lastTick>400||!document.hasFocus()))stop('Drive disarmed • Check link, focus and safety')

  lastTick=t
  $('enable').hidden=demo
  $('arm').disabled=!ready()
  $('enable').disabled=!session?.ready||armed||!state.safety||state.safety.fallen||state.safety.picked_up
  if(armed){
    const {drive,head,body}=input(p)
    pose(body)
    aim(gestureAim({drive,head}))
    const v=drive.map((n,i)=>n*Number($('speed').value)*(i===2?1.5:.3))
    if(v.some(Boolean)||command.some(Boolean))move(v)
  }
  $('arm').hidden=$('speed').hidden=demo
  show('controls',scheme==='deck'?'L '+left+'   ·   R '+right:
    (demo?'':'Shift + ')+'W/S walk   ·   A/D strafe   ·   Q/E turn   ·   I/K J/L look')
  if(demo){
    const {drive,head,body}=input(p)
    if(!drive.some(Boolean)&&!head.some(Boolean)&&!body.some(Boolean))simStopped=false
    const active=!blocked&&simReady&&!simStopped&&document.hasFocus()&&!$('host').matches(':focus')
    if(active&&auto&&drive.some(Boolean))clearAuto()
    command=active&&state.policy==='walk'?(auto?autonomousInput():drive):zero()
    pose(active&&!auto&&state.policy==='walk'?body:[0,0])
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

document.onfullscreenchange=()=>show('full',document.fullscreenElement?'Exit full':'Fullscreen')
