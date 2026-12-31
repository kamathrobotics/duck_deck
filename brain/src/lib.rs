//! `autod`'s brain and obstacle model, and the duck's voice, unchanged from the robot's source.
//! JavaScript writes JSON (or a sound tag) into `input`, calls, and reads `output`.

#![allow(dead_code)]
mod body;
mod control;
mod glance;
mod held;
mod pickup {
    include!(concat!(env!("OUT_DIR"), "/pickup.rs"));
}
#[path = "../../upstream/microduck/duck-control/src/imu.rs"]
mod imu;
#[path = "../../upstream/microduck/duck-control/src/io.rs"]
mod io;
#[path = "../../upstream/microduck/duck-control/src/model.rs"]
mod model;
#[path = "../../upstream/microduck/duck-control/src/obs.rs"]
mod obs;
#[path = "../../upstream/microduck/duck-control/src/safety.rs"]
mod safety;
mod brain {
    include!(concat!(env!("OUT_DIR"), "/brain.rs"));
}
#[path = "../../upstream/microduck/autod/src/map.rs"]
mod map;
#[path = "../../upstream/microduck/autod/src/obstacle.rs"]
mod obstacle;

use std::cell::RefCell;

use duck_ipc_proto as proto;
use serde::Deserialize;

/// What `autod` gets from `[pad_drive]`: the pad's full stick.
const MAX_SPEED: f64 = 0.4;
const MAX_TURN: f64 = 1.0;

#[derive(Deserialize)]
struct Tick {
    dt: f64,
    t: f64,
    /// `[neck_pitch, head_pitch, head_yaw, head_roll]`, measured.
    head: [f64; 4],
    gravity: [f64; 3],
    busy: bool,
    sitting: bool,
    ball: Option<u32>,
    /// A new depth frame, if one came in.
    tof: Option<proto::TofFrame>,
}

struct Duck {
    brain: brain::Brain,
    model: obstacle::Model,
    history: obstacle::History,
    /// Seconds since the brain was last given the map.
    grid_age: f64,
}

thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static BODY: RefCell<Option<body::Body>> = const { RefCell::new(None) };
    static DUCK: RefCell<Option<Duck>> = const { RefCell::new(None) };
}

fn text() -> String {
    INPUT.with(|i| String::from_utf8_lossy(&i.borrow()).into_owned())
}

