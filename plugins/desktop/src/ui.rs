//! What the window shows and what it says. It knows elements and nothing about guri: the plugin sends the trees.
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use crate::compared::{self, Compared};
use crate::drag::Ghost;
use crate::places::Places;
use crate::draw::ends;
use crate::reading::reveal;
use crate::{app, base64, draw};
use rune::rune_json::{Value, json, parse_owned};
use rubric_window::field::{self, HasField};
use rubric_window::{HAS_CORE, markdown, options};
use rubric_window::note::{Note, styles};
use rubric_window::style::{Colors, Style, Theme};
use rune_notify::Notification;
use rune::{AppHandle, Color, El, ElementInfo, FileDialogOptions, FileDialogRequest, Icon, IconSource, Image, ImageCache, MenuItem, TextEdit, Tx};

/// A text that the person writes.
pub struct Field {
    pub edit: TextEdit,
    /// How many times the person changed it. A text that the plugin sets for an older one is late, and is dropped.
    pub typed: u64,
}

/// As Rubric draws Markdown, with the headings as big as markdown.js has them where a page is read.
fn style_of(name: &str, colors: &Colors, style: &mut Style) {
    markdown::style(name, colors, style);
    if name.starts_with("heading") {
        style.size = if matches!(name, "heading-1" | "heading-2") { 1.13 } else { 1.0 };
    }
}

/// Of the field of the messages, in points. composer.js has the same.
const HIGHEST: f32 = 304.0;

/// The name of the field of Rubric where a page is written, which there is one of. writer.js has the same.
pub const NOTE: &str = "note";
/// How much of what scrolls fades at its top.
pub const FADE: f32 = 24.0;

/// The one of the messages, which is of Rubric too where it has a core. It and the note are never seen at once.
pub const DRAFT: &str = "draft";

pub struct Ui {
    pub draft: field::Field,
    /// Whether it is the one that is shown, whether it has the keys, and whether the ones that are pressed go to a sidebar.
    shows_draft: bool,
    pub in_draft: bool,
    pub is_away: bool,
    /// As the ones of a Field.
    pub typed: u64,
    pub note: field::Field,
    /// Which one it is, and how many times its text changed.
    is: u64,
    pub edits: u64,
    /// Whether an accent or another letter is half written.
    pub composing: bool,
    pub parts: HashMap<String, Value>,
    /// What changed in the texts of the trees, by the key of its node.
    pub compared: HashMap<String, Compared>,
    /// What the fields show of other pages, by whether it is the draft and the path.
    embeds: HashMap<(bool, String), Value>,
    pub fields: HashMap<String, Field>,
    /// The ones that the plugin forgot, while a tree still shows them: what closes is drawn with them.
    pub gone: HashMap<String, Field>,
    pub icons: HashMap<String, IconSource>,
    pub images: HashMap<String, Image>,
    /// The pictures that were pressed to move.
    pub played: HashSet<String>,
    /// The ones of the previews, which the field draws too.
    previews: Rc<RefCell<HashMap<String, Image>>>,
    pub cache: Option<ImageCache>,
    /// Where the parts of the sidebars are.
    pub places: Places,
    pub light: HashMap<String, Color>,
    pub dark: HashMap<String, Color>,
    /// Whether the last thing that the person did was with a key: only then what the arrows chose has a ring.
    pub by_keys: bool,
    /// The link that the mouse is over, and the one that has the keys, each one by its text and what it does.
    pub over_link: Option<(String, String)>,
    pub on_link: Option<(String, String)>,
    /// Whether it said already that the mouse is over what it is over.
    pub near: bool,
    /// The key of what would take what the mouse carries now.
    pub over: String,
    /// Which place of a list the mouse is over with a card, as the plugin says it, and between which cards it would go, if it would move.
    pub line: Option<(String, Option<u64>)>,
    /// The row of a sidebar that the mouse carries.
    pub ghost: Option<Ghost>,
    /// The keys that the plugin takes before the field does, with what to say for each one.
    pub keys: Value,
    pub handle: Option<AppHandle<Ui>>,
    /// Without a window nothing can open a menu of the system, so the plugin is told what it would have.
    pub headless: bool,
    /// What the plugin was told the last time of the formats.
    formats: RefCell<String>,
    /// Where the last thing selected in the field of Rubric started.
    pub selected: Cell<[f32; 4]>,
    /// How wide the window was the last time that the plugin was told.
    pub width: Cell<f32>,
    /// Which build of what is between the sidebars is the last one, and whether it was used again since then: it is built when nothing moves.
    pub builds: Cell<u64>,
    pub is_late: Cell<bool>,
    /// Where what scrolls begins to be seen, and how tall it is.
    pub seen: [f32; 2],
    /// How high each message that stays is, by its key.
    pub heights: HashMap<String, f32>,
    /// The keys of the ones that stay whose top is over the screen, and with "small " before it of the ones that are small.
    pub moved: HashSet<String>,
    /// Which line of the page that was read stays where it is, and how far below the top of what will scroll.
    held: Option<(usize, f32)>,
}

