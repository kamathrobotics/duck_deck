# Duck Deck

[Kamath Robotics](https://kamathrobotics.com) · Microduck simulation and teleoperation for Steam Deck

[Steam artwork and website logos](artwork/README.md)

![Duck Deck in simulation: the duck explores while the 3D map builds, with the Camera and Map cards](dashboard.png)

| Two maps and their trails, top view | Controls |
| --- | --- |
| ![The browser's 2D map with the robot's own map in yellow and both trails](maps.png) | ![The Controls dialog with every key](controls.png) |

## Cloudflare Workers Static Assets

Run `wrangler dev` locally or `wrangler deploy` to publish on workers.dev. Wrangler runs `python3 build_assets.py` (Python 3.9+) and serves only `dist`. The [static assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) configuration needs no paid plan or Worker script. MuJoCo and ONNX run in the browser.

Live drive works from the hosted page too: allow the browser’s local network permission when Chrome or Edge asks, and enter the robot’s IP address or .local name. No robot traffic is proxied through Cloudflare. The robot’s `mediad` listens on 127.0.0.1 by default, so it needs `--host` set to its LAN address first. That port has no authentication: anyone on the network can then see the camera and drive the robot.

## Desktop

Open https://duckdeck.kamathrobotics.com, or copy this directory to the Deck. In Desktop Mode open index.html in Chrome or Chromium and use F11 for fullscreen. The copy needs no build, server or internet. Duck Deck starts in offline MuJoCo SIM mode. Wait for the duck to appear. Follow starts on. W/A/S/D work as the left stick and I/J/K/L as the right stick, in the selected D-pad mode. Arrow keys are the D-pad. On a standard controller use the left stick for walking and steering. The right stick looks up/down and left/right. Release to return to neutral. Policy off stops the simulated duck. Reload the page to reset the simulation. Simulation requires no arming. Reload the page to leave a robot session and return to the simulation. Losing a real connection leaves drive disarmed and offline.

The simulation uses the [Pollen Robotics Microduck simulator](https://huggingface.co/spaces/pollen-robotics/microduck-simulator) stand-up, sit/stand, ground pick, left and right kick ONNX policies, the robot's own `velstand` walk policy from [microduck-policies](https://huggingface.co/pollen-robotics/microduck-policies) v11 (Apache-2.0), 14-actuator collision model and nine collision meshes. MuJoCo 3.11.0 advances four 5 ms steps per 50 Hz policy inference in a local worker. Wall-clock speed depends on the device. Command limits are the robot pad defaults: 0.4 m/s forward, 0.3 m/s reverse, 0.3 m/s sideways and 1 rad/s turning. These are policy inputs. Actual motion depends on balance and contacts. Falls trigger a recovery attempt and a reset if it fails.

Duck Deck keeps its own practice course, sensor views and controls. The camera has a 62° vertical field of view. The 64 ToF beams intersect the floor and obstacle boxes. The IMU and pose follow physics. Battery and temperatures are examples. Obstacles are translucent in the 3D view. 

## Actions and mapping

Mapping starts on, with **2D map** shown in the 3D view and **3D map** off; the 3D map is still built and shown on the Map card. In simulation the robot's own mapper builds a 5 cm occupancy grid from simulated ToF frames and the robot's leg odometry. It keeps a scan when the duck stands still, so the map grows at each stop. Pressing it pauses recording. Explore turns it on. A page reload clears it. A real robot has no request to start or stop mapping: it maps on its own while autonomous (Explore), and while driving only with `[map] enabled = true` in its robotd.toml, which is off by default. It adds a view where it stands still for a few seconds. The button shows the robot's grid. The current robot API provides no 3D map.

Tap the simulated duck while walking or standing to apply a brief physical torque to the trunk. Dragging or pinching controls the camera. The walker detects the fall, settles and runs the stand-up policy. If it cannot recover in six seconds, the simulation reports a reset. A tap never pushes a live robot.

X on the gamepad, or F on the keyboard, toggles the light.

**Policy** stands the robot up and switches the walking policy on or off. **Motors** off makes it sit first, then cuts torque. **Home pose** holds the standing pose with the policy off. On the gamepad, tap Start for Policy, hold Start 1.5 s for Home pose, and hold Select 2 s, then release, for Motors. Keep holding Select to 5 s (or press Z) for **Power off**: the robot sits and switches off, and someone must switch it on by hand. The simulator ignores Power off. Every gamepad control has a keyboard key (T sit/stand, G ground pick, U/O kicks, X excited, Y yes, N no, 1/2 beak, F light, P policy, H home, M motors, arrows for the D-pad), listed under Controls, so none of them has an on-screen button. A Steam Deck sends L5 and R5 only if its Steam layout binds them to Select and Start.

  In simulation, yes, no and excited are head gestures sent through the usual head controls.

Actions has Explore, Look at and Mapping, then Laser, Theremin and Football. **Theremin** is the robot's own: a hand 10 to 70 cm in front of the beak sets the pitch, closer is higher, and the beak opens with it. In simulation it plays a plain tone from the simulated ToF, so a wall or the ball in that range plays too. A real robot plays it in its own voice, and needs `[theremin] enabled = true`. Custom skills installed on a robot are listed below these.

With a robot connected, the **Vet book** button on the top bar shows its lifetime record (`robot.vetbook`), the picture button also asks the robot to keep a photo (`photo.take`; the web connection cannot read it back), and the bin button on the Map card also wipes the robot's map (`map.wipe`, after you confirm).

In simulation the skills run ONNX policies. On hardware, arm first and select an installed skill to send robot.do. The seat latch uses sit_toggle, with robot.policies reporting posture. Custom skills requiring additional parameters can be refused by the robot.

- Mapping overlays the occupancy grid on the 3D floor. Teal cells are observed free space, orange cells are occupied and unknown cells are transparent. The overlay appears once the robot knows its place. When it loses its place (it sat, fell or was carried), the last overlay stays, faded. It does not depend on the floor grid lines. The page shows its own map, made in the browser from the robot's map, odometry, depth readings and camera. Without hardware, the simulator supplies these. It places the robot's map and its own depth data with the position that the robot's mapper gives, so it follows when the mapper finds itself again, and adds nothing after a carry until the mapper has found itself. In simulation the tags correct this. It keeps the map when the robot starts a new one, and puts the new map where the odometry has the duck. Where the depth data covers a cell, it wins over the robot's map. Within 1 m of the duck a new snapshot replaces the copy; farther away it only fills empty cells, so an old mistake there stays until the duck comes near. The copy can differ from the map the robot uses. The trash icon and a page reload clear it. On hardware the dashboard reads the existing mapd grid via map.status and map.grid. Turning it off on hardware does not erase or stop the robot's mapping.
- Mapping also builds a 3D map: 3 cm blocks from the depth sensor, floor included, coloured from the camera. Heights are measured from the ground under the robot. A block that the sensor later sees through is removed. A fall or a lift pauses mapping and keeps the blocks. A robot with its map service resumes when it knows its place again; without it, new blocks can be out of place after a fall. Camera colours are approximate on a real robot.
- The icons on the **Camera** card's title line take a picture and record a video. Both are made and downloaded in the browser. A badge shows the recording time. They work when the card is minimized. With **Camera** on under View, the flash and the recording badge also show on the picture in the 3D view.
- The **Map** card under the camera shows the blocks and the floor map. It starts minimized and opens the first time you switch Mapping on. Its enlarge icon is greyed out while there is no map. Drag to turn it, scroll or pinch to zoom, and tap its title to minimize it. A **Mapping** badge shows while Mapping is on, and reads **Paused** when no new points can be placed. The icons on the title line download a coloured point cloud (`.ply`) and the floor map as a `.zip` with a ROS 2 `map_server` map (`.pgm` and `.yaml`) and a picture (`.png`). They work when the card is minimized, and are greyed out while there is no map. A robot builds its floor map only with `[map] enabled = true` or while Explore is on.
- Explore in simulation runs the robot's own brain: `autod`'s behaviour, obstacle model and the duck's voice, compiled from the robot's Rust source. The duck wanders, looks around, grooms, dances and naps, and the bottom bar says which. It keeps going without the page's focus and pauses in a hidden tab. It uses the robot's odometry and map. It has no touch or microphone. Stop it by tapping Explore again, taking over with manual drive, pressing Stop or manually resetting the simulation. On hardware it switches robot.autonomous on, handing control to autod.
- Idle life: when you release the controls for 2 s, the duck stands still, looks around and now and then makes a Curious or Mmh emote. Teleop, an action or an emote ends it at once. A real robot does this only while armed. For idle life with walking, use Explore.
- Laser follows a virtual red dot. Tap the floor to move it. Live mode uses robot.laserTrack and the robot's camera.
- Look at: switch it on, then tap the camera picture. The head turns to that place and stays until you move the head, stop, or switch it off. A ring marks the place in the camera picture, on the card and in the 3D view. It assumes a 62° vertical camera angle on a real robot.
- Emotes: nine of the robot's own emotions (head, body, beak and sound). Excited, Yes and No stay on the controller. With a real robot, the robot plays its own version, in its own voice.
- The simulated room carries 36h11 AprilTags, 5 cm, on the walls, boxes and floor (IDs from 1; 0 is
  kept for a docking station). They are moved a little and turned flat on their surface, the same way on each page load. The browser reads them from the duck's camera, remembers where they are,
  and uses them to hold its own 2D and 3D maps in place. The browser builds
  the 3D map from every depth frame and the 2D map from those frames and the robot's map, and finds the duck again after it is carried. The View card's **Tags** switch
  takes the tags and their squares away and stops the reading of them; the 2D map stays the browser's, without the tag correction. The 3D view draws a green
  square and the ID around each tag it has read, bright while the camera sees it. This does not change the robot's own map or Explore.
- The simulated room holds one physical ball, at a random place on each page load. Football, and ball play in Explore, walk to it and select the nearer kick. A page reload starts a new map; so does the bin button on the Map card. Drag the ball with the mouse or a finger to move it. Drag the duck to pick it up: it lifts about 13 cm, follows the pointer and is set down gently when you let go. The robot's own pick-up detector decides that it is in a hand, pauses the walk policy and tells the mapper. Live mode requests autonomous robot.soccer. Simulated tracking uses target coordinates, not image recognition.

Tap the active mode again to turn it off. A live behavior starts from an armed screen tap and can keep running on its own. Disarm and Policy off request autonomy off and zero manual velocity. An in-progress skill may finish. A disconnected browser cannot stop onboard actions. Keep the physical robot in sight and verify the stopped state before approaching.

## Steam Deck

Controls lets you remap: tap a box, then press the new key or button, or move the other stick. An input that is already used is refused. Tap the box twice (or press Backspace) to unbind an action and free its input. Stop, Policy and Motors cannot be unbound. Reset all restores the defaults. The choice is saved in the browser. Controls switches between **Keyboard** and **Game Controller**. The page picks by itself: Game Controller on a Deck (Steam's browser or a 1280×800 Linux screen) or when a standard gamepad is present over USB or Bluetooth, else Keyboard. A browser shows a gamepad only after you press a button on it. Game Controller is greyed out when there is none. A choice you make holds until you reload the page.

The speaker button in the top bar shows the volume and opens a slider. With a real robot it sets the robot's speaker. In the simulator it sets the beak sounds.

The controller rumbles for a fall (one long pulse), a collision (one short pulse), a low battery (two) and a lost robot connection (three). The simulator detects a touch with an obstacle. A real robot does not report collisions, so Duck Deck rumbles when you drive forward with something within 10 cm.

Open Controls, move a stick, and release all controls before tapping Done. On a Chrome Flatpak that cannot discover a pad, give Chrome read-only udev access with `flatpak override --user --filesystem=/run/udev:ro com.google.Chrome`, then fully exit and reopen Chrome. Use a Steam Input gamepad layout with your preferred trackpad and rear mouse bindings.

The mapping follows the [Microduck robot pad](https://github.com/pollen-robotics/microduck/blob/main/docs/robot/cheatsheet.md#gamepad-configd). Start and Select also answer to R5 and L5. Home has no mapping.

| Standard gamepad | Duck Deck |
| --- | --- |
| A / B | Sit or stand / ground pick |
| X / Y | Flashlight / excited |
| L1 / R1 | Yes / no |
| L2 / R2 | Beak opening with wheee / beak opening with chirp, in proportion to trigger travel |
| L3 / R3 | Kick left / kick right |
| Start | Tap for Policy, hold 1.5 s for Home pose |
| Select | Hold 2 s for Motors, 5 s for Power off |
| D-pad up / down | Head mode / body mode |
| D-pad left / right | Drive mode / Head + Drive mode (default) |

Stop walking before using a skill. For live skills arm first. The gamepad has no separate stop button (Policy off stops the robot; Space stops it from the keyboard) and no hold-to-drive button: once armed, the sticks drive the robot. Use Policy off (Start or P) or Disarm to stop. The Deck’s three-dot Quick Access button stays with SteamOS. Only the selected standard controller drives Duck Deck. Recenter after connection, testing, Stop or focus loss. The browser cannot reserve inputs from other programs. A ROS 2 joy node may receive every press, even during diagnostics. Disable any competing robot command path before testing.

1. Extract the whole ZIP locally and keep Steam running in Desktop Mode. Add your browser as a non-Steam game. In its Steam controller settings choose **Gamepad with Mouse Trackpad**. Fully quit the browser first, then launch it from Steam and open the extracted index.html. Use Fullscreen to maximize the viewer.
2. Tap **Controls** before connecting to a robot. Press A with the page focused. Pick the controller if several appear. Press the buttons; each one lights up in the list. The stick dead zone is 20%. Opening this panel requests a stop and disarms drive. Release controls before closing and re-arm manually for live driving.
3. If the sticks only move the cursor, check Steam Input and the browser shortcut layout. Duck Deck accepts the [standard browser mapping](https://developer.mozilla.org/en-US/docs/Web/API/Gamepad/mapping). For the Edge Flatpak, [Microsoft’s Deck setup guide](https://support.microsoft.com/en-us/edge/xbox-cloud-gaming-in-microsoft-edge-with-steam-deck) gives the controller discovery permission command `flatpak --user override --filesystem=/run/udev:ro com.microsoft.Edge`. Run it in Konsole on the Deck for that browser only and restart Edge. The cloud gaming URL and kiosk steps are unnecessary.

Sticks follow the selected D-pad mode. Releasing them commands zero. Four boxes at the lower left show the active D-pad drive mode. A mode chosen during Explore, Laser or Football gets a dashed outline and takes effect when that action ends. At the lower right, three lamps show Policy, Motors and Power: green is on, red is off. While you hold Start or Select (named R5 and L5, the Deck buttons to map to them in Steam Input), or while the duck sits, the bottom bar says how long to hold or what to press. The View card has nine switches: ToF, Rays, Camera; 2D map, 3D map, Duck map; Frustum, Tags, Trail. **Duck map** draws the walls of the robot firmware's own map in yellow over the browser's map. **Trail** draws where each map that is on believes the duck has been: orange with the 2D map (the browser's belief, corrected by tags), yellow with the Duck map (the robot's own belief). A trail keeps the last 30 seconds only. An arrow at the end of each, labelled 2D or DUCK, shows the robot's pose: where it is and which way it faces. In simulation the pitch and volume of both sounds follow the trigger. A real robot takes only sound on or off, but its beak follows the trigger. In simulation the beak is visual only and the light illuminates the camera scene.

The LEDs on the 3D duck's head show estimated states by the robot's own rules: status and network on its right side, the three-step battery gauge on its left, the camera LED beside the flash lens, and the flashlight in the lens, with their colours and blinking. The camera LED is off by default: in simulation it is red only while you record a video, and for a robot it is red while the robot sends its picture, as on the hardware. The robot does not report its LEDs, so they follow from its health, battery, video and mode. The blue network states (Bluetooth gamepad, SSH) are not shown. The white PWR light on the body is lit while the duck has power (the CHG light beside it is not shown). The neck board is modelled from video of a real duck. The two thigh boards are hidden under their shells: their screw holes come from the CAD export and their outline is a guess.

## Live drive

Use Steam Input's Gamepad layout for the browser and press a button; Controls then opens on **Game Controller**. If the desktop layout only emulates a keyboard and mouse, map the left stick to W/A/S/D, the right stick to I/J/K/L and a button to P. Arm with the touchscreen or mouse, then use the gamepad sticks or the keys to drive and aim the head. There is no hold-to-drive key. I/K pitch and J/L yaw are limited to 0.55 and 1.1 radians respectively. The Actions panel lists the skills returned by robot.skills. Release to zero the command. Disarm or Policy off disarms and requests robot.stop. This is a software stop, not a power cutoff.

On a trusted LAN enter the duck's hostname or IPv4 address. Allow local network access if prompted. Connect uses mediad signalling on ws port 8443, WebRTC video and the JSON-RPC data channel. Check live telemetry, clear the area and start at 25%. Policy (Start or P) requests robot.enable after confirmation and may cause movement. Arm drive is a separate local gate. The dashboard disarms on focus loss, stale state, unhealthy status, safety flags or charge at or below 15%. Keep the robot within sight. Camera and depth are informational and do not prevent collisions.

Battery percent is estimated charge, not capacity retention.

Style reference [Pollen Robotics Microduck Simulator](https://huggingface.co/spaces/pollen-robotics/microduck-simulator). Anton is bundled under the SIL Open Font License in OFL.txt.

A reported fall disarms live drive. The robot runs its own recovery sequence independently of Duck Deck. Re-arm only once it is upright and safe. The local robotd defaults allow three retries before parking for assistance. Simulation has its own recovery policy.

## 3D view

On a narrow screen (under 560 px) the cards form one scrolling column at the left, over the view (tap a title to close a card and see more of the duck), and the top and bottom bars wrap. Use a WebGL 2 browser. Drag or use one finger to orbit. Follow starts on: the duck stays in the centre at any angle and zoom, and the view turns with the duck. It never changes your zoom. Right-drag, Shift-drag or use two fingers to move the view away from the duck; 1.5 s after you let go it glides back, keeping your angle and zoom. Tap Follow to switch it off; the view then stays where you put it. Switching it on again brings the view back and swings it behind the duck. Top view shows a flat 2D map with the duck's front up. Drag to turn it, right-drag or two-finger drag to pan, and scroll or pinch to zoom. With Follow on, the view glides back to the duck 1.5 s after you let go and keeps your angle and zoom. Follow and Top view are icons on the **View** card's title line, and they work when the card is minimized. The elevated 3D framing leaves room above the robot for Duck Deck’s video. Collapse panels by tapping their titles. The camera is a card at the top right: tap its title to minimize it. The **View** card starts minimized. In it, **ToF** and **Rays** toggle the depth layers, **Camera** shows the camera picture 60 cm in front of the duck's head, **Frustum** draws lines from the camera to that picture, and **2D map** and **3D map** show the two maps. **ToF**, **2D map** and **Tags** start on, the rest off. Rays needs ToF, and Frustum needs Camera. Mapping switches both maps on, and switching it off puts the two switches back as they were. The **Map** card takes the same mouse and touch controls. The corner icon on the **Camera** and **Map** title lines makes that card fill the space between the top and bottom bars; press it again, or Esc, to make it small.

Live mode uses robot.model beam directions, robot.state sensor frames and tof.frame slant ranges. Only status 5 or 9 with positive distance produces a point. The latest samples are combined without hardware synchronization. Fast head motion can cause offsets. The camera picture-in-picture does not provide calibrated pixel-to-depth registration.

The scene is centered on the trunk, with the grid scrolling from odometry, using IMU orientation and nominal height. The duck is drawn from the final production CAD, with 15 hinges; the physics and its policies still use the earlier training model, which has 14. Measured joint names drive the corresponding local hinges. The beak animation is a visual approximation, and the hardware revision can differ from the drawn model. Live sensor geometry comes directly from the robot. Simulation uses the training mesh sensor sites and the 45 degree ToF beam pattern.

## Assets and rebuild

Pollen Robotics Microduck meshes from microduck_rl revision 5cb94acc, src/mjlab_microduck/robot/microduck/robot_walk.xml and assets. Model data repacked as indexed triangles with quantized positions in model.js. The 3D assets and their conversion retain Creative Commons Attribution-NonCommercial-ShareAlike terms per the source README. Three.js 0.187.0 and OrbitControls are bundled in scene.js under THREE-LICENSE.

To regenerate the bundles from this directory, first fetch the two Pollen Robotics submodules, [microduck](https://github.com/pollen-robotics/microduck) and [microduck_rl](https://github.com/pollen-robotics/microduck_rl), with `git submodule update --init`. Then run `npm install --no-save three@0.187.0 esbuild @mujoco/mujoco@3.11.0 onnxruntime-web@1.27.0` and `PATH="$PWD/node_modules/.bin:$PATH" sh build.sh`. Running the dashboard needs neither npm nor Python.

## Physics sources

The offline physics.js bundle includes MuJoCo (MUJOCO-LICENSE), Microsoft ONNX Runtime Web 1.27.0 (ORT-LICENSE), and Pollen Robotics model and policy assets from Space revision a0d6bdcb515a73dbcae72ef6b5d281f18cf5da7d (POLLEN-LICENSE). The walk policy is `velstand.onnx` from pollen-robotics/microduck-policies at commit df9dd1a8dc0d266234776c71637a34a3da255644 (Apache-2.0). Hardware mesh terms above apply. The model was stripped of visual-only geometry and extended with the practice floor and box colliders. Rebuilding with bundle-physics.py fetches these assets from Hugging Face. The bundled copy runs without a server or network connection.

## Test

`node test-sim.cjs` runs the simulator and mock controller checks. It needs `playwright-core` and Chrome.

## License

Original Duck Deck code uses [Apache 2.0](LICENSE). See [NOTICE](NOTICE) for attribution and separate mesh and branding terms.

## The robot's code in the browser

`brain-wasm.js` holds the brain, the mapper, the leg odometry, the policy observation builder and the safety layer (fall verdict and command deadman). The policies and the MuJoCo body stay in JavaScript. It is built from [pollen-robotics/microduck](https://github.com/pollen-robotics/microduck) (Apache-2.0). Rebuild it after the robot source changes. It is built from the commit that the `upstream/microduck` submodule pins (to move to newer firmware, run `git submodule update --remote upstream/microduck` first). It needs that submodule, Rust 1.94 and the `wasm32-unknown-unknown` target.

```sh
./brain/build.sh
```
