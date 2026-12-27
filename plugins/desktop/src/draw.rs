//! Makes the elements of the trees that the plugin sends. The names that a node can have are in elements.js.
use std::cell::Cell;

use rune::rune_json::{Value, json};
use rune::{Align, Anim, AnimExt, CaretStyle, Color, Cursor, Curve, Cx, Cycle, Easing, El, GridTrack, HelpLook, Image, KeyEvent, Link, ScrollFade, ScrollSpec, Shadow, Side, Span, SpanBox, SurfaceFit, TextDecoration, TextStyle, Transition, Tx};

use rubric_window::{HAS_CORE, cards, field::{self, HasField}};

use crate::chord::chord;
use crate::drag;
use crate::motion;
use crate::ui::{DRAFT, NOTE, Ui, act, files, number, say, string};

/// To 0.35 and back with "ease-in-out", because between two stops it goes straight.
const PULSE: Cycle = Cycle { period: 1.6, phase: 0.0, stops: &[(0.0, 1.000), (0.0625, 0.980), (0.125, 0.916), (0.1875, 0.810), (0.25, 0.675), (0.3125, 0.540), (0.375, 0.434), (0.4375, 0.370), (0.5, 0.350), (0.5625, 0.370), (0.625, 0.434), (0.6875, 0.540), (0.75, 0.675), (0.8125, 0.810), (0.875, 0.916), (0.9375, 0.980), (1.0, 1.000)], still: 1.0, fps: 20.0 };

/// What a code has at each side, for each point of its letter.
const CODE_SIDE: f32 = 0.3045;

/// How far out of the window something is asked for, in points.
const NEAR: f32 = 1000.0;

struct Drawing<'a> {
    ui: &'a Ui,
    /// The field of Rubric, until the node that it goes in is drawn.
    note: &'a Cell<Option<El>>,
    dark: bool,
    /// Whether the person asked for less motion.
    less: bool,
    /// Whether a click takes the keys, and Tab goes on from it.
    clicks: bool,
    /// Whether the arrows are on the group that it draws, which is then as with the mouse over it.
    chosen: bool,
    /// The key of that group. What it only shows with the mouse over it is also seen while the keyboard focuses it.
    group: &'a str,
}

pub fn view(ui: &Ui, cx: &mut Cx<Ui>) -> El {
    let dark = cx.system_dark();
    let width = cx.window_width();
    if ui.width.replace(width) != width {
        say(json!({ "width": f64::from(width) }));
    }
    ui.tell_formats();
    ui.draft.hides_cursor.set(ui.is_away && ui.by_keys);
    let note = Cell::new(Some(field::view(ui, cx)));
    let drawing = Drawing { ui, note: &note, dark, chosen: false, group: "", less: cx.system_reduced_motion(), clicks: ui.parts.get("root").is_some_and(|root| is(root, "clicks")) };
    cx.help_look(drawing.tooltip());
    cx.focus_ring(2.0, 1.0, drawing.color("accent"));
    if drawing.clicks {
        cx.web_focus();
    }
    let back = if ui.light.is_empty() { Color::srgb(if dark { 0x0019_1816 } else { 0x00ff_ffff }) } else { drawing.color("back") };
    motion::still(rune::col()).key("window").w_full().h_full().fill(back).child(rune::col().key("under").w_full().h_full().child(drawing.part("root"))).children(ui.parts.get("over").map(|over| drawing.node(over).key("over")))
}

fn children(node: &Value) -> &[Value] {
    node.get("in").and_then(Value::as_array).unwrap_or(&[])
}

pub fn is(node: &Value, key: &str) -> bool {
    node.get(key).and_then(Value::as_bool) == Some(true)
}

/// What changes how wide a run is.
fn span_of(run: &Value, from: usize, to: usize, size: f32) -> Span {
    let mut span = Span::new(from, to);
    if let Some(weight) = number(run.get("weight")) {
        span = span.weight(weight);
    }
    if is(run, "italic") {
        span = span.italic();
    }
    if is(run, "mono") { span.mono().size(size * 0.87) } else { span }
}

fn side(name: &str) -> Side {
    match name {
        "top" => Side::Top,
        "left" => Side::Left,
        "right" => Side::Right,
        _ => Side::Bottom,
    }
}

fn align(name: &str) -> Align {
    match name {
        "end" => Align::End,
        "center" => Align::Center,
        _ => Align::Start,
    }
}