/// The first line that will be seen whole in `page` when `over` points stay over what scrolls, or the last one. Nothing if it is not scrolled.
fn held(all: &[ElementInfo], page: &str, over: f32) -> Option<(usize, f32)> {
    let rect = |key: &str| all.iter().find(|one| !one.exiting && one.key.as_deref() == Some(key)).map(|one| one.rect);
    let ([_, top, ..], [_, title, ..]) = (rect(page)?, rect("page title")?);
    if title >= top {
        return None;
    }
    let lines = all.iter().filter_map(|one| Some((one.key.as_deref()?.strip_prefix("line ")?.parse().ok()?, one.rect[1] - top - over)));
    let (below, above): (Vec<(usize, f32)>, Vec<_>) = lines.partition(|(_, at)| *at >= FADE);
    below.into_iter().min_by(|a, b| a.1.total_cmp(&b.1)).or_else(|| above.into_iter().max_by(|a, b| a.1.total_cmp(&b.1)))
}

/// The items that the plugin puts in the menu bar, after the ones that every app has.
fn bar_of(value: &Value) -> Vec<MenuItem<Ui>> {
    let make = |item: &Value| {
        let title = string(item, "title");
        let what = item.get("do").cloned().unwrap_or_default();
        let mut made = if title.is_empty() { MenuItem::separator() } else { MenuItem::with_action(title, move |_: &mut Ui, _: &mut Tx| act(&what)) };
        if let Ok(keys) = string(item, "keys").parse() {
            made = made.key_equivalent(keys);
        }
        match string(item, "menu") {
            "" => made,
            menu => made.menu(menu),
        }
    };
    value.as_array().unwrap_or(&[]).iter().map(make).collect()
}

/// Writes a line for the plugin.
pub fn say(value: Value) {
    app::write(&value.to_string());
}

pub fn act(what: &Value) {
    if !what.is_null() {
        say(json!({ "act": what }));
    }
}

pub fn number(value: Option<&Value>) -> Option<f32> {
    value.and_then(Value::as_f64).map(|n| n as f32)
}

pub fn string<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("")
}

fn utf16_of(text: &str, byte: usize) -> usize {
    text[..byte.min(text.len())].encode_utf16().count()
}

fn byte_of(text: &str, utf16: usize) -> usize {
    let mut seen = 0;
    for (at, letter) in text.char_indices() {
        if seen >= utf16 {
            return at;
        }
        seen += letter.len_utf16();
    }
    text.len()
}

fn colors(value: Option<&Value>) -> HashMap<String, Color> {
    let pairs = value.and_then(Value::as_object).unwrap_or(&[]);
    pairs.iter().filter_map(|(name, one)| Some((name.clone(), rune::color::hex(one.as_str()?)?))).collect()
}

impl Default for Ui {
    fn default() -> Self {
        let previews = Rc::<RefCell<HashMap<String, Image>>>::default();
        let mut note = field::Field::new(NOTE, "", style_of);
        let mut draft = field::Field::new(DRAFT, "", style_of);
        for field in [&mut note, &mut draft] {
            let own = previews.clone();
            field.picture = Box::new(move |name| own.borrow().get(name).map(|image| field::Picture { image: image.clone(), size: None }));
        }
        (draft.limit, draft.opens_links) = (Some(HIGHEST), false);
        Self { draft, shows_draft: false, in_draft: false, is_away: false, typed: 0, note, previews, is: 0, edits: 0, composing: false, parts: HashMap::new(), compared: HashMap::new(), embeds: HashMap::new(), fields: HashMap::new(), gone: HashMap::new(), icons: HashMap::new(), images: HashMap::new(), played: HashSet::new(), cache: None, places: Places::default(), light: HashMap::new(), dark: HashMap::new(), by_keys: false, over_link: None, on_link: None, near: false, over: String::new(), line: None, ghost: None, keys: Value::default(), handle: None, headless: false, formats: RefCell::default(), selected: Cell::default(), width: Cell::new(0.0), builds: Cell::new(0), is_late: Cell::new(false), seen: [0.0; 2], heights: HashMap::new(), moved: HashSet::new(), held: None }
    }
}

