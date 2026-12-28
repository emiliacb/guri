// Rubric 5e60f7b, MIT (LICENSE). Made by build.js
//! The pictures that are pasted or dropped. The app keeps them, and says what is written for them.
use std::path::{Path, PathBuf};

use rune::{ClipboardContent, Tx};

use crate::field::{HasField, edit};
use crate::options;

pub enum Given {
    /// A picture that was copied, as the bytes of a PNG.
    Png(Vec<u8>),
    File(PathBuf),
}

pub(crate) fn is_picture(path: &Path) -> bool {
    let end = path.extension().and_then(|end| end.to_str()).unwrap_or_default().to_ascii_lowercase();
    ["png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "bmp", "heic", "tif", "tiff"].contains(&end.as_str())
}

/// A picture comes with other things: a file with its name as a text, and a text of Office with its styles and a picture of it.
pub(crate) fn pasted<S: HasField>(state: &mut S, content: &ClipboardContent, tx: &mut Tx) {
    let mut pictures: Vec<_> = content.files().iter().filter(|path| is_picture(path)).cloned().map(Given::File).collect();
    let is_text = !content.text().is_empty();
    if let Some(image) = content.image().filter(|_| pictures.is_empty() && !(is_text && content.html().is_some())) {
        pictures.push(Given::Png(image.png().to_vec()));
    }
    if !pictures.is_empty() && give(state, pictures, tx) || !is_text {
        return;
    }
    edit(state, tx, |field, tx| {
        field.lined(|field| field.write(content.text()));
        field.changed(tx);
        true
    });
}

/// They go where they fall, or where the cursor is if that is not known.
pub(crate) fn dropped<S: HasField>(paths: &[PathBuf], state: &mut S, tx: &mut Tx) {
    let pictures: Vec<_> = paths.iter().cloned().map(Given::File).collect();
    let Some(point) = tx.drop_point() else {
        give(state, pictures, tx);
        return;
    };
    tx.text_at_in(state.field().key, point.window_x, point.window_y, true, move |state: &mut S, hit, tx| {
        let field = state.field_mut();
        if let Some(at) = hit.and_then(|hit| field.byte_of(hit.key()?, hit.offset())) {
            let at = field.past(at, at);
            let selected = field.note.selected();
            let at = if (selected.start..=selected.end).contains(&at) { selected.end } else { at };
            field.note.select(at, at);
        }
        tx.focus(field.key, false);
        give(state, pictures, tx);
    });
}

fn give<S: HasField>(state: &mut S, pictures: Vec<Given>, tx: &mut Tx) -> bool {
    if !state.takes_pictures() {
        return false;
    }
    if !state.field().note.selected().is_empty() {
        edit(state, tx, |field, tx| {
            let end = field.note.selected().end;
            field.note.select(end, end);
            field.changed(tx);
            true
        });
    }
    let number = state.field_mut().note.wait();
    state.pictures_given(number, pictures, tx);
    true
}

/// The app calls it with what is written for the pictures of that number, or with nothing. It can be inside of `HasField::pictures_given`.
pub fn write_given<S: HasField>(state: &mut S, number: u64, text: Option<&str>, tx: &mut Tx) {
    let field = state.field_mut();
    let changes = field.note.changes;
    field.lined(|field| field.note.settle(number, text.unwrap_or_default()));
    if field.note.changes == changes {
        return;
    }
    if field.is_focused {
        field.changed(tx);
    }
    state.text_changed(tx);
    options::look(state, false, tx);
}
