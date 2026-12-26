//! `robotd`'s look-around while nothing is happening (`idle_head.rs`), ticked by the physics worker.

use std::cell::RefCell;
use std::time::Duration;

include!(concat!(env!("OUT_DIR"), "/idle_params.rs"));

/// The browser's stand-in for `std::time::Instant`.
#[derive(Debug, Clone, Copy)]
pub struct Instant(Duration);

impl Instant {
    pub fn duration_since(self, earlier: Instant) -> Duration {
        self.0.saturating_sub(earlier.0)
    }
}

mod idle_head {
    include!(concat!(env!("OUT_DIR"), "/idle_head.rs"));
}

thread_local! {
    static STATE: RefCell<Option<(idle_head::IdleHead, Duration)>> = const { RefCell::new(None) };
    /// The head offset (neck, pitch, yaw, roll) and how far the look-around has taken over.
    static OUT: RefCell<[f64; 5]> = const { RefCell::new([0.0; 5]) };
}

/// One 50 Hz tick. `still` is 1 when the duck is left alone.
#[unsafe(no_mangle)]
pub extern "C" fn glance(still: u32, seed: u32) -> *const f64 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        let (head, now) = s.get_or_insert_with(|| {
            (idle_head::IdleHead::new(IdleParams::default(), u64::from(seed)), Duration::ZERO)
        });
        let dt = Duration::from_millis(20);
        *now += dt;
        let o = head.tick(Instant(*now), still != 0, dt);
        OUT.with(|out| {
            let mut out = out.borrow_mut();
            out[..4].copy_from_slice(&o.head);
            out[4] = o.takeover;
            out.as_ptr()
        })
    })
}