impl HasField for Ui {
    fn field(&self) -> &field::Field {
        if self.shows_draft { &self.draft } else { &self.note }
    }
    fn field_mut(&mut self) -> &mut field::Field {
        if self.shows_draft { &mut self.draft } else { &mut self.note }
    }
    fn enter_pressed(&mut self, _: &mut Tx) -> bool {
        if self.shows_draft {
            say(json!({ "act": ["send"] }));
        }
        self.shows_draft
    }
    fn focus_changed(&mut self, is_focused: bool, _: &mut Tx) {
        if self.shows_draft {
            self.in_draft = is_focused;
            return;
        }
        say(json!({ "within": is_focused, "is": self.is as i64 }));
    }
    fn link_pressed(&mut self, link: &str, _: &mut Tx) {
        say(json!({ "act": [NOTE, "follow", link] }));
    }
    fn request(&mut self, number: u64, _: &str, path: &str, _: &str, _: &mut Tx) {
        say(json!({ "asks": { "number": number.to_string(), "path": path, "draft": self.shows_draft } }));
    }
    fn drawn(&self, path: &str, is_dark: bool) -> Option<El> {
        self.embeds.get(&(self.shows_draft, path.to_string())).map(|tree| draw::embed(self, tree, if self.shows_draft { 6 } else { 4 }, is_dark))
    }
    fn text_changed(&mut self, _: &mut Tx) {
        if self.shows_draft {
            self.typed += 1;
            let text = plain(&self.draft);
            return say(json!({ "typed": DRAFT, "text": text.as_str(), "before": utf16_of(&text, self.draft.note.head) as i64, "n": self.typed as i64 }));
        }
        self.edits += 1;
        say(json!({ "typed": NOTE, "text": self.note.note.text(), "before": utf16_of(&plain(&self.note), self.note.note.head) as i64, "n": self.edits as i64, "is": self.is as i64 }));
    }
}

/// The text of a field where each line break is one letter, as its places count them.
fn plain(field: &field::Field) -> String {
    field.note.lines.iter().map(|line| line.text.as_str()).collect::<Vec<_>>().join("\n")
}

fn has(node: &Value, kind: &str, key: &str) -> bool {
    (string(node, "t") == kind && string(node, "key") == key) || node.get("in").and_then(Value::as_array).unwrap_or(&[]).iter().any(|child| has(child, kind, key))
}

/// The depths of palette.js by their names in the trees, from the frame behind all to what floats.
const DEPTHS: [&str; 7] = ["frame", "side", "sunk", "page", "lying", "raised", "floating"];
/// What waits for the person is of no depth: it has colors of its own.
pub const WAITS: usize = 0;

pub fn depth_of(name: &str) -> Option<usize> {
    if name == "waits" { Some(WAITS) } else { DEPTHS.iter().position(|depth| *depth == name).map(|at| at + 1) }
}

impl Ui {
    /// Whether a key is for the list of the field, which has it before the plugin.
    pub fn is_choosing(&self, name: &str) -> bool {
        matches!(name, "escape" | "enter" | "tab" | "up" | "down") && options::is_seen(self.field())
    }

