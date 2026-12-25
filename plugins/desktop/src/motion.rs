//! How things move: the times and the curves of the page. Rune takes away by itself what moves from its place when the person asked for less motion.
use rune::rune_json::Value;
use rune::{Anim, Curve, Easing, El, Spring, Transition, Vec2};

use crate::ui::string;

const OUT: Easing = Easing::cubic(0.23, 1.0, 0.32, 1.0);

const fn out(seconds: f32) -> Curve {
    Curve::tween(seconds, OUT)
}

/// Nothing moves but what says so.
pub fn still(made: El) -> El {
    made.motion(Spring::NONE).hover_motion_within(Anim::INSTANT, Anim::INSTANT)
}

/// How something opens and closes. What the keys open is there at once.
pub fn enter(node: &Value, made: El, by_keys: bool) -> El {
    let grows = |x, y| Transition::scale_anchor(0.97, Vec2::new(x, y));
    let over = |key| node.get("over").map_or("", |over| string(over, key));
    let (how, enter, exit) = match string(node, "enter") {
        "menu" => (grows(if over("align") == "end" { 1.0 } else { 0.0 }, if over("side") == "top" { 1.0 } else { 0.0 }), out(0.15), out(0.1)),
        _ => return made.transition(Transition::none()), // or Rune would fade it in
    };
    let made = made.transition(how);
    if by_keys { made.transition_motion(Anim::INSTANT, Anim::INSTANT) } else { made.transition_motion(enter, exit) }
}
