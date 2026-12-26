//! `robotd`'s pick-up watch around the network the physics worker runs: the feature row, the
//! one-second window, the hysteresis and the pause pose are `duck_control::pickup`'s.

use std::cell::RefCell;
use std::time::Duration;

use crate::imu::ImuData;
use crate::model::{DEFAULT_POSITION, NUM_JOINTS};
use crate::obs::Observation;
use crate::pickup::{Edge, FEAT_LEN, Latch, Thresholds, WINDOW, features, pause_target};

const DT: Duration = Duration::from_millis(20);
/// f64 in: gyro 3, gravity 3, joints 14, velocities 14, the previous tick's target 14.
const IN: usize = 48;

struct Watch {
    latch: Latch,
    rows: Vec<[f32; FEAT_LEN]>,
    pause_from: [f64; NUM_JOINTS],
    previous: [f64; NUM_JOINTS],
}

thread_local! {
    static WATCH: RefCell<Watch> = RefCell::new(Watch {
        latch: Latch::new(Thresholds::default()),
        rows: Vec::new(),
        pause_from: DEFAULT_POSITION,
        previous: DEFAULT_POSITION,
    });
    static DATA: RefCell<[f64; IN]> = const { RefCell::new([0.0; IN]) };
    static WINDOWED: RefCell<Vec<f32>> = const { RefCell::new(Vec::new()) };
    /// Paused (0 or 1), then the 14 targets of the pause pose.
    static VERDICT: RefCell<[f32; 15]> = const { RefCell::new([0.0; 15]) };
}

#[unsafe(no_mangle)]
pub extern "C" fn pickup_input() -> *mut f64 {
    DATA.with(|d| d.borrow_mut().as_mut_ptr())
}

/// Stop watching: a skill, a sit or the policy off ends a pause.
#[unsafe(no_mangle)]
pub extern "C" fn pickup_forget() {
    WATCH.with(|w| {
        let mut w = w.borrow_mut();
        w.latch.reset();
        w.rows.clear();
    });
}

/// Add one tick. Returns the window `[50, 63]`, oldest first, once it is full; else null.
#[unsafe(no_mangle)]
pub extern "C" fn pickup_row() -> *const f32 {
    let d = DATA.with(|d| *d.borrow());
    let joints = |at: usize| {
        let v: [f32; 14] = std::array::from_fn(|i| d[at + i] as f32);
        Observation::scatter_action(&v).map(f64::from)
    };
    WATCH.with(|w| {
        let mut w = w.borrow_mut();
        let imu = ImuData {
            gyro: [d[0], d[1], d[2]],
            gravity: [d[3], d[4], d[5]],
            ..ImuData::default()
        };
        let mut positions = joints(6);
        positions[9] = DEFAULT_POSITION[9];
        w.previous = joints(34);
        w.previous[9] = DEFAULT_POSITION[9];
        // The shipped model does not read the current, and the simulator has none.
        let row = features(
            &imu,
            &positions,
            &joints(20),
            &[0.0; NUM_JOINTS],
            &w.previous,
            w.latch.paused(),
        );
        w.rows.push(row);
        if w.rows.len() > WINDOW {
            w.rows.remove(0);
        }
        if w.rows.len() < WINDOW {
            return std::ptr::null();
        }
        WINDOWED.with(|out| {
            let mut out = out.borrow_mut();
            *out = w.rows.concat();
            out.as_ptr()
        })
    })
}

/// The network's p(held) in; whether the policy is paused, and the pose to hold, out.
#[unsafe(no_mangle)]
pub extern "C" fn pickup_verdict(p_held: f32) -> *const f32 {
    WATCH.with(|w| {
        let mut w = w.borrow_mut();
        if w.latch.update(p_held, DT) == Some(Edge::Pause) {
            w.pause_from = w.previous;
        }
        let target = pause_target(&w.pause_from, w.latch.paused_for());
        VERDICT.with(|v| {
            let mut v = v.borrow_mut();
            v[0] = f32::from(u8::from(w.latch.paused()));
            // The mouth is joint 9, which the simulator's 14 leave out.
            for (i, t) in target.iter().enumerate().filter(|(i, _)| *i != 9) {
                v[1 + i - usize::from(i > 9)] = *t as f32;
            }
            v.as_ptr()
        })
    })
}
