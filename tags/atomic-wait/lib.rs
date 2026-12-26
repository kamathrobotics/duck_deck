use std::sync::atomic::AtomicU32;

pub fn wait(_: &AtomicU32, _: u32) {}
pub fn wake_one<T>(_: T) {}
pub fn wake_all<T>(_: T) {}
