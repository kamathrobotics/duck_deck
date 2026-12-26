//! Where the simulated duck thinks it is: the robot's leg odometry, then its mapper, fed as
//! `robotd` and `mapd` feed them.

use duck_ipc_proto as proto;
use kinematics::{Pose, head::HeadFk};
use maploc::grid::Cell;
use maploc::input::{Activity, DepthFrame, StateSample};
use maploc::mapper::{LostCause, Mapper, MapperConfig};
use serde::Deserialize;

#[derive(Deserialize)]
pub struct Sense {
    pub t: f64,
    /// Measured joint angles, indexed as `JOINT_NAMES`.
    pub joints: [f64; proto::JOINT_NAMES.len()],
    /// The IMU's trunk orientation, `[w, x, y, z]`.
    pub quat: [f64; 4],
    pub commanded: bool,
    pub sitting: bool,
    pub fallen: bool,
    pub unpowered: bool,
    pub picked_up: bool,
    /// The leg odometry's x, y, z and yaw, from the 50 Hz loop.
    pub legs: [f64; 4],
    pub tof: Option<proto::TofFrame>,
}

pub struct Body {
    legs: [f64; 4],
    fk: HeadFk,
    pub mapper: Mapper,
}

impl Body {
    pub fn new() -> Self {
        Self {
            legs: [0.0; 4],
            fk: HeadFk::alpha(),
            mapper: Mapper::new(MapperConfig::default()),
        }
    }

    pub fn resume(session: maploc::mapper::Session) -> Self {
        Self {
            mapper: Mapper::resume(MapperConfig::default(), session),
            ..Self::new()
        }
    }

    /// Trunk position `[x, y, z]` and yaw, by the legs.
    pub fn odom(&self) -> ([f64; 3], f64) {
        let [x, y, z, yaw] = self.legs;
        ([x, y, z], yaw)
    }

    pub fn sense(&mut self, s: &Sense) {
        self.legs = s.legs;
        let (position, yaw) = self.odom();
        let [w, x, y, z] = s.quat;
        let head = std::array::from_fn(|i| s.joints[5 + i]);
        let tof: Pose = self.fk.tof_in_trunk(head);
        self.mapper.on_state(StateSample {
            t_ns: (s.t * 1e9) as u64,
            trunk_pos: position,
            odom_yaw: yaw,
            trunk_quat: kinematics::Quat::new(w, x, y, z).normalized(),
            tof_in_trunk: tof,
            activity: Activity {
                commanded: s.commanded,
                sitting: s.sitting,
                fallen: s.fallen,
                picked_up: s.picked_up,
                unpowered: s.unpowered,
            },
        });
        if let Some(frame) = s.tof.as_ref().and_then(DepthFrame::from_proto) {
            self.mapper.on_depth(frame);
        }
        self.mapper.take_events();
    }

    pub fn lost(&self) -> Option<&'static str> {
        self.mapper.lost().map(|cause| match cause {
            LostCause::Boot => "boot",
            LostCause::Carried => "carried",
            LostCause::Bumped => "bumped",
            LostCause::Sat => "sat",
            LostCause::Fell => "fell",
            LostCause::Contradiction => "contradiction",
        })
    }

    pub fn pose(&self) -> Option<proto::MapPose> {
        self.mapper
            .pose()
            .map(|p| proto::MapPose { x: p.x, y: p.y, yaw: p.yaw })
    }

    /// `map.grid`, as `mapd` answers it.
    pub fn grid(&self, res: f64) -> Option<proto::MapGridResult> {
        let g = self.mapper.grid(res)?;
        Some(proto::MapGridResult {
            res_m: g.res,
            origin: g.origin,
            width: g.w as u32,
            height: g.h as u32,
            cells: g
                .cells
                .iter()
                .map(|c| match c {
                    Cell::Unknown => '?',
                    Cell::Free => '.',
                    Cell::Occupied => '#',
                })
                .collect(),
            keyframes: self
                .mapper
                .map_keyframes()
                .map(|(p, _)| proto::MapPose { x: p.x, y: p.y, yaw: p.yaw })
                .collect(),
            pose: self.pose(),
        })
    }
}
