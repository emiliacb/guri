//! How things move: the times and the curves of the page. When the person asked for less motion, Rune puts at once in its place what changes of place or size. What fades still does, but for 180 ms at most, and what closes with a curve of Rune.
use std::sync::LazyLock;

use rune::rune_json::Value;
use rune::{Anim, AnimExt, Curve, Easing, El, Spring, Transition, Vec2};

use crate::draw::is;
use crate::ui::{DRAFT, Ui, number, string};

const OUT: Easing = Easing::cubic(0.23, 1.0, 0.32, 1.0);

const fn out(seconds: f32) -> Curve {
    Curve::tween(seconds, OUT)
}

/// How far the sidebar goes, with its shadow, and how wide it is.
const FAR: f32 = 332.0;
const WIDE: f32 = 300.0;
const SLIDE: f32 = 0.476;

/// The spring of the drawers of UI SDK, which gives it to the browser as points with straight lines between them.
fn points(count: usize, at: impl Fn(f32) -> f32) -> Easing {
    let last = (count - 1) as f32;
    let spring = |x: f32| {
        let t = x * 58.0 / 120.0 * std::f32::consts::TAU / 0.34; // a point for each frame of 120, which is a bit more than it lasts
        1.0 - (1.0 + t) * (-t).exp()
    };
    Easing::Piecewise(Box::leak((0..count).map(|i| i as f32 / last).map(|x| [x, at(spring(x))]).collect()))
}

static SIDE: LazyLock<Easing> = LazyLock::new(|| points(59, |gone| if gone > 0.9985 { 1.0 } else { gone }));
static DIM: LazyLock<Easing> = LazyLock::new(|| points(30, |gone| ((gone * FAR - (FAR - WIDE)) / WIDE).max(0.0)));
static CLEAR: LazyLock<Easing> = LazyLock::new(|| points(30, |gone| (gone * FAR / WIDE).min(1.0)));

/// Nothing moves but what says so.
pub fn still(made: El) -> El {
    made.motion(Spring::NONE).hover_motion_within(Anim::INSTANT, Anim::INSTANT)
}

/// How something opens and closes. What the keys open is there at once.
pub fn enter(node: &Value, made: El, by_keys: bool, less: bool) -> El {
    let grows = |x, y| Transition::scale_anchor(0.97, Vec2::new(x, y));
    let falls = |y| Transition::asymmetric(Transition::offset(0.0, y).combined(Transition::opacity()), Transition::opacity());
    let over = |key| node.get("over").map_or("", |over| string(over, key));
    let slide = |easing: &LazyLock<Easing>| Curve::tween(SLIDE, **easing);
    let name = string(node, "enter");
    let fades = Curve::tween(0.15, Easing::Linear);
    let (how, enter, exit) = match name {
        "" => return made.transition(Transition::none()), // or Rune would fade it in
        "menu" => (grows(if over("align") == "end" { 1.0 } else { 0.0 }, if over("side") == "top" { 1.0 } else { 0.0 }), out(0.15), out(0.1)),
        "dialog" => (grows(0.5, 0.5), out(0.2), out(0.125)),
        "line" => (falls(-6.0), out(0.15), Curve::Instant),
        "card" => (falls(-6.0), out(0.2), Curve::Instant),
        "notice" => (falls(-12.0), out(0.2), out(0.125)),
        "question" => (falls(6.0), out(0.2), Curve::Instant),
        "side" | "dim" if less => (Transition::opacity(), fades, fades),
        "left" | "right" => {
            let away = if less { Transition::opacity() } else { Transition::offset(number(node.get("w")).unwrap_or(0.0) * if name == "left" { -1.0 } else { 1.0 }, 0.0).fade_last(0.001) };
            let how = if is(node, "there") { Transition::asymmetric(Transition::none(), away) } else { away };
            let curve = if less { fades } else { out(0.2) };
            return made.paint_order(1).transition(how).transition_motion(if by_keys || is(node, "there") { Anim::INSTANT } else { curve.into() }, if by_keys { Anim::INSTANT } else { curve.into() });
        }
        "side" => (Transition::offset(FAR, 0.0).fade_last(0.001), slide(&SIDE), slide(&SIDE)),
        "dim" => (Transition::opacity(), slide(&DIM), slide(&CLEAR)),
        _ => (Transition::opacity(), out(0.2), out(0.125)),
    };
    let made = made.transition(if less { Transition::opacity() } else { how });
    if by_keys && name != "notice" { made.transition_motion(Anim::INSTANT, Anim::INSTANT) } else { made.transition_motion(enter.preserve_reduced_easing(), exit) }
}

/// What changes while it is there: where a line of a list is, how much something is turned or moved to the right, and whether it is seen, which can be while a field has the keys.
pub fn change(node: &Value, mut made: El, ui: &Ui, less: bool) -> El {
    let curve = |to: Anim| if ui.by_keys { Anim::INSTANT } else { to };
    let slow = Curve::tween(0.15, Easing::EASE).preserve_reduced_easing();
    match string(node, "enter") {
        "line" => made = made.frame_motion(curve(out(0.15).into())),
        "card" => made = made.frame_motion(curve(out(0.2).into())).matched(string(node, "key")).matched_motion(curve(out(0.2).into())),
        _ => {}
    }
    if let Some(turn) = number(node.get("turn")) {
        made = made.animated_changes().rotate(turn.to_radians()).rotate_motion(curve(out(0.15).into())); // also in a list that is there at once
    }
    if let Some(x) = number(node.get("x")) {
        made = made.offset(x, 0.0).offset_motion(curve(out(number(node.get("lasts")).unwrap_or(180.0) / 1000.0).into()));
    }
    if let Some(y) = number(node.get("y")) {
        made = made.offset(0.0, y).offset_motion(Anim::INSTANT).paint_order(1);
    }
    if let Some(shown) = node.get("shown").and_then(Value::as_bool) {
        made = made.opacity(f32::from(shown)).opacity_motion(curve(slow));
    }
    if let Some(field) = node.get("with").and_then(Value::as_str) {
        made = made.opacity(f32::from(ui.fields.get(field).map_or(field == DRAFT && ui.in_draft, |field| field.edit.focused))).opacity_motion(slow);
    }
    if !less && node.get("sinks").and_then(Value::as_bool) == Some(true) {
        made = made.press_scale(0.97).press_motion(out(0.16), out(0.16));
    }
    made
}
