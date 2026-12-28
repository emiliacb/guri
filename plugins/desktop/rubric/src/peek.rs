// Rubric da27899, MIT (LICENSE). Made by build.js
//! The card of a link that is among other words, seen while the mouse rests on the link.
use std::ops::Range;
use std::time::Duration;

use rune::{Align, Cx, El, PointerEvent, Side, SpringPair, Transition, Tx, Vec2};

use crate::cards::{self, Below};
use crate::field::{Field, HasField, link_under};
use crate::style::movement;

/// The mouse has to rest on the link, and has this time to get to the card.
const REST: Duration = Duration::from_millis(300);
const LEAVE: Duration = Duration::from_millis(150);
const KEY: &str = "rubric-peek";

#[derive(Default)]
pub struct Peek {
    /// Where the link under the mouse is, also if it has no card.
    pub(crate) over: Option<Range<usize>>,
    under: Option<Under>,
    is_open: bool,
}

/// The link that is under the mouse.
struct Under {
    from: usize,
    path: String,
    words: String,
    /// Where the mouse is in its row, in the window.
    place: [f32; 4],
}

impl Peek {
    pub(crate) fn close(&mut self) {
        *self = Self::default();
    }
}

pub(crate) fn moved<S: HasField>(state: &mut S, event: PointerEvent, tx: &mut Tx) {
    let field = state.field_mut();
    if !field.tools.moved([event.window_x, event.window_y]) {
        tx.live_only();
    }
    if event.pressing || event.touch() {
        return;
    }
    let x = event.window_x;
    link_under(field, [x, event.window_y], tx, move |state: &mut S, found, tx| {
        let field = state.field_mut();
        let over = found.as_ref().map(|(link, _)| link.range.clone());
        if over == field.peek.over {
            return tx.live_only();
        }
        field.peek.close();
        field.peek.over = over;
        field.peek.under = found.and_then(|(link, [_, top, _, height])| {
            let line = field.note.place_of(link.range.start).0;
            let path = field.card_path(link.range.start, false).filter(|_| !field.shows_marks && field.cards_below(line).is_empty())?;
            Some(Under { from: link.range.start, path, words: link.target, place: [x, top, 0.0, height] })
        });
    });
}

/// The mouse left the field. A card that is open has its own time to close.
pub(crate) fn left<S: HasField>(state: &mut S, is_over: bool, _: &mut Tx) {
    let peek = &mut state.field_mut().peek;
    if !is_over && !peek.is_open {
        peek.close();
    }
}

/// What tells that the mouse rests on a link. It lies over the text, and takes nothing from it.
pub(crate) fn rest<S: HasField>(field: &Field) -> Option<El> {
    let under = field.peek.under.as_ref()?;
    let place = rune::el().key(format!("rest {}", under.from)).pin(Some(0.0), Some(0.0), Some(0.0), Some(0.0)).hover_delays(REST, LEAVE);
    Some(place.on_hover_change(|state: &mut S, is_resting, tx| {
        let field = state.field_mut();
        if !is_resting && !tx.is_hovered(KEY) {
            field.peek.close();
        }
        if is_resting && let Some(under) = &field.peek.under {
            let path = under.path.clone();
            field.peek.is_open = true;
            cards::ask(state, &path, tx);
        }
    }))
}

/// The card, when it is known. It grows out of its link.
pub(crate) fn draw<S: HasField>(field: &Field, cx: &mut Cx<S>) -> Option<El> {
    let theme = &field.theme;
    let under = field.peek.under.as_ref().filter(|under| field.peek.is_open && field.cards.is_ready(&under.path))?;
    let colors = if cx.system_dark() { theme.dark } else { theme.light };
    let time = SpringPair::new(movement(theme.time_peek), movement(theme.time_peek * 0.75));
    let card = cards::draw::<S>(field, Below { path: under.path.clone(), words: under.words.clone(), target: under.words.clone() }, &colors, true);
    let place = rune::el().key(KEY).w(theme.card_width).max_w_full().transition(Transition::scale_anchor(0.97, Vec2::new(0.0, 0.0)).springs(time));
    let place = place.on_hover_change(|state: &mut S, is_inside, _| {
        if !is_inside {
            state.field_mut().peek.close();
        }
    });
    Some(place.child(card).anchored_rect(under.place, Side::Bottom, Align::Start, 0.0))
}
