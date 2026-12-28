//! How the help of what is under the mouse looks.
use rune::{Color, HelpLook, TextStyle};

use crate::draw::shadows::shadows;
use crate::ui::Ui;

pub fn tooltip(ui: &Ui, dark: bool, less: bool) -> HelpLook {
    let color = |name: &str| ui.color(name, 7, dark);
    HelpLook::system(dark)
        .fill(color("back"))
        .ink(color("text"))
        .ring(1.0, color("line"))
        .radius(6.0)
        .padding(10.0, 5.0)
        .font(TextStyle::new(12.5, 400.0).lh(18.0))
        .max_width(Some(320.0))
        .keycaps(Color::srgb(0).alpha(0.0), color("quiet"), TextStyle::new(11.5, 400.0).lh(18.0), false)
        .keycap_shape(18.0, 0.0, 0.0, 0.0, 7.0)
        .shadows(shadows("floating", color))
        .margin(8.0)
        .delay(0.6)
        .on_focus(true)
        .skip_delay(0.4)
        .fade(0.125, 0.125, if less { 1.0 } else { 0.97 })
}
