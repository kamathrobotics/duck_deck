//! The robot's control code around a policy: what the network is told (`obs.rs`), and the safety
//! layer's fall verdict and deadman (`safety.rs`). Used by the physics worker, once a tick.

use std::cell::RefCell;
use std::time::Duration;

use crate::imu::ImuData;
use crate::io::{FakeIo, Sensors};
use crate::model::DEFAULT_POSITION;
use crate::obs::{BodyPose, Command, Family, Observation};
use crate::safety::{Safety, SafetyConfig};

const DT: Duration = Duration::from_millis(20);
/// f64 in: quat 4, gyro 3, gravity 3, joints 14, velocities 14, last action 14, twist 3, head 4,
/// body z roll pitch 3, age of the command in ms.
const IN: usize = 63;

thread_local! {
    static SAFETY: RefCell<Option<Safety<FakeIo>>> = const { RefCell::new(None) };
    static DATA: RefCell<[f64; IN]> = const { RefCell::new([0.0; IN]) };
    static OUT: RefCell<[f32; 66]> = const { RefCell::new([0.0; 66]) };
    static LEGS: RefCell<Option<odometry::Odometry>> = const { RefCell::new(None) };
}

#[unsafe(no_mangle)]
pub extern "C" fn control_input() -> *mut f64 {
    DATA.with(|d| d.borrow_mut().as_mut_ptr())
}

/// A new body: forget the fall, and start the odometry again.
#[unsafe(no_mangle)]
pub extern "C" fn control_reset() {
    SAFETY.with(|s| *s.borrow_mut() = None);
    LEGS.with(|l| *l.borrow_mut() = None);
}

/// One 50 Hz tick. Returns 61 observation values, then 1.0 if the robot is down, then the leg
/// odometry's x, y, z and yaw. `robotd` runs it here, on every tick.
#[unsafe(no_mangle)]
pub extern "C" fn control() -> *const f32 {
    let d = DATA.with(|d| *d.borrow());
    let mut at = 0;
    let mut take = |n: usize| {
        at += n;
        &d[at - n..at]
    };
    let four = |v: &[f64]| [v[0], v[1], v[2], v[3]];
    let three = |v: &[f64]| [v[0], v[1], v[2]];
    let quat = four(take(4));
    let gyro = three(take(3));
    let imu = ImuData { quat, gyro, gravity: three(take(3)) };
    // The simulator's 14 joints leave out the mouth, as a legacy policy does.
    let joints = |v: &[f64]| {
        let v: [f32; 14] = std::array::from_fn(|i| v[i] as f32);
        Observation::scatter_action(&v)
    };
    let mut positions = joints(take(14));
    positions[9] = DEFAULT_POSITION[9];
    let velocities = joints(take(14));
    let action = joints(take(14));
    let last_action = std::array::from_fn(|i| action[i] as f32);
    let twist = three(take(3));
    let head = four(take(4));
    let body = three(take(3));
    let age = take(1)[0];

    let command = Command {
        twist,
        head,
        body: BodyPose { z: body[0], roll: body[1], pitch: body[2] },
        ..Command::default()
    };
    let (command, fallen) = SAFETY.with(|s| {
        let mut s = s.borrow_mut();
        let safety = s.get_or_insert_with(|| Safety::new(FakeIo::new(), SafetyConfig::default()));
        safety.observe(&Sensors { imu, ..Sensors::default() }, DT);
        let age = Duration::from_millis(age.clamp(0.0, 60_000.0) as u64);
        (safety.gate(command, age).0, safety.fallen())
    });
    let observation = Observation::build(
        Family::Legacy,
        &imu,
        &positions,
        &velocities,
        &DEFAULT_POSITION,
        &last_action,
        &command,
    );
    let (legs, yaw) = LEGS.with(|l| {
        let mut l = l.borrow_mut();
        let odometry = l.get_or_insert_with(odometry::Odometry::alpha);
        odometry.update(&positions.map(f64::from), imu.quat);
        (odometry.position(), odometry.yaw())
    });
    OUT.with(|o| {
        let mut o = o.borrow_mut();
        o[..61].copy_from_slice(observation.as_slice());
        o[61] = f32::from(u8::from(fallen));
        for (i, v) in [legs[0], legs[1], legs[2], yaw].into_iter().enumerate() {
            o[62 + i] = v as f32;
        }
        o.as_ptr()
    })
}
