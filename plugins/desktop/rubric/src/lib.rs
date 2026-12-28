// Rubric da27899, MIT (LICENSE). Made by build.js
//! The editor in a window drawn with Rune.
pub mod cards;
pub mod changes;
mod code;
pub mod field;
pub mod given;
mod grid;
pub mod markdown;
pub mod note;
pub mod options;
pub mod peek;
pub mod style;
mod tools;
#[cfg(not(has_core))]
#[path = "../without.rs"]
mod without;

/// Whether there is an editor for this computer.
pub const HAS_CORE: bool = cfg!(has_core);
