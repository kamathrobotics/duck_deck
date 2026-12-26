//! Finds 36h11 AprilTags in a grey picture and says where their corners are from the camera.

use std::cell::RefCell;

use kornia_3d::camera::PinholeCamera;
use kornia_apriltag::{AprilTagDecoder, DecodeTagsConfig, family::{TagFamily, TagFamilyKind}};
use kornia_image::{Image, ImageSize};

#[derive(Default)]
struct State {
    pixels: Vec<u8>,
    decoder: Option<(usize, usize, AprilTagDecoder)>,
    found: Vec<f64>,
}

thread_local!(static STATE: RefCell<State> = RefCell::default());

/// Room for one grey picture, a byte a pixel.
#[unsafe(no_mangle)]
pub extern "C" fn input(length: usize) -> *mut u8 {
    STATE.with_borrow_mut(|s| {
        s.pixels.resize(length, 0);
        s.pixels.as_mut_ptr()
    })
}

/// The 6×6 code and border of tag `id` as 64 bits, row by row from the top left, 1 is white.
#[unsafe(no_mangle)]
pub extern "C" fn cells(id: u32) -> u64 {
    let Ok(family) = TagFamily::tag36_h11() else { return 0 };
    let Some(&code) = family.code_data.get(id as usize) else { return 0 };
    (0..family.nbits)
        .filter(|k| code >> (family.nbits - 1 - k) & 1 == 1)
        .fold(0, |all, k| all | 1u64 << (family.bit_y[k] as u32 * 8 + family.bit_x[k] as u32))
}

/// Looks at the picture. Returns how many tags it found; `found` then holds 13 numbers each:
/// the id and four corners `x, y, z` in the camera's frame (x right, y down, z ahead), metres,
/// in the tag's own order: top right, bottom right, bottom left, top left.
#[unsafe(no_mangle)]
pub extern "C" fn detect(width: usize, height: usize, f: f64, size_m: f64) -> usize {
    STATE.with_borrow_mut(|s| {
        s.found.clear();
        let size = ImageSize { width, height };
        let Ok(picture) = Image::<u8, 1>::from_size_slice(size, &s.pixels) else { return 0 };
        if s.decoder.as_ref().is_none_or(|d| (d.0, d.1) != (width, height)) {
            let Ok(config) = DecodeTagsConfig::new(vec![TagFamilyKind::Tag36H11]) else { return 0 };
            let Ok(decoder) = AprilTagDecoder::new(config, size) else { return 0 };
            s.decoder = Some((width, height, decoder));
        }
        let decoder = &mut s.decoder.as_mut().expect("set above").2;
        decoder.clear();
        let Ok(found) = decoder.decode(&picture) else { return 0 };
        let lens = PinholeCamera { fx: f, fy: f, cx: width as f64 / 2.0, cy: height as f64 / 2.0, k1: 0.0, k2: 0.0, p1: 0.0, p2: 0.0 };
        let half = size_m / 2.0;
        for mut tag in found {
            if tag.hamming > 0 {
                continue;
            }
            // kornia 0.2.0 turns the homography to the tag's own orientation and leaves the corner
            // list in the picture's, so take the corners from the homography, in the tag's order.
            let corners = [(1.0, -1.0), (1.0, 1.0), (-1.0, 1.0), (-1.0, -1.0)]
                .map(|(x, y)| tag.quad.homography_project(x, y));
            tag.quad.corners = corners;
            let Ok(pose) = tag.estimate_pose(&lens, size_m, 50) else { continue };
            s.found.push(f64::from(tag.id));
            for (x, y) in [(1.0, -1.0), (1.0, 1.0), (-1.0, 1.0), (-1.0, -1.0)] {
                let at = pose.best.pose.rotation
                    * kornia_3d_vec(x * half, y * half)
                    + pose.best.pose.translation;
                s.found.extend([at.x, at.y, at.z]);
            }
        }
        s.found.len() / 13
    })
}

fn kornia_3d_vec(x: f64, y: f64) -> kornia_algebra::Vec3F64 {
    kornia_algebra::Vec3F64::new(x, y, 0.0)
}

#[unsafe(no_mangle)]
pub extern "C" fn found() -> *const f64 {
    STATE.with_borrow(|s| s.found.as_ptr())
}

// `kornia-3d` links `getrandom`, which has no source of randomness in a bare WebAssembly module.
// Nothing here draws a random number, so the call answers "unsupported".
#[unsafe(no_mangle)]
unsafe extern "Rust" fn __getrandom_v03_custom(_: *mut u8, _: usize) -> Result<(), getrandom::Error> {
    Err(getrandom::Error::UNSUPPORTED)
}
