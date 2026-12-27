//! How the help of what is under the mouse looks.
use rune::{Color, HelpLook, Shadow, TextStyle};

use crate::ui::Ui;

pub fn tooltip(ui: &Ui, dark: bool, less: bool) -> HelpLook {
    let color = |name: &str| ui.color(name, dark);
    HelpLook::system(dark)
        .fill(color("raised"))
        .ink(color("text"))
        .ring(1.0, color("line"))
        .radius(6.0)
        .padding(10.0, 5.0)
        .font(TextStyle::new(12.5, 400.0).lh(18.0))
        .max_width(Some(320.0))
        .keycaps(Color::srgb(0).alpha(0.0), color("quiet"), TextStyle::new(11.5, 400.0).lh(18.0), false)
        .keycap_shape(18.0, 0.0, 0.0, 0.0, 7.0)
        .shadows([Shadow { x: 0.0, y: 4.0, blur: 14.0, spread: 0.0, color: Color::srgb(0).alpha(0.14), inset: false }])
        .margin(8.0)
        .delay(0.6)
        .on_focus(true)
        .skip_delay(0.4)
        .fade(0.125, 0.125, if less { 1.0 } else { 0.97 })
}