    /// A #color, a "#light|#dark", or a name of palette.js or of a depth, as it is on something of the `depth`, with "/12" after it for its opacity in percent. "back" is what is below it.
    pub fn color(&self, name: &str, depth: usize, dark: bool) -> Color {
        let (name, percent) = name.split_once('/').map_or((name, None), |(name, percent)| (name, percent.parse::<f32>().ok()));
        let name = name.split_once('|').map_or(name, |(light, at_night)| if dark { at_night } else { light });
        let theme = if dark { &self.dark } else { &self.light };
        let own = match (name, depth) {
            ("back" | "line", WAITS) => "wait".to_string(),
            ("hover", WAITS) => "waitover".to_string(),
            ("text" | "read" | "quiet" | "faint" | "told" | "warn" | "accent" | "strong", WAITS) => "waitink".to_string(),
            ("back", _) => format!("s{depth}"),
            ("hover" | "line" | "strong", _) => format!("{name}{depth}"),
            ("selected", _) => if depth > 5 { "s5" } else { "s6" }.to_string(),
            ("picked", _) => return self.color("accent/30", depth, dark),
            _ => depth_of(name).map_or_else(|| name.to_string(), |depth| if depth == WAITS { "wait".to_string() } else { format!("s{depth}") }),
        };
        let color = theme.get(&own).copied().or_else(|| rune::color::hex(name)).unwrap_or(Color::srgb(0x00ff_00ff));
        percent.map_or(color, |percent| color.alpha(percent / 100.0))
    }

    /// A tree can bring fields that nobody wrote in yet.
    fn find_fields(&mut self, node: &Value) {
        if string(node, "t") == "note" {
            self.note.missing = node.get("missing").and_then(Value::as_object).into_iter().flatten().filter_map(|(to, says)| Some((to.to_string(), says.as_str()?.to_string()))).collect();
        }
        if string(node, "t") == "changes" {
            compared::hear(&mut self.compared, node, &self.note.theme, style_of);
        }
        if string(node, "t") == "field" {
            let name = string(node, "key");
            if HAS_CORE && name == DRAFT {
                self.draft.hint = string(node, "hint").to_string();
                self.is_away = node.get("away").and_then(Value::as_bool) == Some(true);
            } else if !self.fields.contains_key(name) {
                let mut edit = TextEdit::new(string(node, "value"));
                if node.get("secret").and_then(Value::as_bool) == Some(true) {
                    edit = edit.secure();
                }
                if node.get("picked").and_then(Value::as_bool) == Some(true) {
                    edit.anchor = 0;
                }
                self.fields.insert(name.to_string(), Field { edit, typed: 0 });
            }
        }
        for child in node.get("in").and_then(Value::as_array).unwrap_or(&[]) {
            self.find_fields(child);
        }
    }

    /// What to scroll to so that the node of `key` is seen.
    fn place(&self, key: &str) -> String {
        let around = format!("around {key}"); // the arrows name a message, and what stays is around it
        let stays = [key, around.as_str()].into_iter().find(|key| self.heights.contains_key(*key));
        stays.map_or_else(|| key.to_string(), |key| format!("place {key}"))
    }

    /// The lines of the note that are headings.
    pub fn headings(&self) -> impl Iterator<Item = usize> {
        let note = &self.note.note;
        let is_heading: u32 = styles().iter().enumerate().filter(|(_, name)| name.starts_with("heading")).map(|(bit, _)| 1 << bit).sum();
        (0..note.lines.len()).filter(move |line| note.look(*line, None).style & is_heading != 0)
    }

    /// The key of the line of a heading of the note.
    fn heading(&self, at: usize) -> Option<String> {
        Some(format!("{NOTE}/lines/{}", self.note.note.lines[self.headings().nth(at)?].id))
    }

    /// Tells the plugin which formats has what is selected in the field, when that changes.
    pub fn tell_formats(&self) {
        if !HAS_CORE {
            return;
        }
        let field = self.field();
        let place = field.selected_at();
        if let Some(place) = place {
            self.selected.set(place);
        }
        let on: Vec<Value> = field.now().map(Value::from).collect();
        let now = json!({ "on": Value::Array(on), "draft": self.shows_draft, "selected": place.is_some() });
        let text = now.to_string();
        if self.formats.replace(text.clone()) != text {
            say(json!({ "format": now }));
        }
    }

    /// Rune says that a field lost the keys when it is not drawn any more, and by then the other one is there.
    fn show_draft(&mut self, shows: bool) {
        if shows == self.shows_draft {
            return;
        }
        self.field_mut().leave();
        self.in_draft = false;
        self.shows_draft = shows;
    }

    pub fn typed(&mut self, name: &str) {
        let Some(field) = self.fields.get_mut(name) else { return };
        field.typed += 1;
        let text = &field.edit.text;
        say(json!({ "typed": name, "text": text.as_str(), "before": utf16_of(text, field.edit.focus) as i64, "n": field.typed as i64 }));
    }