impl Drawing<'_> {
    fn color(&self, name: &str) -> Color {
        self.ui.color(name, self.dark)
    }

    fn tooltip(&self) -> HelpLook {
        HelpLook::system(self.dark)
            .fill(self.color("raised"))
            .ink(self.color("text"))
            .ring(1.0, self.color("line"))
            .radius(7.0)
            .padding(10.0, 5.0)
            .font(TextStyle::new(12.5, 400.0).lh(18.0))
            .max_width(Some(320.0))
            .keycaps(Color::srgb(0).alpha(0.0), self.color("quiet"), TextStyle::new(11.5, 400.0).lh(18.0), false)
            .keycap_shape(18.0, 0.0, 0.0, 0.0, 7.0)
            .shadows([Shadow { x: 0.0, y: 4.0, blur: 14.0, spread: 0.0, color: Color::srgb(0).alpha(0.14), inset: false }])
            .margin(8.0)
            .delay(0.6)
            .on_focus(true)
            .skip_delay(0.4)
            .fade(0.125, 0.125, if self.less { 1.0 } else { 0.97 })
    }

    fn part(&self, name: &str) -> El {
        self.ui.parts.get(name).map_or_else(rune::el, |tree| self.node(tree))
    }

    fn font(&self, node: &Value) -> TextStyle {
        let size = number(node.get("size")).unwrap_or(14.0);
        let mut font = TextStyle::new(size, number(node.get("weight")).unwrap_or(400.0)).lh(number(node.get("line")).unwrap_or(size * 1.5)).tracking(size * number(node.get("track")).unwrap_or(0.0));
        if is(node, "tabular") {
            font = font.features("'tnum' 1");
        }
        if is(node, "mono") {
            font = font.mono();
        }
        if is(node, "italic") { font.italic() } else { font }
    }

    /// A text whose runs can be bold, code or a link.
    fn runs(&self, runs: &[Value], size: f32) -> El {
        let mut text = String::new();
        let mut spans = Vec::new();
        let mut strikes = Vec::new();
        let mut links = Vec::new();
        let mut boxes = Vec::new();
        let mut lines = Vec::new();
        for run in runs {
            let from = text.len();
            text.push_str(string(run, "s"));
            let to = text.len();
            let mut span = span_of(run, from, to, size);
            if let Some(color) = run.get("color").and_then(Value::as_str) {
                span = span.color(self.color(color));
            }
            if let Some(color) = run.get("fill").and_then(Value::as_str) {
                boxes.push((from..to, SpanBox::new().bg(self.color(color)).pad(size * CODE_SIDE).vpad(size * 0.087).radius(5.0)));
            }
            if is(run, "strike") {
                strikes.push((from, to, None));
            }
            if let Some(color) = run.get("under").and_then(Value::as_str) {
                let line = TextDecoration::underline(from..to).color(self.color(color));
                let line = if is(run, "thick") { line.thickness(size / 10.0).offset(1.0) } else { line.thickness(1.0).offset(0.5) };
                lines.push(if is(run, "dashed") { line.dashed() } else { line });
            }
            if let Some(what) = run.get("do") {
                let link = Link::new(from..to, what.to_string());
                links.push(if let Some(help) = run.get("help").and_then(Value::as_str) { link.help(help) } else { link });
            }
            spans.push(span);
        }
        let mut made = rune::rich(text, spans).strikes(strikes).span_boxes(boxes).text_decorations(lines);
        let has_links = !links.is_empty();
        for link in links {
            made = made.link(link);
        }
        if has_links {
            made = made.on_link(|_: &mut Ui, what: &str, _: &mut Tx| if let Ok(what) = rune::rune_json::parse_owned(what) { act(&what) });
        }
        made
    }

    /// As large as the node says, or smaller with the same shape where it does not fit.
    fn image(&self, node: &Value, image: Option<&Image>) -> El {
        let made = rune::el().aspect_fit(number(node.get("maxw")).unwrap_or(1.0) / number(node.get("maxh")).unwrap_or(1.0));
        if let Some(image) = image { made.pixels_fit(image.pixels(), SurfaceFit::Fit) } else { made }
    }

    fn field(&self, node: &Value) -> El {
        let name = string(node, "key").to_string();
        let Some(field) = self.ui.fields.get(&name).or_else(|| self.ui.gone.get(&name)) else { return rune::el() };
        // What is picked is as tall as a line, and the caret is shorter than it. The page has both of the same height.
        let (from, to) = field.edit.range();
        let font = if from == to && !is(node, "long") { self.font(node).lh(number(node.get("size")).unwrap_or(14.0) * 1.5) } else { self.font(node) };
        let color = |usual| self.color(if string(node, "color") == "bad" { "bad" } else { usual });
        let mut made = rune::text_input(&field.edit, font).placeholder(string(node, "hint"), color("quiet")).caret(color("accent"), self.color("picked")).caret_blink(!self.ui.headless).caret_style(CaretStyle::new().width(1.0));
        if is(node, "away") && self.ui.by_keys {
            made = made.caret(Color::srgb(0).alpha(0.0), self.color("picked"));
        }
        if !is(node, "long") {
            made = made.single_line();
        }
        if is(node, "secret") {
            made = made.secure();
        }
        let (edited, typed) = (name.clone(), name.clone());
        made = made.on_edit_opt(move |ui: &mut Ui| ui.fields.get_mut(&edited).map(|field| &mut field.edit)).on_input_change(move |ui: &mut Ui, _| ui.typed(&typed));
        if name == NOTE {
            made = made.on_focus_change(|_: &mut Ui, is_focused, _: &mut Tx| say(json!({ "within": is_focused })));
        }
        if let Some(what) = node.get("submit").cloned() {
            made = made.on_submit(move |_: &mut Ui, _| act(&what));
        }
        made
    }

    /// The rows of a table, with each column as wide as in a browser: its longest word, and a part of the room that is left, as large as what it needs to be in one line.
    fn rows(&self, node: &Value) -> (GridTrack, Vec<El>) {
        let rows = children(node).chunks(number(node.get("columns")).map_or(1, |columns| columns.max(1.0) as usize));
        let mut widths = vec![(0.0_f32, 0.0_f32); rows.clone().next().map_or(0, <[Value]>::len)];
        for cells in rows.clone() {
            for (cell, width) in cells.iter().zip(&mut widths) {
                let (least, most) = self.widths(cell);
                *width = (width.0.max(least), width.1.max(most));
            }
        }
        let (least, most) = widths.iter().fold((0.0, 0.0), |(least, most), one| (least + one.0, most + one.1));
        let row = |cells: &[Value]| rune::row().children(cells.iter().zip(&widths).map(|(cell, (least, most))| self.node(cell).grow(most - least).flex_basis(*least).min_w(*least)));
        (GridTrack::minmax(GridTrack::fixed(least), GridTrack::fixed(most)), rows.map(row).collect())
    }

    /// Of a cell: with its longest word, and in one line or as wide as it can be.
    fn widths(&self, cell: &Value) -> (f32, f32) {
        let Some(written) = children(cell).first() else { return (0.0, 0.0) };
        let size = number(written.get("size")).unwrap_or(14.0);
        let (mut text, mut spans, mut side) = (String::new(), Vec::new(), number(cell.get("pr")).unwrap_or(0.0));
        for run in written.get("runs").and_then(Value::as_array).unwrap_or(&[]) {
            let from = text.len();
            text.push_str(string(run, "s"));
            spans.push(span_of(run, from, text.len(), size));
            if run.get("fill").is_some() {
                side += size * CODE_SIDE * 2.0;
            }
        }
        let (word, line) = rune::text::content_widths(&text, &spans, self.font(written));
        let least = if is(written, "anywhere") { 0.0 } else { word + side }.max(number(cell.get("minw")).unwrap_or(0.0));
        (least, (line + side).min(450.0).max(least))
    }

    fn node(&self, node: &Value) -> El {
        let size = number(node.get("size")).unwrap_or(14.0);
        let made = match string(node, "t") {
            "part" => self.part(string(node, "name")),
            "row" => rune::row(),
            "text" => match node.get("runs").and_then(Value::as_array) {
                Some(runs) => self.runs(runs, size).font(self.font(node)),
                None => rune::text(string(node, "s").to_string()).font(self.font(node)),
            },
            "field" if !HAS_CORE || string(node, "key") != DRAFT => self.field(node),
            "field" | "note" => self.note.take().unwrap_or_else(rune::el).label(string(node, "label").to_string()),
            "card" => {
                let theme = &self.ui.note.theme;
                let below = cards::Below { path: string(node, "path").into(), words: string(node, "words").into(), target: string(node, "target").into() };
                cards::draw::<Ui>(self.ui.field(), below, if self.dark { &theme.dark } else { &theme.light }, false)
            }
            "icon" => match self.ui.icons.get(string(node, "name")) {
                Some(icon) => rune::icon(icon, size),
                None => rune::el().size(size, size),
            },
            "image" => {
                let image = self.ui.images.get(string(node, "name"));
                if let (Some(_), Some(name)) = (image.and_then(Image::error), node.get("instead")) {
                    return self.node(name);
                }
                self.image(node, image)
            }
            "table" => {
                let (track, rows) = self.rows(node);
                return self.press(node, self.look(node, self.lay(node, rune::el().grid_columns(&[track])))).children(rows);
            }
            _ => rune::col(),
        };
        let made = self.press(node, self.look(node, self.lay(node, made)));
        let inside = if is(node, "group") { Drawing { chosen: (is(node, "ring") || is(node, "chosen")) && self.ui.by_keys, group: string(node, "key"), ..*self } } else { Drawing { ..*self } };
        made.children(children(node).iter().map(|child| inside.node(child)))
    }

    fn lay(&self, node: &Value, mut made: El) -> El {
        if let Some(key) = node.get("key").and_then(Value::as_str) {
            made = made.key(key.to_string());
        }
        for (name, value) in node.as_object().unwrap_or(&[]) {
            if let Some(n) = value.as_f64().map(|n| n as f32) {
                made = match name.as_str() {
                    "w" => made.w(n),
                    "h" => made.h(n),
                    "minw" => made.min_w(n),
                    "minh" => made.min_h(n),
                    "maxw" => made.max_w(n),
                    "maxh" => made.max_h(n),
                    "pad" => made.padding(n),
                    "gap" => made.gap(n),
                    "basis" => made.flex_basis(n),
                    "grow" => made.grow(n),
                    "radius" => made.radius(n),
                    "opacity" => made.opacity(n),
                    "lines" => made.max_lines(n as usize),
                    "level" => made.level(n as u32),
                    _ => made,
                };
            } else if value.as_bool() == Some(true) {
                made = match name.as_str() {
                    "wide" => made.w_full(),
                    "tall" => made.h_full(),
                    "whole" => made.min_h_frac(1.0),
                    "pulse" => made.cycle(PULSE),
                    "shrink" => made.shrink().min_w(0.0),
                    "center" => made.center(),
                    "middle" => made.items_center(),
                    "baseline" => made.items_baseline(),
                    "end" => made.justify_end(),
                    "between" => made.justify_between(),
                    "flow" => made.flex_wrap(),
                    "wrap" => if is(node, "pretty") { made.wrap() } else { made.wrap().wrap_greedy() },
                    "anywhere" => made.wrap_anywhere(),
                    "mid" => made.align(Align::Center),
                    "right" => made.align(Align::End),
                    "cut" => made.truncate(),
                    "clips" => made.clip_rounded(0.0),
                    _ => made,
                };
            }
        }
        // After "pad", because each one is for some sides only.
        for (name, apply) in [("px", El::px as fn(El, f32) -> El), ("py", El::py), ("pt", El::pt), ("pb", El::pb), ("pl", El::pl), ("pr", El::pr)] {
            if let Some(n) = number(node.get(name)) {
                made = apply(made, n);
            }
        }
        if let Some(corners) = node.get("radius").and_then(Value::as_array) {
            made = made.corners([0, 1, 2, 3].map(|i| number(corners.get(i)).unwrap_or(0.0)));
        }
        if let Some(at) = node.get("pin").and_then(Value::as_array) {
            let side = |i: usize| number(at.get(i));
            made = made.pin(side(3), side(0), side(1), side(2));
        }
        if let Some(key) = node.get("behind").and_then(Value::as_str) {
            made = made.anchored_backdrop(key.to_string()).hover_passes_below();
        }
        if let Some(over) = node.get("over") {
            let (key, side, align, gap) = (string(over, "key"), side(string(over, "side")), align(string(over, "align")), number(over.get("gap")).unwrap_or(6.0));
            made = if key == "selection" { made.anchored_rect(self.ui.selected.get(), side, align, gap) } else { made.anchored(key.to_string(), side, align, gap) };
            made = made.on_press(|_: &mut Ui| {}).focusable(false).preserve_focus_on_press(true); // or a click where it has nothing would be of what is behind
        }
        let (made, fade) = match string(node, "scroll") {
            "y" => (made.scroll(ScrollSpec::default()).min_h(0.0), 24.0),
            "end" => (made.scroll(ScrollSpec::stick_bottom()).min_h(0.0), 24.0),
            "x" => (made.scroll_x().min_w(0.0), 16.0),
            "xy" => (made.scroll_xy().min_w(0.0).min_h(0.0), 24.0),
            _ => return made,
        };
        made.scroll_fade(ScrollFade::feather(fade)).scroll_margin(fade + f32::from(u8::from(node.get("border").is_some()))).scroll_mouse_drag(is(node, "drags"))
    }

    fn look(&self, node: &Value, mut made: El) -> El {
        let color = |name: &str| node.get(name).and_then(Value::as_str).map(|name| self.color(name));
        if let Some(fill) = color("fill") {
            made = made.fill(fill);
        }
        if let Some(fill) = color("hover") {
            made = made.hover_fill(fill);
        }
        if let Some(from) = color("fading") {
            made = made.gradient(from, from.alpha(0.0));
        }
        if let Some(ink) = color("color") {
            made = made.color(ink);
        }
        if let Some(line) = color("border") {
            made = made.border(number(node.get("thick")).unwrap_or(1.0), line);
        }
        if let Some(line) = color("focused") {
            made = made.focus_within_ring(1.0, -1.0, line).focus_within_ring_except(string(node, "except"));
        }
        if let Some(line) = color("glow") {
            made = made.focus_within_ring(3.0, 0.0, line);
        }
        if let Some(sides) = node.get("sides").and_then(Value::as_array) {
            made = made.border_sides([0, 1, 2, 3].map(|i| number(sides.get(i)).unwrap_or(0.0)), color("color").unwrap_or_else(|| self.color("line")));
        }
        if is(node, "ring") && self.ui.by_keys {
            made = made.border_sides([0.0; 4], self.color("line")).border(2.0, self.color("accent"));
            if is(node, "group") && node.get("fill").is_none() {
                made = made.fill(self.color("hover"));
            }
        }
        if let Some(line) = color("edge") {
            made = made.hover_border(line);
        }
        if let Some(ink) = color("lit") {
            made = if self.chosen { made.color(ink) } else { made.group_color(ink) };
        }
        if let Some([y, blur, light, dark]) = node.get("shadow").and_then(Value::as_array).map(|shadow| [0, 1, 2, 3].map(|i| number(shadow.get(i)).unwrap_or(0.0))) {
            made = made.shadow(y, blur, Color::srgb(0).alpha(if self.dark { dark } else { light }));
        }
        if is(node, "select") {
            made = made.selectable(true).selection_color(self.color("picked"));
        }
        if node.get("cuts").and_then(Value::as_bool).is_some_and(|cuts| cuts || self.ui.by_keys) {
            made = made.child_exit(Transition::none()).child_exit_motion(Anim::INSTANT);
        }
        if let Some(moves) = node.get("moves").and_then(Value::as_bool) {
            made = made.mount_whole();
            if !moves {
                made = made.instant_changes();
            }
        }
        if is(node, "together") {
            made = made.selection_group(true);
        }
        if is(node, "group") {
            made = made.hover_group_pointer();
        }
        if is(node, "hovered") && !self.chosen {
            made = made.group_opacity(0.0, 1.0).group_focus_within(self.group.to_string());
            if let Some(ms) = number(node.get("fades")) {
                let slow = Curve::tween(ms / 1000.0, Easing::EASE).preserve_reduced_easing();
                made = made.group_motion(slow, slow);
            }
        }
        if is(node, "unhovered") {
            made = if self.chosen { made.opacity(0.0) } else { made.group_opacity(1.0, 0.0) };
        }
        if is(node, "keyed") && !self.ui.by_keys {
            made = made.opacity(0.0);
        }
        made = motion::change(node, motion::enter(node, made, self.ui.by_keys, self.less), self.ui, self.less);
        if let Some(help) = node.get("help").and_then(Value::as_str) {
            made = made.help(help.to_string());
            if let Some(keys) = node.get("helpkeys").and_then(Value::as_array) {
                made = made.help_keys(keys.iter().filter_map(Value::as_str).map(str::to_string));
            }
        }
        if is(node, "drag") { made.window_drag() } else if is(node, "drags") { made.hit() } else { made }
    }

    fn press(&self, node: &Value, mut made: El) -> El {
        if let Some(role) = node.get("role").and_then(Value::as_str) {
            // Rune keeps the role for as long as the app runs, and these are all of them.
            const ROLES: [&str; 18] = ["menu", "menuitem", "button", "link", "heading", "switch", "radio", "checkbox", "tab", "navigation", "main", "complementary", "article", "list", "listitem", "option", "dialog", "status"];
            if let Some(known) = ROLES.into_iter().find(|known| *known == role) {
                made = made.role(known);
            }
        }
        if let Some(label) = node.get("label").and_then(Value::as_str) {
            made = made.label(label.to_string());
        }
        if let Some(on) = node.get("checked").and_then(Value::as_bool) {
            made = made.checked(on);
        }
        if let Some(on) = node.get("expanded").and_then(Value::as_bool) {
            made = made.expanded(on);
        }
        if is(node, "off") {
            return made.disabled(true);
        }
        if let Some(what) = node.get("do").cloned() {
            made = made.on_press(move |ui: &mut Ui| {
                ui.by_keys = false;
                act(&what);
            }).cursor(Cursor::Pointer).press_on_return();
            // The keys stay in the field, as in any app of the system, but where there is none that is always there. With Tab they get here.
            made = made.focusable(true).keyboard_focus_only().preserve_focus_on_press(!self.clicks);
        }
        if let Some(what) = node.get("rest").cloned() {
            made = made.on_press(move |ui: &mut Ui| {
                ui.by_keys = false;
                act(&what);
            }).focusable(false);
        }
        if let Some(what) = node.get("alt").cloned() {
            made = made.on_secondary_press(move |_: &mut Ui, at, _| say(json!({ "act": what.clone(), "x": f64::from(at.x), "y": f64::from(at.y) })));
        }
        if let Some(what) = node.get("near").cloned() {
            // Something can also come below a mouse that is still, when the keys scroll.
            made = made.on_hover(|ui: &mut Ui| ui.near = false).on_pointer_move_local(move |ui: &mut Ui, _, tx| {
                if ui.near && !ui.by_keys {
                    return tx.live_only();
                }
                ui.near = true;
                ui.by_keys = false;
                act(&what);
            });
        }
        if let Some(what) = node.get("drop").cloned() {
            made = made.on_drop_files(move |_: &mut Ui, paths, _| files(&json!({ "do": what.clone() }), paths));
        }
        made = drag::drag(node, made, self.ui, self.color("hover"), self.color("accent"));
        if let Some(what) = node.get("scrolled").cloned() {
            let was = Cell::new(is(node, "far"));
            let early = Cell::new(node.get("early").cloned()); // once for each tree: at the very top it stays near after it gets more
            made = made.scroll_anchor().on_scroll_offset_state(move |ui: &mut Ui, at, tx| {
                ui.seen = [at.offset[1], at.viewport[1]];
                if at.offset[1] < 1200.0 {
                    if let Some(what) = early.take() {
                        say(json!({ "act": what }));
                    }
                }
                let far = at.max[1] - at.offset[1] > at.viewport[1] / 2.0;
                if was.replace(far) != far {
                    say(json!({ "act": what.clone(), "far": far }));
                }
                tx.live_only();
            });
        }
        if let Some(spy) = node.get("spy").cloned() {
            made = made.on_scroll_offset_state(move |_: &mut Ui, at, tx| {
                let (spy, is_end, is_scrolled) = (spy.clone(), at.max[1] - at.offset[1] < 1.0, at.offset[1] > 0.0);
                tx.read_elements(move |ui: &mut Ui, all, _| ui.reading(all, &spy, is_end, is_scrolled));
                tx.live_only();
            });
        }
        if let Some(what) = node.get("nears").cloned() {
            let was = Cell::new(false);
            made = made.on_drawn_layout_tx(move |ui: &mut Ui, [_, y, _, high], tx| {
                if y < ui.seen[1] + NEAR && y + high > -NEAR && !was.replace(true) {
                    act(&what);
                }
                tx.live_only();
            });
        }
        if let Some(what) = node.get("passed").cloned() {
            let (top, was) = (number(node.get("top")).unwrap_or(0.0), Cell::new(is(node, "above")));
            made = made.on_drawn_layout_tx(move |_: &mut Ui, [_, y, _, h], tx| {
                let above = y + h <= top;
                if was.replace(above) != above {
                    say(json!({ "act": what.clone(), "above": above }));
                }
                tx.live_only();
            });
        }
        if let Some(keys) = node.get("keys").cloned() {
            made = made.on_key_preview(move |_: &mut Ui, event: &KeyEvent, _: &mut Tx| {
                let Some(what) = chord(event, None).and_then(|name| keys.get(&name).cloned()) else { return false };
                act(&what);
                true
            });
        }
        if let Some(what) = node.get("modal").cloned() {
            made = made.modal(true, move |_: &mut Ui| act(&what));
        }
        made
    }
}
