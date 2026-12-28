// Rubric ae403653c1e87f3a598aba6b264c5a016644677a, MIT (LICENSE). Made by build.js
//! How the styles of Markdown are drawn in a window. In a page it is markdown.css.
use crate::style::{Colors, Sign, Style};

pub fn style(name: &str, colors: &Colors, style: &mut Style) {
    match name {
        "heading-1" => heading(style, 1.6),
        "heading-2" => heading(style, 1.4),
        "heading-3" => heading(style, 1.2),
        "heading-4" => heading(style, 1.1),
        "heading-5" => heading(style, 1.0),
        "heading-6" => heading(style, 0.9),
        "quote" => style.has_bar = true,
        "fence" => {
            style.is_mono = true;
            style.fill = Some(colors.fill);
        }
        "rule" => style.is_rule = true,
        "bold" => style.weight = 650.0,
        "italic" => style.is_italic = true,
        "strike" => style.is_struck = true,
        "code" => {
            style.is_mono = true;
            style.size *= 0.88;
            style.fill = Some(colors.fill);
        }
        "link" => {
            style.color = Some(colors.strong);
            style.is_link = true;
        }
        "table" => style.is_row = true,
        "header" => style.weight = 650.0,
        "picture" => style.is_picture = true,
        "bar" => {
            style.color = Some(colors.quiet);
            style.is_gap = true;
        }
        "mark" | "number" => style.color = Some(colors.quiet),
        "bullet" => {
            style.color = Some(colors.quiet);
            style.sign = Some(Sign::Bullet);
        }
        "task" => {
            style.color = Some(colors.quiet);
            style.sign = Some(Sign::Box);
        }
        "done" if style.sign.is_some() => style.sign = Some(Sign::Ticked),
        "done" => {
            style.color = Some(colors.quiet);
            style.is_struck = true;
        }
        _ => {}
    }
    if name.starts_with("heading-") {
        style.color = Some(colors.strong);
    }
}

/// The size is of all the line, so it keeps its height when its marks hide.
fn heading(style: &mut Style, size: f32) {
    style.size = size;
    style.weight = 650.0;
}