    /// Does what a line of the plugin says.
    /// One frame of the parts of the sidebars. Says whether the window has to be drawn again.
    pub fn frame(&mut self, clock: f64, tx: &mut Tx) -> bool {
        if let (Some(ghost), Some(drag)) = (&self.ghost, tx.active_app_drag()) {
            ghost.follow(&self.places, &drag);
        }
        let changed = self.places.frame(clock, tx);
        changed || (self.is_late.get() && self.places.last.is_none())
    }

    pub fn hear(&mut self, line: &str, tx: &mut Tx) {
        let message = match parse_owned(line) {
            Ok(message) => message,
            Err(error) => return eprintln!("not JSON: {error}"),
        };
        tx.animated(); // Rune only moves by itself what a person did, and this comes from the plugin
        for (what, value) in message.as_object().unwrap_or(&[]) {
            match what.as_str() {
                "part" => {
                    let tree = message.get("tree").cloned().unwrap_or_default();
                    self.find_fields(&tree);
                    if value.as_str() == Some("root") {
                        self.places.hear(&tree, self.by_keys);
                        tx.request_poll();
                    }
                    if value.as_str() == Some("said") {
                        ends::keep(self.parts.get("said"), &tree, tx);
                    }
                    self.parts.insert(value.as_str().unwrap_or("").to_string(), tree);
                    self.show_draft(HAS_CORE && self.parts.values().any(|tree| has(tree, "field", DRAFT)));
                    self.compared.retain(|key, _| self.parts.values().any(|tree| has(tree, "changes", key)));
                    self.gone.retain(|name, _| self.parts.values().any(|tree| has(tree, "field", name)));
                }
                "embed" => {
                    let key = (value.get("draft").and_then(Value::as_bool) == Some(true), string(value, "path").to_string());
                    self.embeds.insert(key, value.get("tree").cloned().unwrap_or_default());
                }
                "theme" => {
                    self.light = colors(value.get("light"));
                    self.dark = colors(value.get("dark"));
                    let of = |dark| {
                        let [back, text, quiet, accent, fill, line, strong] = ["back", "read", "quiet", "accent", "sunk", "strong", "text"].map(|name| self.color(name, 4, dark));
                        Colors { back, text, quiet, accent, strong, fill, line, selection: Some(self.color("picked", 4, dark)), ..Colors::new(dark) }
                    };
                    self.note.theme = Theme { size: 15.0, height: 1.6, padding: 0.0, widest: 600.0, radius: 12.0, light: of(false), dark: of(true), ..Theme::default() };
                    let raised = |dark| Colors { back: self.color("raised", 6, dark), line: self.color("strong", 6, dark), ..if dark { self.note.theme.dark } else { self.note.theme.light } };
                    self.draft.theme = Theme { height: 1.5, widest: f32::INFINITY, light: raised(false), dark: raised(true), ..self.note.theme };
                    compared::paint(&mut self.compared, &self.note.theme);
                }
                "icons" => for (name, svg) in value.as_object().unwrap_or(&[]) {
                    match Icon::from_restricted_svg(name.as_str(), svg.as_str().unwrap_or("")) {
                        Ok(icon) => { self.icons.insert(name.clone(), icon.into()); }
                        Err(error) => eprintln!("the icon {name}: {error:?}"),
                    }
                },
                "image" => self.image(value.as_str().unwrap_or(""), string(&message, "data"), string(&message, "still")),
                "keys" => self.keys = value.clone(),
                "menu" => if let Some(handle) = &self.handle {
                    if let Err(error) = handle.set_menu(bar_of(value)) {
                        eprintln!("the menu bar: {error:?}");
                    }
                },
                "set" => self.set(value, tx),
                "note" if HAS_CORE => {
                    self.note.note = Note::new(string(value, "text"));
                    self.note.hint = "Write".into();
                    self.note.scroller = value.get("within").and_then(Value::as_str).map(str::to_string);
                    self.note.shows_marks = value.get("marks").and_then(Value::as_bool) == Some(true);
                    self.is = value.get("is").and_then(Value::as_u64).unwrap_or(0);
                    self.edits = 0;
                }
                "plugin" if HAS_CORE => if let Err(error) = options::add_plugin(if value.get("draft").and_then(Value::as_bool) == Some(true) { &mut self.draft } else { &mut self.note }, &value.to_string()) {
                    eprintln!("the plugin of the field: {error}");
                },
                "answer" => if let Ok(number) = string(value, "number").parse() {
                    let card = value.get("card").map(Value::to_string);
                    let shown = std::mem::replace(&mut self.shows_draft, value.get("draft").and_then(Value::as_bool) == Some(true)); // each field has its own numbers
                    options::answered(self, number, card.as_deref(), tx);
                    self.shows_draft = shown;
                },
                "format" if HAS_CORE => { field::format(self, value.as_str().unwrap_or(""), tx); }
                "last" if HAS_CORE => {
                    let end = plain(&self.note).len();
                    self.note.note.select(end, end);
                }
                "reopen" if HAS_CORE && !self.shows_draft && !self.composing && value.get("n").and_then(Value::as_u64) == Some(self.edits) => {
                    let (old, text) = (plain(&self.note), string(value, "text").replace("\r\n", "\n"));
                    let at = cursor_in(&old, &text, self.note.note.head);
                    self.note.note.open(string(value, "text"));
                    self.note.note.select(at, at);
                    self.text_changed(tx);
                }
                "marks" => self.note.shows_marks = value.as_bool() == Some(true),
                "put" => if value.get("n").and_then(Value::as_u64) == Some(self.edits) {
                    let text = plain(&self.note);
                    let [from, to] = ["from", "to"].map(|side| byte_of(&text, value.get(side).and_then(Value::as_u64).unwrap_or(0) as usize));
                    field::replace(self, from, to, string(value, "text"), tx);
                },
                "forget" if HAS_CORE && value.as_str() == Some(DRAFT) => {
                    self.draft.open("", tx);
                    self.typed = 0;
                }
                "forget" => self.gone.extend(self.fields.remove_entry(value.as_str().unwrap_or(""))),
                "focus" => {
                    let key = value.as_str().unwrap_or("");
                    // Rune says it a frame later, when nothing moves any more.
                    for (name, field) in &mut self.fields {
                        field.edit.focused = name == key;
                    }
                    if key.is_empty() { tx.blur() } else { tx.focus_when_shown(key, false) }
                }
                "select" => if let Some(Field { edit, .. }) = self.fields.get_mut(value.as_str().unwrap_or("")) {
                    edit.anchor = 0;
                    edit.focus = edit.text.len();
                },
                "end" => tx.scroll_to_bottom_instant(value.as_str().unwrap_or("")),
                "page" => tx.scroll_to_y(value.as_str().unwrap_or(""), self.seen[0] + number(message.get("by")).unwrap_or(1.0) * self.seen[1] / 2.0),
                "hold" => {
                    let (key, over) = (value.as_str().unwrap_or("").to_string(), number(message.get("over")).unwrap_or(0.0));
                    tx.read_elements(move |ui: &mut Ui, all, _| ui.held = held(all, &key, over));
                }
                "down" => if let Some((line, at)) = self.held.take() {
                    if let Some(line) = self.note.note.lines.get(line) {
                        tx.scroll_key_to(format!("{NOTE}/lines/{}", line.id), at);
                    }
                },
                "reveal" => reveal(self.place(value.as_str().unwrap_or("")), tx),
                "top" => tx.scroll_key_to(value.as_str().unwrap_or(""), 12.0),
                "heading" => if let Some(key) = value.as_u64().and_then(|at| self.heading(at as usize)) {
                    tx.scroll_key_to(key, 12.0);
                },
                "line" => if let Some(line) = value.as_u64().and_then(|at| self.note.note.lines.get(at as usize)) {
                    tx.scroll_key_to(format!("{NOTE}/lines/{}", line.id), 12.0);
                },
                "center" => tx.scroll_center_in_instant("under", self.place(value.as_str().unwrap_or(""))),
                "copy" => tx.copy(value.as_str().unwrap_or("")),
                "open" => { let _ = tx.open_url(value.as_str().unwrap_or("")); }
                "title" => tx.set_title(value.as_str().unwrap_or("guri")),
                "notify" => { rune_notify::post(&Notification::new(string(value, "id"), string(value, "title")).body(string(value, "text")).info("channel", string(value, "id"))); }
                #[cfg(windows)]
                "mark" => if !crate::windows::mark(value.as_str().unwrap_or("")) {
                    say(json!({ "act": ["unmarked", value.clone()] }));
                },
                "front" => rune_notify::bring_to_front(),
                "pick" => pick(value.clone(), tx),
                _ => {}
            }
        }
    }

