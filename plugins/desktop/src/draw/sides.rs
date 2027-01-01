//! Draws the two sidebars, with their parts, what goes from one place to another, and what is between them.
use rune::rune_json::{Value, json};
use rune::{Align, Cursor, El, Orientation, ScrollFade, ScrollSpec, Shadow, TextStyle, Tx};

use super::shadows::shadows;
use super::{Drawing, children, is};
use crate::drag::drag;
use crate::hand::{LEAST_ROWS, SIZE, catches, grabs, pulls, steps};
use crate::fly::Fly;
use crate::motion::at_once;
use crate::places::{AIR, FRAME, Group, PAD, Part, ROW, SIDE, SPACE, Side, Tab, side_name, title_font};
use crate::ui::{Ui, number, say, string};

/// Below the last part, so what goes away from it is not seen.
const BELOW: f32 = 2400.0;

/// The same tree without what it does, what names it and how it comes in.
pub fn bare(node: &Value) -> Value {
    const OUT: [&str; 14] = ["key", "enter", "do", "alt", "near", "carries", "takes", "place", "tells", "scroll", "help", "role", "label", "ring"];
    let kept = node.as_object().unwrap_or(&[]).iter().filter(|(name, _)| !OUT.contains(&name.as_str()));
    Value::Object(kept.map(|(name, value)| (name.clone(), if name == "in" { Value::from(children(node).iter().map(bare).collect::<Vec<_>>()) } else { value.clone() })).collect())
}

fn child<'a>(node: &'a Value, key: &str) -> Option<&'a Value> {
    children(node).iter().find(|child| string(child, "key") == key)
}

