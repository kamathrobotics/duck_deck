// Run with Node and playwright-core, with Chrome installed.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']})
  try{
    const p=await browser.newPage({viewport:{width:1280,height:800},offline:true})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('websocket',()=>errors.push('Unexpected WebSocket'))
    await p.goto(pathToFileURL(path.join(__dirname,'index.html')).href)
    await p.waitForFunction(()=>simReady)
    assert.equal(await p.locator('#angles,#opacity').count(),0)
    // Bottom row: one line when wide, centred on top of each other when narrow.
    const size=p.viewportSize()
    await p.setViewportSize({width:400,height:800})
    await p.waitForFunction(()=>document.getElementById('row').classList.contains('stack')&&['driveMode','switches'].every(id=>{
      const b=document.getElementById(id).getBoundingClientRect();return Math.abs(b.left+b.right-innerWidth)<4}))
    await p.setViewportSize({width:1600,height:800})
    await p.waitForFunction(()=>!document.getElementById('row').className)
    await p.setViewportSize(size)
    const skills=()=>p.locator('#skills button').allTextContents()
    assert.equal(await p.evaluate(()=>scheme),'keyboard')
    assert.deepEqual(await skills(),[])
    const key=async(k,mode)=>{await p.keyboard.press(k);await p.waitForFunction(m=>state.policy===m,mode,{timeout:15000})}
    await p.waitForFunction(()=>document.getElementById('swPolicy').dataset.on==='true')
    await key('t','sit')
    await p.waitForFunction(()=>document.getElementById('hint').textContent==='Press T to stand')
    await p.waitForTimeout(600);await key('t','walk')
    await p.waitForFunction(()=>!document.getElementById('hint').textContent)
    await p.waitForTimeout(600);await key('u','kick_left');await p.waitForFunction(()=>state.policy==='walk')
    // The head's LEDs follow health and battery (78% is three greens). The camera's is on only while recording.
    await p.waitForFunction(()=>leds.join()==='green,green,green,green,green,')
    await p.click('#record');await p.waitForFunction(()=>leds[5]==='red')
    await p.click('#record');await p.waitForFunction(()=>leds[5]==='')
    // Theremin: a hand 40 cm away is half-way up, and the button puts it down again. No vet book without a robot.
    assert(await p.locator('#vetCard').isHidden())
    await p.click('#theremin');await p.waitForFunction(()=>theremin&&document.getElementById('theremin').getAttribute('aria-pressed')==='true')
    assert.equal(await p.evaluate(()=>{latest={distance_mm:[400,400],status:[5,5]};lastDepth=now();playTheremin();return thereminMouth}),.5)
    await p.click('#theremin');await p.waitForFunction(()=>!theremin&&!thereminMouth)
    await p.keyboard.down('1');await p.waitForFunction(()=>mouth===1);await p.keyboard.up('1');await p.waitForFunction(()=>!mouth)
    await p.keyboard.press('ArrowDown');await p.keyboard.down('s')
    await p.waitForFunction(()=>bodyPose[0]<0&&command.every(v=>!v));await p.keyboard.up('s')
    await p.keyboard.press('ArrowRight')
    await key('p','held');await key('p','walk')
    await key('h','held');await key('p','walk')
    await p.keyboard.press('m')
    await p.waitForFunction(()=>state.policy==='sit')
    await p.waitForTimeout(300)
    assert.equal(await p.textContent('#hint'),'','Motors off showed the sit hint')
    await p.waitForFunction(()=>state.policy==='limp',null,{timeout:15000});await key('m','held');await key('p','walk')
    // Without a controller the keyboard is used and the controller choice is greyed out.
    await p.click('#pad')
    assert(await p.isDisabled('[data-scheme-pick=deck]'))
    await p.click('#tester form button')
    await p.evaluate(()=>{
      window.firstPad={mapping:'standard',axes:[0,0,0,0],buttons:[],index:0,id:'first'}
      Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[firstPad]})
    })
    await p.waitForFunction(()=>scheme==='deck')
    await p.click('#pad')
    assert(await p.isEnabled('[data-scheme-pick=deck]'))
    assert(await p.isVisible('#btn10')&&!await p.isVisible('.for-keyboard'))
    await p.click('#tester form button')
    assert.equal(await p.locator('#focusView').count(),0)
    await p.evaluate(()=>{
      window.mockPad={mapping:'standard',axes:[0,0,0,0],buttons:[],index:0,id:'first'} // the same controller as above
      Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[mockPad]})
      mockPad.axes=[0,-1,0,0]
      controller.lock() // as on a new connection; a frame since the dialog closed may have released it
      if(!controller.blocked(pad()))throw Error('Connected with deflected sticks')
      mockPad.axes=[0,0,0,0]
    })
    await p.waitForFunction(()=>!controller.blocked(pad()))
    await p.evaluate(()=>{
      mockPad.axes=[0,0,-.8,-.65]
    })
    await p.waitForFunction(()=>gaze[0]<-.2&&gaze[1]>.5&&command.every(v=>v===0))
    await p.waitForTimeout(1000)
    console.log('Head pitch and yaw',await p.evaluate(()=>state.joints.slice(6,8)))
    await p.evaluate(()=>mockPad.axes=[-.8,-1,0,0])
    await p.waitForFunction(()=>command[0]>.2&&command[2]>.5&&command[1]===0&&gaze.every(v=>v===0))
    await p.evaluate(()=>mockPad.axes=[0,0,0,0])
    // The View and Map cards start minimized. Open View for its boxes.
    assert.deepEqual(await p.evaluate(()=>['viewCard','mapCard'].map(id=>document.getElementById(id).open)),[false,false])
    await p.click('#viewCard summary',{position:{x:30,y:8}})
    const following=()=>p.getAttribute('#follow','aria-pressed')
    // Follow starts on. Zoom and drag keep it on; only the button changes it.
    assert.equal(await following(),'true')
    await p.mouse.move(640,450)
    await p.mouse.wheel(0,-100)
    await p.mouse.down()
    await p.mouse.move(730,480)
    await p.mouse.up()
    assert.equal(await following(),'true')
    await p.click('#follow')
    assert.equal(await following(),'false')
    await p.click('#follow')
    assert.equal(await following(),'true')
    // A sideways drag holds, then glides back to the duck.
    await p.mouse.move(640,450);await p.mouse.down({button:'right'});await p.mouse.move(840,450,{steps:5});await p.mouse.up({button:'right'})
    await p.waitForTimeout(500)
    assert.ok(await p.evaluate(()=>window.viewDrift())>.1,'3D view did not stay panned')
    await p.waitForFunction(()=>window.viewDrift()<.05,null,{timeout:20000})
    // With Follow off the view stays. Follow on brings it back.
    await p.click('#follow')
    await p.mouse.move(640,450);await p.mouse.down({button:'right'});await p.mouse.move(840,450,{steps:5});await p.mouse.up({button:'right'})
    await p.waitForTimeout(3000)
    assert.ok(await p.evaluate(()=>window.viewDrift())>.1,'3D view glided back with Follow off')
    await p.click('#follow')
    await p.waitForFunction(()=>window.viewDrift()<.05,null,{timeout:20000})
    // The Map card has the same controls: a right-drag moves it, and it glides back.
    await p.click('#mapCard summary')
    const map=await p.locator('#map3d').boundingBox(),mx=map.x+map.width/2,my=map.y+map.height/2
    await p.waitForTimeout(500)
    await p.mouse.move(mx,my);await p.mouse.down({button:'right'});await p.mouse.move(mx+80,my,{steps:5});await p.mouse.up({button:'right'})
    await p.waitForFunction(()=>window.mapDrift()>.1,null,{timeout:5000})
    await p.waitForFunction(()=>window.mapDrift()<.05,null,{timeout:20000})
    // Each of the two cards can fill the space between the top and bottom bars, and come back.
    for(const id of ['pip','mapCard']){
      await p.click('#'+id+' .max')
      await p.waitForFunction(id=>{
        const box=e=>e.getBoundingClientRect(),card=box(document.getElementById(id))
        const head=box(document.querySelector('header')),foot=box(document.querySelector('footer'))
        return card.top>=head.bottom&&card.top-head.bottom<20&&card.bottom<=foot.top&&foot.top-card.bottom<20
          &&box(document.querySelector('#'+id+' canvas:not([hidden])')).height>card.height*.8&&!document.fullscreenElement},id)
      await p.click('#'+id+' summary',{position:{x:10,y:10}})
      assert.ok(await p.evaluate(id=>document.getElementById(id).open,id),'Large card closed')
      if(id==='pip')await p.click('#pip .max');else await p.keyboard.press('Escape')
      await p.waitForFunction(id=>!document.getElementById(id).classList.contains('big'),id)
    }
    await p.click('#mapCard summary')
    // Top view can be turned by hand. Follow stays on.
    await p.click('#top')
    assert.equal(await p.getAttribute('#top','aria-label'),'3D view')
    await p.mouse.move(640,450);await p.mouse.down();await p.mouse.move(730,480);await p.mouse.up()
    assert.equal(await following(),'true')
    await p.waitForTimeout(2000)
    await p.screenshot({path:'top.png'})
    await p.click('#top')
    assert.equal(await p.getAttribute('#top','aria-label'),'Top view')
    // The View icons stay and work when the card is minimized.
    await p.click('#viewCard summary',{position:{x:30,y:8}})
    assert.equal(await p.isVisible('#follow'),true)
    await p.click('#follow')
    assert.equal(await following(),'false')
    await p.click('#follow')
    await p.click('#viewCard summary',{position:{x:30,y:8}})
    // Look at: a tap on the right of the camera turns the head right, and it stays there.
    // An emote moves the head and ends by itself.
    await p.click('[data-emote=curious]')
    await p.waitForFunction(()=>gesture==='curious'&&gaze.some(v=>Math.abs(v)>.1))
    await p.waitForFunction(()=>!gesture&&gaze.every(v=>v===0),null,{timeout:30000})
    // A picture and a video download from the camera card. Minimizing it saves the recording.
    const taken=async act=>(await Promise.all([p.waitForEvent('download'),act()]))[0]
    assert.match((await taken(()=>p.click('#snap'))).suggestedFilename(),/photo.*\.png$/)
    await p.click('#record')
    await p.waitForFunction(()=>document.querySelector('#recTime').textContent==='00:01')
    assert.equal(await p.isVisible('#pip .badge'),true)
    // The icons stay on a minimized card. It keeps recording, and takes pictures.
    await p.click('#pip summary',{position:{x:30,y:8}})
    assert.equal(await p.isVisible('#arena'),false)
    assert.equal(await p.getAttribute('#record','aria-pressed'),'true')
    await p.waitForFunction(()=>document.querySelector('#recTime').textContent==='00:02')
    const video=await taken(()=>p.click('#record'))
    assert.match(video.suggestedFilename(),/video.*\.(mp4|webm)$/)
    assert(require('fs').statSync(await video.path()).size>1000,'Empty video')
    assert.match((await taken(()=>p.click('#snap'))).suggestedFilename(),/photo.*\.png$/)
    await p.click('#pip summary',{position:{x:30,y:8}})
    // The camera card minimizes, and Look at opens it again.
    await p.click('#pip summary')
    assert.equal(await p.isVisible('#arena'),false)
    await p.click('#look')
    assert.equal(await p.isVisible('#arena'),true)
    const view=await p.locator('#arena').boundingBox()
    await p.mouse.click(view.x+view.width*.9,view.y+view.height/2)
    // The marker starts where you clicked.
    await p.waitForFunction(([x,y])=>{const m=document.getElementById('aim').getBoundingClientRect()
      return Math.hypot(m.x+m.width/2-x,m.y+m.height/2-y)<8},[view.x+view.width*.9,view.y+view.height/2],{timeout:3000,polling:'raf'})
    await p.waitForFunction(()=>gaze[1]<-.2&&command.every(v=>v===0))
    // A marker stays on the tapped thing and moves to the middle as the head turns to it.
    await p.waitForFunction(()=>{const a=document.getElementById('aim'),m=a.getBoundingClientRect(),v=document.getElementById('arena').getBoundingClientRect()
      return !a.hidden&&Math.abs((m.x+m.width/2-v.x)/v.width-.5)<.2},null,{timeout:15000})
    await p.click('#look')
    await p.waitForFunction(()=>gaze.every(v=>v===0))
    await p.waitForTimeout(600)
    await p.screenshot({path:'chase.png'})
    const initial=await p.evaluate(()=>latest.distance_mm)
    await p.keyboard.down('w')
    await p.waitForFunction(()=>state.odom.position[0]>.12,null,{timeout:15000})
    await p.keyboard.up('w')
    assert.notDeepEqual(await p.evaluate(()=>latest.distance_mm),initial)
    const start=await p.evaluate(()=>state.odom.yaw)
    await p.keyboard.press('ArrowLeft') // Drive mode: LJoy strafes, RJoy turns
    await p.keyboard.down('a')
    await p.waitForFunction(()=>command[1]>0&&command[2]===0)
    // The duck must really move left, not only receive the command.
    const from=await p.evaluate(()=>({p:state.odom.position.slice(),yaw:state.odom.yaw}))
    await p.waitForFunction(f=>(state.odom.position[1]-f.p[1])*Math.cos(f.yaw)-(state.odom.position[0]-f.p[0])*Math.sin(f.yaw)>.05,from,{timeout:15000})
    await p.keyboard.up('a')
    await p.keyboard.down('j')
    await p.waitForFunction(a=>state.odom.yaw>a+.24,start,{timeout:10000})
    await p.keyboard.press('Space')
    await p.keyboard.up('j')
    await p.keyboard.press('ArrowRight')
    assert(await p.evaluate(()=>command.every(x=>x===0)))
    await p.evaluate(()=>{autod.forget();reset('Loading simulation…',true)}) // start from the middle again
    await p.waitForFunction(()=>simReady&&Math.abs(state.odom.position[0])<.04)
    await p.waitForTimeout(300)
    const run=await p.evaluate(()=>state.resets)
    await p.mouse.click(640,394)
    await p.waitForFunction(()=>state.safety.fallen)
    await p.waitForFunction(()=>state.policy==='walk'&&state.odom.position[2]>.1)
    assert.equal(await p.evaluate(()=>state.resets),run)
    await p.evaluate(()=>mockPad.buttons[0]={pressed:true})
    await p.waitForFunction(()=>previousButtons.has(0))
    await p.evaluate(()=>mockPad.buttons=[])
    await p.waitForFunction(()=>state.policy==='sit'&&state.odom.position[2]<.08)
    await p.evaluate(()=>mockPad.buttons[0]={pressed:true})
    await p.waitForFunction(()=>previousButtons.has(0))
    await p.evaluate(()=>mockPad.buttons=[])
    await p.waitForFunction(()=>state.policy==='walk')
    assert.equal(await p.locator('#depthMap').count(),0)
    assert.equal(await p.locator('[data-mode=scan]').count(),0)
    // Mapping is on from the start, with the 2D map in the 3D view and the 3D map off.
    const boxes=()=>p.evaluate(()=>['floorView','solidView'].map(id=>document.getElementById(id).checked))
    assert.equal(await p.getAttribute('#mapToggle','aria-pressed'),'true')
    assert.deepEqual(await boxes(),[true,false])
    await p.waitForFunction(()=>voxels.count>20,null,{timeout:15000})
    await p.click('#mapToggle')
    await p.evaluate(()=>{voxels.clear();floorOverlay.forget()})
    // The browser's copy of the robot's map: placed by odometry and tags, and kept when the robot starts a new map.
    assert.deepEqual(await p.evaluate(()=>{
      const one=(value,x,y)=>({width:1,height:1,cells:value,res_m:.05,origin:[x,y],pose:{x:0,y:0,yaw:0}})
      const at=g=>[...g.cells].flatMap((c,i)=>c==='?'?[]:[[c,Math.round((g.origin[0]+(i%g.width)*g.res_m)*100),Math.round((g.origin[1]+Math.floor(i/g.width)*g.res_m)*100)]])
      const first=at(floorOverlay.keep(one('#',.5,0),[0,0,0],[1,0,0])) // the tags say: 1 m further
      const reset=at(floorOverlay.keep(one('.',0,0),[0,0,0],[0,0,0])) // a new robot map elsewhere
      const lost=at(floorOverlay.keep({...one('#',0,0),pose:null},[0,0,0],[0,0,0]))
      // The map made from the depth readings wins over the robot's map, and adds to it.
      const depth=at(floorOverlay.keep({},null,null,{width:2,height:1,cells:'#.',res_m:.05,origin:[0,0]}))
      floorOverlay.forget()
      return {first,reset,lost,depth}
    }),{first:[['#',150,0]],reset:[['.',0,0],['#',150,0]],lost:[['.',0,0],['#',150,0]],depth:[['#',0,0],['.',5,0],['#',150,0]]})
    await p.waitForTimeout(300)
    assert(await p.evaluate(()=>!window.scanOverlay))
    // The map icons show on the minimized card, greyed out with no map. A click does nothing.
    for(const id of ['#savePly','#savePng','#mapCard .max']){
      assert.equal(await p.isVisible(id),true)
      assert.equal(await p.isEnabled(id),false)
      await p.click(id,{force:true})
    }
    assert.equal(await p.evaluate(()=>document.getElementById('mapCard').open),false)
    await p.click('#mapToggle')
    // The robot's mapper keeps a scan when the duck has stood still for a while.
    await p.waitForFunction(()=>['#','.','?'].every(cell=>autod.mapGrid().cells.includes(cell)),null,{timeout:60000})
    // The 3D map has coloured blocks, and a fall adds nothing and removes nothing.
    await p.waitForFunction(()=>voxels.count>20,null,{timeout:15000})
    const blocks=await p.evaluate(()=>{window.simTap(null);return voxels.count})
    await p.waitForFunction(()=>state.safety.fallen,null,{timeout:15000})
    const fallen=await p.evaluate(()=>voxels.count)
    await p.waitForTimeout(500)
    assert.equal(await p.evaluate(()=>voxels.count),fallen,'Mapped while fallen')
    assert(fallen>=blocks*.7,'A fall erased blocks')
    await p.waitForFunction(()=>state.policy==='walk'&&!state.safety.fallen,null,{timeout:40000})
    assert(await p.evaluate(n=>voxels.count>=n*.7,fallen),'Recovery erased blocks')
    // Switching Mapping leaves the View switches alone.
    await p.click('#mapToggle');await p.click('#mapToggle')
    assert.deepEqual(await boxes(),[true,false])
    // Camera and Frustum start off. Each dependent box is greyed out without its parent.
    for(const id of ['#camView','#frustum'])assert.equal(await p.isChecked(id),false)
    assert.equal(await p.isDisabled('#frustum'),true)
    await p.check('#camView')
    await p.check('#frustum')
    await p.uncheck('#camView')
    await p.waitForFunction(()=>document.querySelector('#frustum').disabled&&document.querySelector('#frustum').checked)
    await p.uncheck('#cloud')
    await p.waitForFunction(()=>document.querySelector('#rays').disabled)
    await p.check('#cloud')
    await p.check('#camView')
    await p.waitForTimeout(500)
    // Recording with the camera in the 3D view, for the screenshot.
    await p.click('#record')
    await p.waitForTimeout(700)
    await p.screenshot({path:'camera3d.png'})
    await Promise.all([p.waitForEvent('download'),p.click('#record')])
    await p.uncheck('#camView')
    // Mapping opened the Map card, and it stays open. The floor is in the 3D map.
    assert.equal(await p.evaluate(()=>document.getElementById('mapCard').open),true)
    assert(await p.evaluate(()=>voxels.ply().split('\n').some(row=>row.split(' ')[2]==='0.000')),'No floor blocks')
    // Both maps download.
    assert.equal(await p.textContent('#mapBadge'),'Mapping')
    assert.equal(await p.isVisible('#mapBadge'),true)
    assert.equal(await p.isEnabled('#savePng'),true)
    for(const [button,type] of [['#savePly',/\.ply$/],['#savePng',/\.zip$/]]){
      const [file]=await Promise.all([p.waitForEvent('download'),p.click(button)])
      assert.match(file.suggestedFilename(),type)
      if(button!=='#savePng')continue
      // The floor map zip holds a ROS 2 map and a picture.
      const unzip=(...a)=>require('child_process').execFileSync('unzip',[...a],{encoding:'latin1'})
      const zip=await file.path(),names=unzip('-Z1',zip).trim().split('\n')
      assert.deepEqual(names.map(n=>n.split('.').pop()).sort(),['pgm','png','yaml'])
      const yaml=unzip('-p',zip,'*.yaml'),pgm=unzip('-p',zip,'*.pgm')
      assert(yaml.includes('image: '+names.find(n=>n.endsWith('.pgm')))&&/origin: \[-?[\d.e-]+, -?[\d.e-]+, 0\]/.test(yaml),yaml)
      const [head,w,h]=/^P5\n(\d+) (\d+)\n255\n/.exec(pgm)
      assert.equal(pgm.length-head.length,w*h)
      assert([0,254,205].every(v=>pgm.slice(head.length).includes(String.fromCharCode(v))),'Missing a cell type')
    }
    assert(await p.evaluate(()=>voxels.ply().split('\n').length>voxels.count+10))
    // A failed recovery resets the simulator: the app only sees the reset count go up.
    await p.evaluate(()=>{
      const real=practice.step
      window.beforeReset=voxels.count
      practice.step=(...args)=>{const s=real(...args);return s&&{...s,resets:s.resets+1}}
    })
    await p.waitForTimeout(600)
    assert(await p.evaluate(()=>voxels.count>=beforeReset*.7),'A failed recovery erased blocks')
    // A robot: wait for its mapper, and stay paused after a fall until it knows its place.
    assert.deepEqual(await p.evaluate(()=>{
      const odom={position:[0,0,0],yaw:0},seen=[]
      const real=window.voxels;real.use('robot')
      seen.push(real.ready({}))
      real.anchor({x:1,y:0,yaw:0},odom);seen.push(real.ready({}))
      seen.push(real.ready({fallen:true}),real.ready({}))
      real.status({state:{lost:"carried"}});seen.push(real.ready({}))
      real.status({state:{}});seen.push(real.ready({}))
      real.use('sim')
      return seen
    }),[false,true,false,false,false,true])
    // A block that the sensor sees through goes away.
    assert.deepEqual(await p.evaluate(()=>{
      const odom={position:[0,0,0],yaw:0},seen=[]
      const point=x=>({x,y:0,z:.2,distanceTo(v){return Math.hypot(v.x-x,v.y,v.z-.2)}})
      const origin=point(0)
      voxels.use('carve')
      voxels.add(origin,[point(1)],[null],odom);seen.push(voxels.count)
      for(let i=0;i<3;i++)voxels.add(origin,[point(2)],[null],odom)
      seen.push(voxels.count)
      // A mapper that appears later takes the blocks into its frame.
      voxels.anchor({x:5,y:0,yaw:0},odom)
      seen.push(voxels.count,voxels.where(odom).x)
      voxels.use('sim')
      return seen
    }),[1,1,1,5])
    await p.click('#mapToggle')
    // Idle life starts by itself, leaves the legs alone, and any action or teleop ends it.
    // The head is `robotd`'s look-around, so read the joints: the page sends no gaze of its own.
    await p.waitForFunction(()=>[6,7,8].some(i=>Math.abs(state.joints[i])>.06)&&!command.some(Boolean),null,{timeout:30000})
    await p.waitForFunction(()=>idleEmote&&gesture,null,{timeout:30000})
    assert.equal(await p.isEnabled('[data-emote=sad]'),true)
    assert.equal(await p.locator('#activity,#mapStatus').count(),0)
    await p.click('[data-emote=sad]')
    await p.waitForFunction(()=>gesture==='sad'&&!idleEmote)
    await p.waitForFunction(()=>idleEmote&&gesture,null,{timeout:40000})
    await p.keyboard.down('KeyW')
    await p.waitForFunction(()=>!gesture&&command.some(Boolean))
    await p.keyboard.up('KeyW')
    await p.click('[data-mode=explore]')
    assert.equal(await p.getAttribute('#mapToggle','aria-pressed'),'true')
    await p.click('[data-mode=explore]')
    assert.equal(await p.getAttribute('#mapToggle','aria-pressed'),'true')
    await p.click('[data-mode=explore]')
    await p.evaluate(()=>{
      dispatchEvent(new Event('blur'))
      if(auto!=='explore')throw Error('Focus lost Explore selection')
      // Reproduce the worker's recovery timeout resetting the simulation clock.
      const original=practice.step
      kickAfter=999
      practice.step=()=>({...state,t:0,resets:state.resets+1})
      try{simulate()}finally{practice.step=original}
      if(auto!=='explore'||kickAfter!==0)throw Error('Explore did not resume after reset')
    })
    // The robot's brain: it says what it is doing, and sooner or later walks, focus or not.
    await p.waitForFunction(()=>auto==='explore'&&$('note').textContent.startsWith('Explore · ')&&command.some(Boolean),null,{timeout:90000})
    await p.evaluate(()=>stop('Test',true))
    assert(await p.evaluate(()=>auto===''&&command.every(v=>v===0)))
    await p.waitForFunction(()=>!triggerLocked)
    await p.evaluate(()=>mockPad.buttons[7]={value:.6})
    await p.waitForFunction(()=>mouth===.6&&voices[1])
    await p.waitForFunction(()=>state.joints?.[9]>.3)
    await p.evaluate(()=>{mockPad.buttons=[]})
    await p.waitForFunction(()=>mouth===0&&!voices[1])
    async function tapButton(i){
      await p.evaluate(i=>mockPad.buttons[i]={pressed:true},i)
      await p.waitForFunction(i=>previousButtons.has(i),i)
      await p.evaluate(()=>mockPad.buttons=[])
      await p.waitForFunction(()=>!previousButtons.size)
    }
    for(const i of [12,13,14,15]){
      await tapButton(i)
      await p.waitForSelector('#driveMode [data-pad="'+i+'"][aria-current]')
    }
    for(const [k,i] of [['ArrowUp',12],['ArrowDown',13],['ArrowLeft',14],['ArrowRight',15]]){
      await p.keyboard.press(k)
      await p.waitForSelector('#driveMode [data-pad="'+i+'"][aria-current]')
    }
    // A mode chosen during Explore waits until Explore ends.
    await p.click('[data-mode=explore]')
    await tapButton(12)
    await p.waitForSelector('#driveMode [data-pad="12"][data-next]')
    assert.equal(await p.evaluate(()=>stickMode),15)
    await p.evaluate(()=>stop('Test',true))
    await p.waitForFunction(()=>stickMode===12&&!document.querySelector('#driveMode [data-next]'))
    await tapButton(15)
    // A held button counts down. Releasing Select early changes nothing.
    await p.waitForFunction(()=>!controller.blocked(mockPad))
    await p.evaluate(()=>mockPad.buttons[8]={pressed:true})
    await p.waitForFunction(()=>/^Hold L5 \d\.\d s: Motors off$/.test(document.getElementById('hint').textContent))
    await p.evaluate(()=>mockPad.buttons=[])
    await p.waitForFunction(()=>!document.getElementById('hint').textContent&&document.getElementById('swMotors').title==='Motors on')
    await p.click('#pad')
    // A pad that drops out and returns beside another one is selected again.
    await p.evaluate(async()=>{
      const first=mockPad,other={...first,index:1,id:'other',axes:[0,0,0,0],buttons:[]}
      const frames=()=>new Promise(r=>setTimeout(r,200))
      const show=list=>Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>list})
      show([]);await frames()
      if(scheme!=='keyboard'||!document.querySelector('[data-scheme-pick=deck]').disabled)throw Error('No fallback to keyboard')
      show([other]);await frames()
      if(!$('device').value)throw Error('Controller not selected')
      show([first]);await frames()
      if(!$('device').value)throw Error('Replacement controller not selected')
    })
    await p.evaluate(()=>{
      mockPad.axes=[0,-1,.7,0]
      mockPad.buttons[5]={pressed:true}
      mockPad.buttons[7]={value:.65}
    })
    await p.waitForFunction(()=>$('btn5').classList.contains('on'))
    await p.click('#tester form button')
    await p.waitForTimeout(300)
    assert(await p.evaluate(()=>controller.blocked(pad())&&command.every(x=>!x)&&!mouth))
    await p.evaluate(()=>{mockPad.axes=[0,0,0,0];mockPad.buttons=[]})
    await p.waitForFunction(()=>!controller.blocked(pad()))
    assert.deepEqual(await p.locator('#skills button').allTextContents(),[])
    // Start: tap toggles the policy, a 1.5 s hold is home pose. Select: a 2 s hold toggles motors.
    const press=async(button,ms)=>{
      await p.evaluate(i=>mockPad.buttons[i]={pressed:true},button);await p.waitForTimeout(ms)
      await p.evaluate(i=>mockPad.buttons[i]={pressed:false},button)
      await p.waitForTimeout(100)
    }
    const mode=m=>p.waitForFunction(m=>state.policy===m,m,{timeout:15000})
    await press(9,150);await mode('held')
    await press(9,150);await mode('walk')
    await press(9,1700);await mode('held')
    await press(9,150);await mode('walk')
    await press(8,400);await p.waitForTimeout(300)
    assert.equal(await p.evaluate(()=>state.policy),'walk','A short Select press did something')
    await press(8,2200);await mode('limp')
    await press(8,2200);await mode('held')
    // Power off: a 5 s Select hold. The simulator ignores it and the motors stay as they are.
    await press(8,5300);await p.waitForTimeout(300)
    assert.equal(await p.evaluate(()=>state.policy),'held','A power off hold switched the motors')
    assert.deepEqual(await p.evaluate(()=>{
      const sent=[],real=[demo,session,rpc]
      demo=false;session={ready:true};rpc=m=>sent.push(m)
      runPower('off');[demo,session,rpc]=real
      return sent
    }),['robot.shutdown'])
    await press(9,150);await mode('walk')
    assert.equal(await p.locator('#modes button').count(),6)
    for(const [button,axis] of [[4,0],[5,1]]){
      await p.waitForFunction(()=>now()>=actionWait)
      await tapButton(button)
      await p.waitForFunction(i=>Math.abs(gaze[i])>.08,axis)
      await p.waitForFunction(()=>!gesture&&gaze.every(x=>!x))
    }
    await p.waitForFunction(()=>now()>=actionWait)
    await tapButton(2)
    assert(await p.evaluate(()=>light))
    // Exercise live control gating with a local capture channel.
    await p.evaluate(()=>{
      reset('test')
      autod.mapGrid=()=>{throw Error('Live mode requested a simulated map')}
      window.sent=[]
      session={ready:true,pending:new Map(),id:0,dc:{readyState:'open',send:s=>sent.push(JSON.parse(s))}}
      state={safety:{}}
      health={healthy:true}
      lastState=lastHealth=performance.now()
      setInterval(()=>{lastState=lastHealth=performance.now()},50)
      mockPad.axes=[0,0,0,0]
    })
    await p.evaluate(()=>{
      session.pending.set(99,{method:'robot.skills'})
      receive(session,{id:99,result:{built_in:['sit_toggle'],skills:[{name:'kick_left'}]}})
    })
    // A real robot's LEDs follow its replies. No video yet, so the camera LED is off.
    await p.evaluate(()=>{
      health={healthy:false,degraded:true,battery:{percent:12}}
      session.pending.set(98,{method:'robot.mode'});receive(session,{id:98,result:{mode:'walk',flashlight:true}})
      receive(session,{method:'robot.state',params:{safety:{}}})
    })
    await p.waitForFunction(()=>leds.join()==='red blink,green,red,,,'&&state.flashlight)
    await p.evaluate(()=>{health={healthy:true}})
    await p.click('#arm')
    await p.waitForFunction(()=>!controller.blocked(pad()))
    await tapButton(0)
    assert(await p.evaluate(()=>sent.some(m=>m.method==='robot.do'&&m.params.skill==='sit_toggle')))
    // Mapping is already on, so a connected robot is asked for its grid.
    await p.waitForFunction(()=>sent.some(m=>m.method==='map.grid'&&session.pending.has(m.id)))
    await p.evaluate(()=>{
      state.odom={position:[0,0,0],yaw:0}
      const {id}=sent.findLast(m=>m.method==='map.grid')
      const set=floorOverlay.set
      floorOverlay.set=(...a)=>{window.mapDrawn=true;return set(...a)}
      receive(session,{id,result:{width:2,height:1,cells:'.#',res_m:.05,origin:[0,0],pose:{x:0,y:0,yaw:0}}})
      floorOverlay.set=set
    })
    assert(await p.evaluate(()=>window.mapDrawn),'Live map was not drawn')
    for(const mode of ['laser','soccer','explore']){
      await p.click('[data-mode='+mode+']')
      await p.click('[data-mode='+mode+']')
      assert(await p.evaluate(k=>[true,false].every(v=>sent.some(m=>m.method===routes[k]&&m.params.active===v)),mode))
    }
    // The picture, the map wipe, the theremin and the vet book are the robot's own requests.
    await p.click('#theremin');await p.click('#theremin')
    p.once('dialog',d=>d.accept())
    await p.click('#mapCard summary button#newMap')
    await p.evaluate(()=>$('snap').dispatchEvent(new Event('click')))
    await p.waitForFunction(()=>['photo.take','map.wipe'].every(m=>sent.some(s=>s.method===m))&&[true,false].every(v=>sent.some(s=>s.method==='robot.theremin'&&s.params.active===v)))
    await p.click('#vetCard summary')
    await p.waitForFunction(()=>sent.some(m=>m.method==='robot.vetbook'))
    await p.evaluate(()=>receive(session,{id:sent.findLast(m=>m.method==='robot.vetbook').id,result:{life:{distance_m:12,falls:3},events:[{at:1e9,kind:'note',text:'<b>new servo</b>'}]}}))
    assert.match(await p.textContent('#vetbook'),/12 m.*<b>new servo<\/b>/)
    await p.click('#vetCard summary')
    await p.evaluate(()=>mockPad.axes=[0,0,0,0])
    await p.waitForTimeout(200)
    await p.evaluate(()=>{mockPad.buttons[7]={value:.7,pressed:true};mockPad.axes=[-.6,-1,.6,-.6]})
    await p.waitForFunction(()=>sent.some(m=>m.method==='robot.mouth'&&m.params.open===.7))
    await p.waitForFunction(()=>sent.some(m=>m.method==='robot.move'&&m.params.vx>0&&m.params.vyaw>0)&&sent.some(m=>m.method==='robot.head'&&m.params.head_yaw<0))
    await p.evaluate(()=>receive(session,{method:'robot.state',params:{safety:{fallen:true}}}))
    assert(await p.evaluate(()=>!armed&&command.every(x=>x===0)&&sent.some(m=>m.method==='robot.stop')))
    await p.evaluate(()=>{
      mockPad.buttons=[]
      receive(session,{method:'robot.state',params:{safety:{}}})
    })
    await p.waitForTimeout(250)
    await p.click('#arm')
    assert(await p.evaluate(()=>!armed),'Armed with deflected sticks')
    await p.evaluate(()=>{mockPad.axes=[0,0,0,0];sent=[]})
    await tapButton(0)
    assert(await p.evaluate(()=>!sent.some(m=>m.method==='robot.do')))
    await p.click('#arm')
    await tapButton(0)
    assert(await p.evaluate(()=>sent.filter(m=>m.method==='robot.do'&&m.params.skill==='sit_toggle').length===1))
    await p.waitForFunction(()=>now()>=actionWait)
    await tapButton(2)
    await p.evaluate(()=>stop('Test',true))
    assert(await p.evaluate(()=>!gesture&&!auto&&!armed&&sent.some(m=>m.method==='robot.flashlight')&&!sent.some(m=>m.params?.vx)))
    await p.waitForFunction(()=>!controller.blocked(pad()))
    await p.click('#arm')
    await p.evaluate(()=>mockPad.axes[1]=-1)
    await p.waitForFunction(()=>command[0]>0)
    await p.evaluate(()=>dispatchEvent(new Event('blur')))
    await p.click('#arm')
    assert(await p.evaluate(()=>!armed&&controller.blocked(pad())&&command.every(x=>!x)))
    await p.evaluate(()=>mockPad.axes[1]=0)
    await p.waitForFunction(()=>!controller.blocked(pad()))
    await p.click('#arm')
    await p.evaluate(()=>{mockPad.connected=false})
    await p.waitForFunction(()=>!armed)
    assert.deepEqual(errors,[])
    // Drag the duck: the robot's detector calls it picked up, and letting go sets it down on its feet.
    const h=await browser.newPage({viewport:{width:1280,height:800}})
    await h.goto(pathToFileURL(path.join(__dirname,'index.html')).href)
    await h.waitForFunction(()=>simReady);await h.waitForTimeout(3000)
    await h.mouse.move(640,400);await h.mouse.down()
    for(let i=1;i<=20;i++){await h.mouse.move(640+9*i,400+3*i);await h.waitForTimeout(50)}
    await h.waitForFunction(()=>state.safety.picked_up&&state.odom.position[2]>.24&&autod.lost==='carried',null,{timeout:15000})
    await h.evaluate(()=>{window.lowest=1;setInterval(()=>{const [,x,y]=state.imu.quat;lowest=Math.min(lowest,1-2*(x*x+y*y))},20)})
    await h.mouse.up()
    await h.waitForFunction(()=>!state.safety.picked_up&&state.odom.position[2]<.12,null,{timeout:15000})
    await h.waitForTimeout(1500)
    assert(await h.evaluate(()=>lowest>.9&&!state.safety.fallen),'The duck stumbled when set down')
    // A robot's map.status over time, then how many blocks are left.
    const [kept,takeover,restart]=await h.evaluate(()=>{
      const odom={position:[0,0,.1],yaw:0},say=(keyframes,lost,relocalizations=0)=>voxels.status({state:{keyframes,lost},relocalizations})
      const run=(...after)=>{
        voxels.use('check '+after);say(5);voxels.anchor({x:0,y:0,yaw:0},odom)
        voxels.add({x:0,y:0,z:.2,distanceTo:()=>0},[{x:.5,y:0,z:0}],[null],odom)
        for(const a of after)say(...a)
        return voxels.count
      }
      // Found again in the same map (joined, or a brief lift); a far island took over; a map started over.
      return [Math.min(run([5,'carried'],[14,null,1]),run([5,'bumped'],[6,null])),run([5,'carried'],[12,null]),run([1,null])]
    })
    assert(kept===1&&takeover===0&&restart===0,'Old 3D blocks kept in a new map, or lost in the same one')
    // The tags are read, and the View card's switches turn that off and take them out of the room.
    await h.waitForFunction(()=>tagMap.used,null,{timeout:60000})
    // Moved and turned, the same way on each load: every tag must be read, and put in its place.
    const read=await h.evaluate(()=>[...Array(26)].map((_,i)=>tagMap.check(i+1,state.odom.position)))
    assert.deepEqual(read.flatMap((off,i)=>off===null||off>.015?[[i+1,off]]:[]),[],'tags not read')
    const tick=(id,on)=>h.evaluate(([id,on])=>{document.getElementById(id).checked=on},[id,on])
    await tick('tagShow',false);await h.waitForTimeout(1500)
    assert.deepEqual(await h.evaluate(()=>[tagMap.used,tagMap.report().seen.length]),[false,0])
    await tick('tagShow',true)
    // Nine View switches, three in a row. The robot's own map and the duck's trail are drawn on demand.
    assert.equal(await h.locator('#viewCard .opts input').count(),9)
    await tick('robotView',true);await tick('trailView',true)
    await h.waitForFunction(()=>robotOverlay.plane.visible&&trail.browser.line.visible&&trail.duck.line.visible)
    // Each trail shows with its own map only.
    await tick('floorView',false);await h.waitForFunction(()=>!trail.browser.line.visible&&trail.duck.line.visible)
    await tick('floorView',true);await tick('robotView',false);await h.waitForFunction(()=>trail.browser.line.visible&&!trail.duck.line.visible)
    await tick('robotView',true)
    assert.deepEqual(await h.evaluate(()=>{
      const walk=p=>trail.duck.add(p)
      trail.duck.clear();[[0,0],[.05,0],[.06,0],[1,0],[1.05,0]].forEach(walk)
      return trail.duck.length
    }),2,'Trail: a short step adds a line, a tiny one or a jump does not')
    assert.equal(await h.evaluate(()=>{trail.duck.add([1.1,0],0,performance.now()+31000);return trail.duck.length}),1,'Trail: lines older than 30 seconds are erased')
    // The arrows are the two beliefs of the robot's pose: the firmware's, and that with the tags' correction.
    await h.waitForFunction(()=>{
      const [x,y,yaw]=autod.pose,[fx,fy,turn]=tagMap.fix
      const at=(a,px,py,face)=>a.visible&&Math.hypot(a.position.x-px,a.position.y-py)<.03&&Math.abs(a.rotation.z-face)<.1
      return at(trail.duck.arrow,x,y,yaw)&&at(trail.browser.arrow,fx+Math.cos(turn)*x-Math.sin(turn)*y,fy+Math.sin(turn)*x+Math.cos(turn)*y,turn+yaw)
    })
    await tick('robotView',false);await tick('trailView',false)
    // A reload maps the room afresh: nothing of the map or the tags is left.
    await h.waitForFunction(()=>autod.stops>0,null,{timeout:30000})
    await h.reload();await h.waitForFunction(()=>simReady&&autod.odom,null,{timeout:15000})
    assert.deepEqual(await h.evaluate(()=>[autod.stops,autod.lost,tagMap.report().known.length]),[0,null,0])
    console.log('Offline MuJoCo and mock controller checks passed')
  }finally{await browser.close()}
})()
