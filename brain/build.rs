//! `Brain::state` exists only for the robot's tests. Copy brain.rs with that one reader always on,
//! so the simulator can say what the duck is doing. Nothing else changes.
fn main() {
    let source = "../upstream/microduck/autod/src/brain.rs";
    println!("cargo:rerun-if-changed={source}");
    let gate = "#[cfg(test)]\n    pub fn state(";
    let code = std::fs::read_to_string(source).expect("the robot source in upstream/ (git submodule update --init)");
    assert!(code.contains(gate), "Brain::state changed in brain.rs");
    let code = code.replace(gate, "pub fn state(").replace("//!", "//");
    let out = std::env::var("OUT_DIR").unwrap();
    std::fs::write(format!("{out}/brain.rs"), code).unwrap();

    // pickup.rs without its `Detector`, which runs the network through a native library: the
    // simulator runs that in the browser.
    let source = "../upstream/microduck/duck-control/src/pickup.rs";
    println!("cargo:rerun-if-changed={source}");
    let code = std::fs::read_to_string(source).expect("the robot source in upstream/ (git submodule update --init)");
    let from = code.find("/// The classifier and the window it reads.").expect("Detector moved");
    let to = code.find("/// When a probability becomes a decision.").expect("Thresholds moved");
    let code: String = [&code[..from], &code[to..]]
        .concat()
        .lines()
        .filter(|line| !["use ort", "use crate::policy", "use std::path"].iter().any(|u| line.starts_with(u)))
        .map(|line| line.replacen("//!", "//", 1) + "\n")
        .collect();
    std::fs::write(format!("{out}/pickup.rs"), code).unwrap();

    // `robotd`'s look-around, on a clock the browser can give it (`Instant::now` cannot run here),
    // with its tuning and defaults from `robotd-params`.
    let source = "../upstream/microduck/robotd/src/idle_head.rs";
    println!("cargo:rerun-if-changed={source}");
    let code = std::fs::read_to_string(source).expect("the robot source in upstream/ (git submodule update --init)");
    let code = &code[..code.find("#[cfg(test)]").expect("tests moved")];
    let code = code
        .replace("use std::time::{Duration, Instant};", "use std::time::Duration;\nuse crate::glance::Instant;")
        .replace("use robotd_params::IdleParams;", "use crate::glance::IdleParams;")
        .replace("//!", "//");
    std::fs::write(format!("{out}/idle_head.rs"), code).unwrap();

    let source = "../upstream/microduck/robotd-params/src/lib.rs";
    println!("cargo:rerun-if-changed={source}");
    let code = std::fs::read_to_string(source).expect("the robot source in upstream/ (git submodule update --init)");
    let item = |start: &str| {
        let from = code.find(start).expect("IdleParams moved");
        &code[from..from + code[from..].find("\n}\n").expect("its end") + 3]
    };
    let tuning = [item("pub struct IdleParams {"), item("impl Default for IdleParams {")].concat();
    let tuning: String = tuning
        .lines()
        .filter(|line| !line.trim_start().starts_with("#["))
        .map(|line| format!("{line}\n"))
        .collect();
    std::fs::write(format!("{out}/idle_params.rs"), format!("#[derive(Debug, Clone, Copy)]\n{tuning}")).unwrap();
}
