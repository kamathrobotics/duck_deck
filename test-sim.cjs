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
    for(const id of ['jointFrames','imuFrames','jointFrames','imuFrames']){
      await p.click('#'+id)
      await p.waitForFunction(()=>{
        const joint=document.querySelector('#jointFrames').checked
        const imu=document.querySelector('#imuFrames').checked
        return document.querySelector('#axisKey').hidden===!(joint||imu)&&
          document.querySelectorAll('.imu-label:not([hidden])').length===(imu?2:0)
      },null,{timeout:3000})
    }
    const skills=()=>p.locator('#skills button').allTextContents()
    assert.equal(await p.evaluate(()=>scheme),'keyboard')
    assert.deepEqual(await skills(),['Sit / stand','Ground pick','Kick left','Kick right','Forward roll','Excited','Yes','No','Flashlight'])
    await p.click('[data-skill=sit_toggle]')
    await p.waitForFunction(()=>state.policy==='sit'&&!document.querySelector('[data-skill=sit_toggle]').disabled)
    await p.click('[data-skill=sit_toggle]')
    await p.waitForFunction(()=>state.policy==='walk')
    await p.click('#pad')
    await p.click('[data-scheme-pick=deck]')
    assert(await p.isVisible('#btn10')&&!await p.isVisible('.for-keyboard'))
    await p.click('#tester form button')
    assert.equal(await p.locator('#focusView').count(),0)
    await p.evaluate(()=>{
      window.mockPad={mapping:'standard',axes:[0,0,0,0],buttons:[]}
      Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[mockPad]})
      mockPad.axes=[0,-1,0,0]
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
    const following=()=>p.getAttribute('#follow','aria-pressed')
    assert.equal(await following(),'true')
    await p.mouse.move(640,450)
    await p.mouse.wheel(0,-100)
    assert.equal(await following(),'true')
    await p.mouse.down()
    await p.mouse.move(730,480)
    await p.mouse.up()
    assert.equal(await following(),'false')
    await p.keyboard.press('c')
    assert.equal(await p.getAttribute('#follow','aria-pressed'),'true')
    await p.waitForTimeout(600)
    await p.screenshot({path:'chase.png'})
    const initial=await p.evaluate(()=>latest.distance_mm)
    await p.keyboard.down('w')
    await p.waitForFunction(()=>state.odom.position[0]>.12,null,{timeout:15000})
    await p.keyboard.up('w')
    assert.notDeepEqual(await p.evaluate(()=>latest.distance_mm),initial)
    const start=await p.evaluate(()=>state.odom.yaw)
    await p.keyboard.down('a')
    await p.waitForFunction(()=>command[1]>0&&command[2]===0)
    // The duck must really move left, not only receive the command.
    const from=await p.evaluate(()=>({p:state.odom.position.slice(),yaw:state.odom.yaw}))
    await p.waitForFunction(f=>(state.odom.position[1]-f.p[1])*Math.cos(f.yaw)-(state.odom.position[0]-f.p[0])*Math.sin(f.yaw)>.05,from,{timeout:15000})
    await p.keyboard.up('a')
    await p.keyboard.down('q')
    await p.waitForFunction(a=>state.odom.yaw>a+.24,start,{timeout:10000})
    await p.keyboard.press('Space')
    await p.keyboard.up('q')
    assert(await p.evaluate(()=>command.every(x=>x===0)))
    await p.click('#demo')
    await p.waitForFunction(()=>simReady&&Math.abs(state.odom.position[0])<.04)
    await p.waitForTimeout(300)
    const run=await p.evaluate(()=>state.resets)
    await p.mouse.click(640,538)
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
    assert(await p.evaluate(()=>practice.mapGrid().cells.split('').every(c=>c==='?')),'Mapped before Mapping was on')
    assert(await p.evaluate(()=>!window.scanOverlay))
    await p.click('#mapToggle')
    await p.waitForFunction(()=>document.querySelector('#mapStatus').textContent.includes('Floor map'))
    assert(await p.evaluate(()=>['#','.','?'].every(cell=>practice.mapGrid().cells.includes(cell))))
    await p.click('#mapToggle')
    assert.equal(await p.textContent('#mapStatus'),'')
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
      turnUntil=999
      practice.step=()=>({...state,t:0,resets:state.resets+1})
      try{simulate()}finally{practice.step=original}
      if(auto!=='explore'||turnUntil!==0)throw Error('Explore did not resume after reset')
    })
    await p.waitForFunction(()=>auto==='explore'&&command.some(Boolean))
    await p.click('#stop')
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
    await p.click('#pad')
    // A pad that drops out and returns beside another one is selected again.
    await p.evaluate(async()=>{
      const first=mockPad,other={...first,index:1,id:'other',axes:[0,0,0,0],buttons:[]}
      const frames=()=>new Promise(r=>setTimeout(r,200))
      const show=list=>Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>list})
      show([]);await frames()
      if(!/^No controller/.test($('device').selectedOptions[0].text))throw Error('No empty-list message')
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
    assert.deepEqual(await p.locator('#skills button').allTextContents(),['Forward roll','Flashlight'])
    assert.equal(await p.locator('#modes button').count(),4)
    for(const [button,axis] of [[4,0],[5,1]]){
      await p.waitForFunction(()=>now()>=actionWait)
      await tapButton(button)
      await p.waitForFunction(i=>Math.abs(gaze[i])>.08,axis)
      await p.waitForFunction(()=>!gesture&&gaze.every(x=>!x))
    }
    await p.click('[data-extra=light]')
    assert(await p.evaluate(()=>light))
    // Exercise live control gating with a local capture channel.
    await p.evaluate(()=>{
      reset('test')
      practice.mapGrid=()=>{throw Error('Live mode requested a simulated map')}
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
    await p.click('#arm')
    await p.waitForFunction(()=>!controller.blocked(pad()))
    await tapButton(0)
    assert(await p.evaluate(()=>sent.some(m=>m.method==='robot.do'&&m.params.skill==='sit_toggle')))
    await p.click('#mapToggle')
    await p.waitForFunction(()=>sent.some(m=>m.method==='map.grid'))
    await p.evaluate(()=>{
      state.odom={position:[0,0,0],yaw:0}
      const {id}=sent.find(m=>m.method==='map.grid')
      receive(session,{id,result:{width:2,height:1,cells:'.#',res_m:.05,origin:[0,0],pose:{x:0,y:0,yaw:0}}})
    })
    assert.match(await p.textContent('#mapStatus'),/Floor map/)
    await p.click('#mapToggle')
    for(const mode of ['laser','soccer','explore']){
      await p.click('[data-mode='+mode+']')
      await p.click('[data-mode='+mode+']')
      assert(await p.evaluate(k=>[true,false].every(v=>sent.some(m=>m.method===routes[k]&&m.params.active===v)),mode))
    }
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
    await p.click('[data-extra=light]')
    await p.click('#stop')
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
    console.log('Offline MuJoCo and mock controller checks passed')
  }finally{await browser.close()}
})()