/// Room for `len` bytes of input; returns where to write them.
#[unsafe(no_mangle)]
pub extern "C" fn input(len: usize) -> *mut u8 {
    INPUT.with(|i| {
        let mut i = i.borrow_mut();
        i.resize(len, 0);
        i.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn output() -> *const u8 {
    OUTPUT.with(|o| o.borrow().as_ptr())
}

fn reply(bytes: Vec<u8>) -> usize {
    let len = bytes.len();
    OUTPUT.with(|o| *o.borrow_mut() = bytes);
    len
}

/// A fresh brain.
#[unsafe(no_mangle)]
pub extern "C" fn start(seed: u32) {
    DUCK.with(|d| {
        *d.borrow_mut() = Some(Duck {
            brain: brain::Brain::new(MAX_SPEED, MAX_TURN, u64::from(seed)),
            model: obstacle::Model::default(),
            history: obstacle::History::default(),
            grid_age: f64::INFINITY,
        });
    });
}

/// One tick of `autod`'s loop. Returns the length of the JSON answer, 0 for bad input.
#[unsafe(no_mangle)]
pub extern "C" fn step() -> usize {
    let Ok(tick) = serde_json::from_str::<Tick>(&text()) else {
        return 0;
    };
    DUCK.with(|d| {
        let mut d = d.borrow_mut();
        let Some(duck) = d.as_mut() else { return 0 };
        let Some((pose, height, fix, grid)) = BODY.with(|b| {
            let b = b.borrow();
            let body = b.as_ref()?;
            let (position, yaw) = body.odom();
            let pose = [position[0], position[1], yaw];
            let fix = match (body.pose(), body.lost()) {
                (Some(at), _) => brain::MapFix::Known(map::offset([at.x, at.y, at.yaw], pose)),
                (None, Some("sat" | "bumped")) => brain::MapFix::Unsure,
                (None, Some(_)) => brain::MapFix::Lost,
                (None, None) => brain::MapFix::Off,
            };
            // `autod` fetches the grid every 20 s, at 10 cm.
            duck.grid_age += tick.dt;
            let due = duck.grid_age >= 20.0 && matches!(fix, brain::MapFix::Known(_));
            let grid = due.then(|| body.grid(0.1)).flatten().and_then(|g| map::Grid::of(&g));
            Some((pose, position[2], fix, grid))
        }) else {
            return 0;
        };
        if let Some(grid) = grid {
            duck.grid_age = 0.0;
            duck.brain.set_grid(std::sync::Arc::new(grid));
        }
        let sample = obstacle::Sample {
            t_ns: (tick.t * 1e9) as u64,
            head: tick.head,
            gravity: tick.gravity,
            trunk_height_m: Some(height),
            pose,
        };
        duck.history.push(sample);
        if let Some(frame) = &tick.tof
            && let Some(at) = duck.history.nearest(frame.t_ns)
        {
            duck.model.observe(frame, &at);
        }
        let step = duck.brain.step(
            tick.dt.min(0.1),
            &brain::World {
                busy: tick.busy,
                petting: false,
                heard: None,
                can_ground_pick: true,
                can_sit_stand: true,
                sitting: tick.sitting,
                obstacle: duck.model.summary(&sample),
                pose,
                laser: brain::Laser::default(),
                ball: tick.ball.map_or_else(brain::Ball::default, |kicks| brain::Ball {
                    on: true,
                    seen: true,
                    kicks,
                }),
                map: fix,
            },
        );
        reply(
            serde_json::json!({
                "state": format!("{:?}", duck.brain.state()),
                "cmd": step.cmd,
                "head": step.head,
                "body": step.body,
                "bodyActive": step.body_active,
                "mouth": step.mouth,
                "sound": step.sound.map(|s| match s { brain::Sound::Chirp => "chirp", brain::Sound::Coo => "coo" }),
                "wheee": step.wheee,
                "groundPick": step.ground_pick,
                "sitToggle": step.sit_toggle,
                "soccer": step.soccer,
            })
            .to_string()
            .into_bytes(),
        )
    })
}

/// The duck's own voice: the tag is in `input`. Returns the length in bytes of f32 samples at
/// `sample_rate`.
#[unsafe(no_mangle)]
pub extern "C" fn voice(variant: u32) -> usize {
    let duck = sounds::Personality::from_seed(sounds::seed_from_id("sim-duck-a"));
    let Ok(samples) = sounds::render(&text(), &duck, variant) else {
        return 0;
    };
    reply(samples.iter().flat_map(|s| s.to_le_bytes()).collect())
}

#[unsafe(no_mangle)]
pub extern "C" fn sample_rate() -> u32 {
    sounds::SR
}

/// Forget the map and start the odometry again.
#[unsafe(no_mangle)]
pub extern "C" fn wipe() {
    BODY.with(|b| *b.borrow_mut() = Some(body::Body::new()));
}

/// One state frame, and a depth frame when there is one. Returns the length of the JSON answer:
/// how many stops the map holds.
#[unsafe(no_mangle)]
pub extern "C" fn sense() -> usize {
    let Ok(s) = serde_json::from_str::<body::Sense>(&text()) else {
        return 0;
    };
    BODY.with(|b| {
        let mut b = b.borrow_mut();
        let body = b.get_or_insert_with(body::Body::new);
        body.sense(&s);
        let (in_map, _) = body.mapper.counts();
        let (odom, yaw) = body.odom();
        reply(
            serde_json::json!({ "stops": in_map, "odom": [odom[0], odom[1], yaw], "lost": body.lost() })
                .to_string()
                .into_bytes(),
        )
    })
}

/// The map as `mapd` saves it; 0 while there is none.
#[unsafe(no_mangle)]
pub extern "C" fn save() -> usize {
    BODY.with(|b| {
        b.borrow()
            .as_ref()
            .map(|body| body.mapper.session())
            .filter(|session| !session.keyframes.is_empty())
            .and_then(|session| serde_json::to_vec(&session).ok())
            .map_or(0, reply)
    })
}

/// Start from a saved map, as `mapd` does after a reboot: lost until a stop recognises it.
/// 0 when the text is not a map this build can read.
#[unsafe(no_mangle)]
pub extern "C" fn resume() -> usize {
    let Ok(session) = serde_json::from_str::<maploc::mapper::Session>(&text()) else {
        return 0;
    };
    if session.version != maploc::mapper::SESSION_VERSION {
        return 0;
    }
    BODY.with(|b| b.borrow_mut().insert(body::Body::resume(session)).mapper.counts().0)
}

/// `map.grid` at `res` metres a cell; 0 while there is no map.
#[unsafe(no_mangle)]
pub extern "C" fn grid(res: f64) -> usize {
    BODY.with(|b| {
        b.borrow()
            .as_ref()
            .and_then(|body| body.grid(res))
            .and_then(|g| serde_json::to_vec(&g).ok())
            .map_or(0, reply)
    })
}
