//! What is under what is nearer, and inside what is sunk.
use rune::{Color, Shadow};

/// The ones of page.css, by their names: what is nearer has the light on its upper edge and more below it, and what is sunk has its shadow inside.
pub fn shadows(name: &str, color: impl Fn(&str) -> Color) -> Vec<Shadow> {
    let made = |y, blur, spread, name: &str, inset| Shadow { x: 0.0, y, blur, spread, color: color(name), inset };
    let rim = made(1.0, 0.0, 0.0, "rim", true);
    match name {
        "low" => vec![rim, made(1.0, 2.0, 0.0, "dim", false), made(3.0, 8.0, 0.0, "dim", false)],
        "floating" => vec![rim, made(2.0, 5.0, 0.0, "dim", false), made(14.0, 36.0, 0.0, "deep", false)],
        "panel" => vec![rim, made(1.0, 3.0, 0.0, "dim", false)],
        "sunk" => vec![made(0.0, 0.0, 1.0, "line", true), made(1.0, 3.0, 0.0, "dim", true)],
        "knob" => vec![made(1.0, 2.0, 0.0, "dim", false)],
        "dot" => vec![made(1.0, 3.0, 0.0, "deep", false)],
        "up" => vec![Shadow { y: 2.0, ..rim }, Shadow { y: -10.0, ..made(0.0, 24.0, -12.0, "deep", false) }],
        "asks" => vec![made(3.0, 10.0, 0.0, "dim", false)],
        _ => vec![made(8.0, 30.0, 0.0, "deep", false)],
    }
}
