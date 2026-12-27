// Rubric 14ee71d8b916ef9b4bf7d3920f917a7dc1d31180, MIT (LICENSE). Made by build.js
//! The editor in a window drawn with Rune.
pub mod cards;
pub mod field;
pub mod given;
pub mod markdown;
pub mod note;
pub mod options;
pub mod peek;
pub mod style;
#[cfg(not(has_core))]
#[path = "../without.rs"]
mod without;

/// Whether there is an editor for this computer.
pub const HAS_CORE: bool = cfg!(has_core);