    /// One that moves has a `still` too, which is drawn for less motion and in the fields.
    fn image(&mut self, name: &str, data: &str, still: &str) {
        if let Some(cache) = &self.cache {
            let image = cache.load(base64::decode(data));
            let still = (!still.is_empty()).then(|| cache.load(base64::decode(still)));
            if self.headless {
                let _ = still.as_ref().unwrap_or(&image).wait(); // it is read apart, and there nobody wakes the view when it is
            }
            if name.starts_with("preview ") {
                self.previews.borrow_mut().insert(name.to_string(), still.clone().unwrap_or_else(|| image.clone()));
            }
            if let Some(still) = still {
                self.images.insert(format!("still {name}"), still);
            }
            self.images.insert(name.to_string(), image);
        }
    }

    fn set(&mut self, value: &Value, tx: &mut Tx) {
        if HAS_CORE && string(value, "field") == DRAFT {
            let text = string(value, "text");
            if value.get("n").and_then(Value::as_u64).is_some_and(|n| n < self.typed) {
                return;
            }
            if text.is_empty() {
                return self.draft.open("", tx);
            }
            let head = value.get("before").and_then(Value::as_u64).map_or(text.len(), |before| byte_of(text, before as usize));
            return self.draft.amend(text, head, tx);
        }
        let Some(field) = self.fields.get_mut(string(value, "field")) else { return };
        if value.get("n").and_then(Value::as_u64).is_some_and(|n| n < field.typed) {
            return;
        }
        let text = string(value, "text");
        let at = value.get("before").and_then(Value::as_u64).map_or(text.len(), |before| byte_of(text, before as usize));
        if field.edit.text != text {
            field.edit.amend_text(text);
        }
        field.edit.anchor = at;
        field.edit.focus = at;
    }
}

