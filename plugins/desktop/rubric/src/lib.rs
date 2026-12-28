// Rubric ee23bc64f8abe8be5e2ccad211fd28656282e805, MIT (LICENSE). Made by build.js
//! The editor in a window drawn with Rune.
pub mod cards;
mod code;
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