impl Drawing<'_> {
    pub(super) fn sides(&self, node: &Value) -> El {
        let places = &self.ui.places;
        let [left, right] = &places.sides;
        let mut made = at_once(rune::row()).key("beside").w_full().h_full().clip_rounded(0.0);
        if let Some(centre) = child(node, "centre") {
            let room = |side: &Side| if side.is_in { side.wide } else { 0.0 };
            let this = Drawing { depth: 4, ..*self };
            let inside = children(centre).iter().enumerate().map(|(i, child)| this.node(child).live_offset(if i == 0 { &places.path_at } else { &places.mid_at }));
            made = made.child(shadows("panel", |name| this.color(name)).into_iter().fold(rune::col().key("centre"), El::box_shadow).pin(Some(room(left) + FRAME), Some(FRAME), Some(room(right) + FRAME), Some(FRAME)).radius(12.0).continuous_corners().fill(this.color("back")).children(inside));
        }
        if places.sides.iter().any(|side| side.over) {
            made = made.child(at_once(rune::el()).key("veil").pin(Some(0.0), Some(0.0), Some(0.0), Some(0.0)).fill(self.color("veil")).live_opacity(&places.veil).paint_order(2).inert());
        }
        if let Some(behind) = child(node, "behind") {
            made = made.child(self.node(behind));
        }
        for (i, side) in places.sides.iter().enumerate() {
            let Some(tree) = &side.tree else { continue };
            let mut made_side = self.node(tree).live_offset(&side.out_at).live_opacity(&side.alpha).paint_order(if side.over { 3 } else { 1 });
            if side.over && side.out.to == 0.0 {
                made_side = made_side.inert();
            }
            made = made.child(if i == 0 { made_side.pin(Some(0.0), Some(0.0), None, Some(0.0)) } else { made_side.pin(None, Some(0.0), Some(0.0), Some(0.0)) });
        }
        made.children(places.flies.iter().map(|fly| self.fly(fly).paint_order(4)))
    }

    /// The button that a header starts with, which is on the line of the conversation, and after the buttons of the window.
    pub(super) fn start(&self, node: &Value) -> El {
        let (at, wide) = self.ui.places.start();
        let button = rune::row().children(children(node).iter().map(|child| self.node(child))).live_offset(&self.ui.places.start_at);
        rune::row().w(at + wide).min_w(at + wide).pl(at).child(button)
    }

    /// What is at the end of the header, which stays beside the right sidebar while it comes and goes.
    pub(super) fn tools(&self, node: &Value) -> El {
        rune::row().gap(PAD).items_center().children(children(node).iter().map(|child| self.node(child))).live_offset(&self.ui.places.tools_at)
    }

    /// What scrolls in a sidebar. The mouse takes a title here, because this stays while the title goes to another side.
    pub(super) fn places(&self, node: &Value) -> El {
        let i = usize::from(string(node, "side") == "right");
        let places = &self.ui.places;
        let side = &places.sides[i];
        let mine = |part: &&Part| part.group.side == i;
        let parts = places.gone.iter().filter(mine).map(|part| self.group(part, true)).chain(places.parts.iter().filter(mine).map(|part| self.group(part, false)));
        let end = at_once(rune::el()).key("below").pin(Some(0.0), Some(0.0), Some(0.0), None).h(BELOW).fill(self.color("back")).live_offset(&side.end_at).inert();
        let divider = (i == 0 && side.shade.x > 0.0).then(|| at_once(rune::el()).key("divider").pin(Some(0.0), Some(0.0), Some(0.0), None).h(2.0).radius(1.0).fill(self.color("faint")).live_offset(&side.divider_at).live_opacity(&side.divider_shade).role("separator").label("Between the links and the lists").inert());
        let borders = places.parts.iter().filter(mine).filter(|part| part.group.open && part.group.titled && !part.is_hole && places.hand.is_none()).map(|part| self.border(part));
        let list = at_once(rune::el()).key("parts").w_full().h(side.drawn.max(side.seen)).children(parts).child(end).children(divider).children(borders)
            .on_drag(grabs(i)).focusable(false).preserve_focus_on_press(true).cursor(if places.hand.is_some() { Cursor::Grabbing } else { Cursor::Default });
        let list = at_once(rune::col()).w_full().px(SIDE).child(list);
        at_once(rune::col()).key(format!("list {}", side_name(i))).w_full().grow(1.0).flex_basis(0.0).min_h(0.0).scroll(ScrollSpec::default()).scroll_fade(ScrollFade::feather(24.0)).child(list)
            .on_scroll_offset_state(move |ui: &mut Ui, at, tx: &mut Tx| {
                ui.places.scrolled(i, at.offset[1], at.viewport[1]);
                tx.live_only();
            })
    }

    fn group(&self, part: &Part, is_gone: bool) -> El {
        let ui = self.ui;
        let made = at_once(rune::el()).key(format!("place {}", part.key)).pin(Some(0.0), Some(0.0), Some(0.0), None).h(if part.shown > 0.0 { part.group.head() + part.shown } else { ROW }).live_offset(&part.seen.at);
        if part.is_hole {
            return made;
        }
        let held = ui.places.held.as_deref().filter(|id| part.group.has(id));
        let is_held = held.is_some() && part.group.ids.len() == 1;
        let side = self.color("back");
        let mut inside = at_once(rune::col()).w_full().h_full().live_scale(&part.seen.press).origin(part.origin[0], part.origin[1]);
        if !part.group.bare {
            inside = inside.child(self.head(part));
        }
        if is_held {
            inside = inside.radius(PAD).continuous_corners().fill(self.color("floating")).box_shadow(Shadow { x: 0.0, y: 0.0, blur: 0.0, spread: 4.0, color: self.color("floating"), inset: false })
                .box_shadow(Shadow { x: 0.0, y: 0.0, blur: 0.0, spread: 5.0, color: self.color("strong"), inset: false }).shadow(8.0, 24.0, self.color("deep"));
        }
        if part.shown > 0.0 {
            let mut body = at_once(rune::col()).key(format!("rows {}", part.group.front)).w_full().h(part.shown).clip_y();
            if let Some(tree) = ui.parts.get(&format!("body {}", part.group.front)) {
                body = body.child(self.node(tree));
            }
            if part.group.open && part.live.is_none() && part.group.tall() < part.group.full - 1.0 {
                let key = part.key;
                body = body.scroll(ScrollSpec::default()).min_h(0.0).scroll_fade(ScrollFade::feather(12.0)).on_scroll_offset_state(move |ui: &mut Ui, at, tx: &mut Tx| {
                    if let Some(part) = ui.places.parts.iter_mut().find(|part| part.key == key) {
                        part.roll = at.offset[1];
                    }
                    tx.live_only();
                });
            }
            if !part.group.bare {
                inside = inside.child(at_once(rune::el()).h(SPACE).w_full());
            }
            inside = inside.child(body);
        }
        let made = drag(&part.group.under, made.fill(side), ui, side, side).live_opacity(&part.seen.alpha).child(at_once(rune::el()).fill(side).live_rect(&part.seen.cap).pin(Some(0.0), Some(0.0), None, None).w(1.0).h(1.0).inert()).child(inside);
        if is_gone { made.inert() } else if is_held || held.is_some() { made.paint_order(1) } else { made }
    }

    /// The titles of a part: one that is alone and has no list is a row like the ones of the views.
    fn head(&self, part: &Part) -> El {
        let group = &part.group;
        let is_chosen = group.heads.iter().any(|head| is(head, "ring")) && self.ui.by_keys;
        let Some(front) = group.heads.iter().find(|head| string(head, "id") == group.front) else { return rune::el() };
        let key = string(front, "key");
        let inside = Drawing { chosen: is_chosen, group: key, ..*self };
        let mut made = at_once(rune::row()).key(format!("head {}", part.key)).w_full().h(ROW).items_center().hover_group_pointer().cursor(Cursor::Grab).live_opacity(&part.seen.head);
        if !group.titled {
            let here = is(front, "here");
            made = self.row(front, made.radius(PAD).continuous_corners().hover_fill(self.color(if here { "selected" } else { "hover" })));
            if here {
                made = shadows("low", |name| self.color(name)).into_iter().fold(made.fill(self.color("selected")), El::box_shadow);
            }
            if is(front, "ring") && self.ui.by_keys {
                made = made.border(2.0, self.color("accent"));
            }
            return self.named(front, made.key(key.to_string())).child(self.tail(&inside, group));
        }
        for tab in &part.tabs {
            if let Some(head) = group.heads.iter().find(|head| string(head, "id") == tab.id) {
                made = made.child(self.tab(part, head, tab));
            }
        }
        if let Some((head, x, _)) = &part.left {
            let w = part.tabs.first().map_or(0.0, |tab| tab.w).max(crate::places::tab_width(string(head, "label")));
            made = made.child(self.name(head, "text").pin(Some(*x + PAD), Some(7.0), None, None).w(w).live_opacity(&part.seen.left).inert());
        }
        let end = part.tabs.last().map_or(0.0, |tab| tab.x + tab.w);
        made.child(self.end(part, front, end, is_chosen)).child(self.tail(&inside, group))
    }

    fn tail(&self, inside: &Drawing<'_>, group: &Group) -> El {
        let made = at_once(rune::row()).pin(None, Some(0.0), Some(4.0 + self.ui.places.taken(group)), Some(0.0)).items_center();
        if group.tail.is_null() || self.ui.places.hand.is_some() { made } else { made.child(inside.node(&group.tail)) }
    }

    fn name(&self, head: &Value, color: &str) -> El {
        at_once(rune::text(string(head, "label").to_string())).font(title_font()).color(self.color(color)).truncate()
    }

    /// What says what a title is, and what the second button of the mouse does on it. A click is heard by what has all the titles.
    fn named(&self, head: &Value, made: El) -> El {
        let mut made = made.role("button").label(string(head, "label").to_string());
        if let Some(on) = head.get("expanded").and_then(Value::as_bool) {
            made = made.expanded(on);
        }
        let Some(what) = head.get("alt").cloned() else { return made };
        made.on_secondary_press(move |_: &mut Ui, at, _| say(json!({ "act": what.clone(), "x": f64::from(at.x), "y": f64::from(at.y) })))
    }

    fn tab(&self, part: &Part, head: &Value, tab: &Tab) -> El {
        let is_many = part.group.ids.len() > 1;
        let is_front = tab.id == part.group.front;
        let is_coming = part.coming.as_deref() == Some(tab.id.as_str());
        let is_pressed = self.ui.places.pressed.as_ref().is_some_and(|(id, _)| *id == tab.id);
        let is_held = is_many && self.ui.places.held.as_deref() == Some(tab.id.as_str());
        let color = if is_coming || is_pressed || is_held || (is_many && is_front) || is(head, "news") { "text" } else if is_many { "faint" } else { "quiet" };
        let made = at_once(rune::row()).key(string(head, "key").to_string()).pin(Some(tab.x), Some(0.0), None, None).w(tab.w).h(ROW).items_center().center().hover_group_pointer();
        let mut made = if tab.is_icon {
            made.child(self.icon(head, 15.0, color)).help(string(head, "label").to_string())
        } else {
            made.child(self.name(head, color).group_color(self.color("text")))
        };
        if is(head, "calls") {
            made = made.child(self.calls().pin(None, Some(9.0), Some(-5.0), None));
        }
        if is(head, "ring") && self.ui.by_keys {
            made = made.radius(PAD).continuous_corners().border(2.0, self.color("accent"));
        }
        if is_held {
            made = made.radius(PAD).continuous_corners().fill(self.color("floating")).border(1.0, self.color("strong"));
        } else if is_coming {
            made = made.live_opacity(&part.seen.coming).live_offset(&part.seen.coming_at);
        }
        let side = self.color("side");
        drag(head, self.named(head, made), self.ui, side, side)
    }

    fn icon(&self, head: &Value, size: f32, color: &str) -> El {
        match self.ui.icons.get(string(head, "icon")) {
            Some(icon) => at_once(rune::icon(icon, size)).color(self.color(color)),
            None => rune::el().size(size, size),
        }
    }

    /// After the titles: how many it has while it is folded, and what says if it is.
    fn end(&self, part: &Part, front: &Value, x: f32, is_chosen: bool) -> El {
        let count = number(front.get("count")).filter(|_| part.group.ids.len() == 1).map(|count| (count as i64).to_string());
        let wide = count.as_ref().map_or(0.0, |count| rune::text::content_widths(count, &[], TextStyle::new(12.0, 500.0)).1.ceil() + 4.0);
        let sign = || match self.ui.icons.get("chevron-down") {
            Some(icon) => at_once(rune::icon(icon, 13.0)).color(self.color("quiet")).pin(Some(0.0), Some(0.0), None, None).live_rotation(&part.seen.turn),
            None => rune::el(),
        };
        let beside = if count.is_some() && is(front, "calls") { 9.0 } else { 0.0 }; // its mark is there
        let mut made = at_once(rune::el()).pin(Some(x - 4.0 + beside), Some(0.0), None, None).w(34.0).h(ROW).inert();
        if let Some(count) = count {
            made = made.child(at_once(rune::text(count)).font(TextStyle::new(12.0, 500.0).lh(18.0).features("'tnum' 1")).color(self.color("quiet")).pin(Some(0.0), Some(7.0), None, None).live_opacity(&part.seen.folded));
        }
        if front.get("expanded").is_none() {
            return made; // there is nothing to unfold
        }
        let shown = if is_chosen { at_once(rune::el()).opacity(1.0) } else { at_once(rune::el()).group_opacity(0.0, 1.0) };
        let at = |made: El| made.pin(Some(wide.max(2.0)), Some(9.5), None, None).size(13.0, 13.0);
        made.child(at(shown).child(sign())).child(at(at_once(rune::el())).live_opacity(&part.seen.folded).child(sign()))
    }

    /// An icon and a name, as the row of a view.
    fn row(&self, head: &Value, made: El) -> El {
        let (here, news) = (is(head, "here"), is(head, "news"));
        let name = at_once(rune::text(string(head, "label").to_string())).font(TextStyle::new(14.0, if news { 600.0 } else if here { 500.0 } else { 400.0 }).lh(21.0)).color(self.color(if here || news { "text" } else { "quiet" })).group_color(self.color("text")).truncate();
        let made = made.px(PAD).gap(PAD).child(at_once(rune::row()).w(20.0).center().child(self.icon(head, 16.0, "faint"))).child(name);
        if is(head, "calls") { made.child(self.calls()) } else { made }
    }

    /// Something notifies the person there.
    fn calls(&self) -> El {
        let mark = at_once(rune::el()).size(15.0, 15.0).role("status").label("For you");
        match self.ui.icons.get("asterisk") {
            Some(icon) => mark.child(at_once(rune::icon(icon, 15.0)).color(self.color("accent"))),
            None => mark,
        }
    }

    fn border(&self, part: &Part) -> El {
        let is_on = self.ui.places.pull.as_ref().is_some_and(|pull| pull.key == part.key);
        let line = at_once(rune::el()).pin(Some(PAD), Some(AIR / 2.0 - 2.0), Some(PAD), None).h(2.0).radius(1.0).fill(self.color("strong"));
        let key = format!("{SIZE}{}", part.group.front);
        let line = if is_on { line } else { line.group_opacity(0.0, 1.0).group_focus_within(key.clone()) };
        let group = &part.group;
        let title = group.heads.iter().find(|head| string(head, "id") == group.front).map_or("", |head| string(head, "label"));
        at_once(rune::row()).key(key).pin(Some(0.0), Some(0.0), Some(0.0), None).h(AIR - SPACE).live_offset(&part.seen.border).hover_group_pointer().cursor(Cursor::ResizeNs).child(line)
            .role("separator").label(format!("Height of {title}")).orientation(Orientation::Horizontal).range_value(f64::from(group.seen()), f64::from(LEAST_ROWS.min(group.count())), f64::from(group.count()))
            .on_drag(pulls(group.front.clone())).on_key(steps(group.front.clone())).focusable(true).tab_always(true).keyboard_focus_only().focus_ring(0.0, 0.0, self.color("strong")).preserve_focus_on_press(true)
    }

    fn fly(&self, fly: &Fly) -> El {
        Drawing { depth: 7, ..*self }.flown(fly)
    }

    fn flown(&self, fly: &Fly) -> El {
        let (line, raised) = (self.color("line"), self.color("back"));
        let corner = |made: El| made.pin(Some(0.0), Some(0.0), None, None);
        let shade = corner(rune::el()).size(10.0, 10.0).radius(12.0).continuous_corners().live_rect(&fly.surface).live_opacity(&fly.shade).shadow(12.0, 32.0, self.color("deep"));
        let back = corner(rune::el()).size(10.0, 10.0).radius(12.0).continuous_corners().fill(raised).border(1.0, line).live_rect(&fly.surface).live_opacity(&fly.back);
        let is_titled = is(&fly.head, "list");
        let head = rune::row().w_full().h(ROW).items_center();
        let head = if is_titled { head.child(self.name(&fly.head, "quiet").pin(Some(PAD), Some(7.0), None, None)) } else { self.row(&fly.head, head) };
        let mut card = at_once(corner(rune::el())).w(fly.wide).h(ROW).origin(0.0, 0.0).live_offset(&fly.card.at).live_scale(&fly.card.scale).live_opacity(&fly.card.alpha).child(head);
        if let Some(tree) = self.ui.parts.get(&format!("body {}", fly.id)) {
            let rows = children(tree);
            for (i, top, high, alpha) in &fly.rows {
                if let Some(row) = rows.get(*i) {
                    card = card.child(rune::col().pin(Some(0.0), Some(ROW + SPACE + top), Some(0.0), None).h(*high).live_opacity(alpha).child(self.node(&bare(row))));
                }
            }
        }
        let face = rune::el().pin(Some(0.0), Some(0.0), Some(0.0), Some(0.0)).radius(PAD).continuous_corners().fill(raised).border(1.0, line).shadow(6.0, 18.0, self.color("deep")).live_opacity(&fly.face);
        let pill = at_once(corner(rune::row())).w(fly.pill_wide).h(ROW).items_center().center().origin(0.0, 0.0).live_offset(&fly.pill.at).live_scale(&fly.pill.scale).live_opacity(&fly.pill.alpha).child(face).child(if fly.is_row { self.row(&fly.head, rune::row().w_full().h(ROW).items_center()) } else { self.name(&fly.head, "text").align(Align::Center) });
        let made = at_once(corner(rune::el())).key(format!("fly {}", fly.id)).w(fly.wide).h(ROW).live_offset(&fly.at).live_opacity(&fly.alpha);
        let made = made.child(shade.inert()).child(back.inert()).child(card.inert()).child(pill.inert());
        if fly.fades.is_some() {
            return made.inert();
        }
        made.on_drag(catches(fly.id.clone())).focusable(false).preserve_focus_on_press(true).cursor(if fly.is_held { Cursor::Grabbing } else { Cursor::Grab })
    }
}
