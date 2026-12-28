// Rubric da27899, MIT (LICENSE). Made by build.js
//! What a style can change of a text, and the colors that all of them share.
use rune::{Color, Spring};
use rune::tok::Family;

/// What the app says of all the text.
#[derive(Clone, Copy)]
pub struct Theme {
    pub font: Family,
    pub size: f32,
    /// How many times the size of its text a line is high.
    pub height: f32,
    /// The space around the text.
    pub padding: f32,
    /// The widest that a line can be, if it is not of a code or of a table.
    pub widest: f32,
    /// The highest that a picture can be.
    pub picture_height: f32,
    /// How high the card of a link is, and the widest that it can be.
    pub card_height: f32,
    pub card_width: f32,
    /// How long the content of a card takes to be seen when it arrives, and the card of a link under the mouse, in seconds.
    pub time_picture: f32,
    pub time_peek: f32,
    /// How long a card takes to answer to a press.
    pub time_press: f32,
    /// How round the corners of the cards and of the list are.
    pub radius: f32,
    /// The colors when the system is light, and when it is dark.
    pub light: Colors,
    pub dark: Colors,
}

impl Default for Theme {
    fn default() -> Self {
        Self { font: Family::Sans, size: 18.0, height: 1.5, padding: 20.0, widest: f32::INFINITY, picture_height: 480.0, card_height: 112.0, card_width: 612.0, time_picture: 0.2, time_peek: 0.15, time_press: 0.12, radius: 8.0, light: Colors::new(false), dark: Colors::new(true) }
    }
}

/// A movement with no bounce, or none at all for a time that is not above 0.
pub(crate) fn movement(seconds: f32) -> Spring {
    Spring::try_new(seconds, 0.0).unwrap_or(Spring::NONE)
}

#[derive(Clone, Copy)]
pub struct Colors {
    pub back: Color,
    pub text: Color,
    pub quiet: Color,
    pub accent: Color,
    /// Of the links and the headings.
    pub strong: Color,
    pub fill: Color,
    pub line: Color,
    /// Behind what is selected. Without one it is a light `accent`.
    pub selection: Option<Color>,
    /// Behind a card. Without one it is `back`.
    pub card: Option<Color>,
    /// Of the lines that came and of the ones that went away.
    pub added: Color,
    pub removed: Color,
}

impl Colors {
    pub fn new(is_dark: bool) -> Self {
        let [added, removed] = if is_dark { [0x006f_cf85, 0x00ff_8a7a] } else { [0x001f_7a35, 0x00b3_261e] }.map(Color::srgb);
        let [back, text, quiet, accent, fill, line, strong] = if is_dark { [0x0012_1212, 0x00ee_eeee, 0x008c_8c8c, 0x007a_a7ff, 0x0026_2626, 0x003a_3a3a, 0x00ff_ffff] } else { [0x00ff_ffff, 0x0011_1111, 0x008a_8a8a, 0x0025_63eb, 0x00f2_f2f2, 0x00dc_dcdc, 0x0000_0000] }.map(Color::srgb);
        Self { back, text, quiet, accent, strong, fill, line, selection: None, card: None, added, removed }
    }
}

/// What is drawn in the place of letters that hide.
#[derive(Clone, Copy, PartialEq)]
pub enum Sign {
    Bullet,
    Box,
    Ticked,
}

#[derive(Clone)]
pub struct Style {
    /// How many times the size of the text.
    pub size: f32,
    pub weight: f32,
    pub is_italic: bool,
    pub is_mono: bool,
    pub is_struck: bool,
    pub color: Option<Color>,
    pub fill: Option<Color>,
    pub sign: Option<Sign>,
    /// Only for a whole line: a bar at its left, or a line across it while its text hides.
    pub has_bar: bool,
    pub is_rule: bool,
    /// A line of a table, and what is between two cells of it.
    pub is_row: bool,
    pub is_gap: bool,
    pub is_picture: bool,
    pub is_link: bool,
}

impl Default for Style {
    fn default() -> Self {
        Self { size: 1.0, weight: 400.0, is_italic: false, is_mono: false, is_struck: false, color: None, fill: None, sign: None, has_bar: false, is_rule: false, is_row: false, is_gap: false, is_picture: false, is_link: false }
    }
}

/// How a plugin says what a name changes. The names of a part come one after another.
pub type Styler = fn(&str, &Colors, &mut Style);