/// Asks for files with the dialog of the system.
fn pick(what: Value, tx: &mut Tx) {
    let options = FileDialogOptions { title: string(&what, "title").to_string(), ..Default::default() };
    tx.show_file_dialog(FileDialogRequest::open_files(options), move |_: &mut Ui, choice, _| {
        if let Ok(Some(choice)) = choice {
            files(&what, &choice.paths);
        }
    });
}

pub fn files(what: &Value, paths: &[std::path::PathBuf]) {
    #[cfg(windows)]
    let seen = crate::wsl::inside; // guri reads them, in its Linux
    #[cfg(not(windows))]
    let seen = str::to_string;
    let paths: Vec<Value> = paths.iter().map(|path| Value::from(seen(&path.to_string_lossy()))).collect();
    say(json!({ "act": what.get("do").cloned().unwrap_or_default(), "files": Value::Array(paths) }));
}

/// As cursorIn() of src/editing.js, in bytes.
fn cursor_in(old: &str, next: &str, at: usize) -> usize {
    let start = old[..at].rfind('\n').map_or(0, |end| end + 1);
    let (row, line) = (old[..at].matches('\n').count(), old[start..].split('\n').next().unwrap_or(""));
    let lines: Vec<&str> = next.split('\n').collect();
    if let Some(same) = (0..lines.len()).filter(|&i| lines[i] == line && !line.trim().is_empty()).min_by_key(|i| i.abs_diff(row)) {
        return lines[..same].iter().map(|one| one.len() + 1).sum::<usize>() + at - start;
    }
    let mut from: usize = old.chars().zip(next.chars()).take_while(|(one, other)| one == other).map(|(one, _)| one.len_utf8()).sum();
    let mut kept: usize = old[from..].chars().rev().zip(next[from..].chars().rev()).take_while(|(one, other)| one == other).map(|(one, _)| one.len_utf8()).sum();
    if from < old.len() || from < next.len() {
        from = old[..from].rfind(char::is_whitespace).map_or(0, |space| space + old[space..].chars().next().map_or(0, char::len_utf8));
        let tail = &old[old.len() - kept..];
        kept = tail.find(char::is_whitespace).map_or(0, |space| tail.len() - space);
    }
    if at <= from { at } else if at >= old.len() - kept { at + next.len() - old.len() } else { from }
}
