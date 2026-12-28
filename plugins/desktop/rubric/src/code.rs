// Rubric a188954ed9641385f4d171f3392b924c6cc6bd96, MIT (LICENSE). Made by build.js
//! The button that copies a block of code, seen while the mouse is over the block.
use std::time::{Duration, SystemTime};

use rune::{Cursor, Cx, El, Icon, Transition, Tx};

use crate::field::{Field, HasField};
use crate::style::{Colors, movement};

/// How long the button says that it copied.
const SAYS: Duration = Duration::from_secs(2);

static COPY: Icon = Icon::svg("rubric-copy", r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15a1 1 0 0 1-1-1V6a2 2 0 0 1 2-2h8a1 1 0 0 1 1 1"/></svg>"#);
static CHECK: Icon = Icon::svg("rubric-check", r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>"#);

#[derive(Default)]
pub struct Copies {
    /// The line of a code that the mouse is over, by its id.
    over: Option<u64>,
    /// The first line of the code that was copied, and until when its button says so.
    copied: Option<(u64, SystemTime)>,
}

/// The button that is seen: the first line of its code, and whether it says that it copied.
pub(crate) struct Button {
    pub(crate) line: usize,
    is_done: bool,
}

impl Field {
    fn is_code(&self, line: usize) -> bool {
        self.style_of(&self.note.look(line, None), &Colors::new(false)).fill.is_some()
    }

    /// The parts of a line of code, each one with whether it is a mark.
    fn code_parts(&self, line: usize) -> Vec<(&str, bool)> {
        let text = &self.note.lines[line].text;
        self.note.look(line, None).parts.into_iter().map(|part| (&text[part.text], part.style & self.bit("mark") != 0)).collect()
    }

    /// Whether a line of code is one that starts or ends a block. One inside of a block with other fences has no mark.
    fn is_fence(&self, line: usize) -> bool {
        self.code_parts(line).last().is_some_and(|(text, is_mark)| *is_mark && text.trim_start_matches(['>', ' ']).starts_with(['`', '~']))
    }

    /// Two blocks can follow each other, so the fences before it say whether it starts one.
    fn starts_code(&self, line: usize) -> bool {
        self.is_fence(line) && (0..line).rev().take_while(|&before| self.is_code(before)).filter(|&before| self.is_fence(before)).count() % 2 == 0
    }

    /// What is between the fences, without the marks of a quote and as far to the left as the first fence.
    fn code_from(&self, first: usize) -> String {
        let words = |line: usize| self.code_parts(line).into_iter().filter(|(_, is_mark)| !is_mark).map(|(text, _)| text).collect::<String>();
        let most = words(first).len();
        let lines = (first + 1..self.note.lines.len()).take_while(|&line| self.is_code(line) && !self.is_fence(line)).map(|line| {
            let text = words(line);
            let blanks = text.len() - text.trim_start_matches(' ').len();
            text[blanks.min(most)..].to_string()
        });
        lines.collect::<Vec<_>>().join("\n").trim_end_matches('\n').to_string()
    }
}

pub(crate) fn button<S>(field: &Field, cx: &Cx<S>) -> Option<Button> {
    let copied = field.copies.copied.filter(|(_, until)| cx.wall_time() < *until);
    if let Some((_, until)) = copied {
        cx.wake_at_wall_time(until);
    }
    let over = field.copies.over.filter(|_| !field.shows_marks)?;
    let over = field.note.lines.iter().position(|line| line.id == over)?;
    let line = (0..=over).rev().take_while(|&line| field.is_code(line)).find(|&line| field.starts_code(line))?;
    let is_done = copied.is_some_and(|(id, _)| id == field.note.lines[line].id);
    (!field.code_from(line).trim().is_empty()).then_some(Button { line, is_done })
}

/// Tells when the mouse is over a line of code. The next line can say that it came before this one says that it left.
pub(crate) fn watch<S: HasField>(line: El, id: u64) -> El {
    line.on_hover_change(move |state: &mut S, is_over, _| {
        let over = &mut state.field_mut().copies.over;
        if is_over {
            *over = Some(id);
        } else if *over == Some(id) {
            *over = None;
        }
    })
}

/// It is as high as the first line, which has only the fence, so it covers no code.
pub(crate) fn draw<S: HasField>(field: &Field, button: &Button, height: f32, colors: &Colors) -> El {
    let theme = &field.theme;
    let id = field.note.lines[button.line].id;
    let (icon, label) = if button.is_done { (&CHECK, "Copied") } else { (&COPY, "Copy") };
    let press = movement(theme.time_press);
    let place = rune::row().key(format!("copy {id}")).role("button").label(label).size(height, height).pin(None, Some(0.0), Some(0.0), None).items_center().justify_center().radius(6.0);
    let place = place.hover_group().hover(colors.fill).cursor(Cursor::Pointer).preserve_focus_on_press(true).press_scale(0.97).press_motion(press, press).transition(Transition::none());
    place.on_press(move |state: &mut S, tx: &mut Tx| {
        let field = state.field_mut();
        let Some(line) = field.note.lines.iter().position(|line| line.id == id) else { return };
        tx.copy(field.code_from(line));
        field.copies.copied = Some((id, rune::time::system_now() + SAYS));
    }).child(rune::icon(icon, (theme.size * 0.93).round()).color(colors.quiet).group_color(colors.text))
}
