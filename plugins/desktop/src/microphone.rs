//! The microphone, which is of the window because the system gives it to a program that somebody sees. What it hears goes to the plugin in lines, like all the rest, and nothing here listens to it.
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, TryRecvError, channel};
use std::time::Duration;

use rune::rune_json::json;
use rune::{AudioInputConfig, AudioInputError, AudioInputFeeder, AudioInputState, AudioInputStream, MicPermission, Recorder};

use crate::base64;
use crate::ui::say;

const RATE: u32 = 16_000;
/// A tenth of a second.
const PIECE: usize = 1_600;
const LOOK: Duration = Duration::from_millis(50);
/// Where a person allows it, in a system that asks.
const ALLOW: &str = if cfg!(windows) { "Settings, Privacy & security, Microphone" } else { "System Settings, Privacy & Security, Microphone" };

/// It closes when this is dropped.
pub struct Microphone(#[expect(dead_code)] Sender<()>);

fn deaf(why: &str) {
    say(json!({ "deaf": why }));
}

fn denied() {
    deaf(&format!("guri cannot use the microphone. Allow it in {ALLOW}"));
}

fn start(is_synthetic: bool) -> Result<(AudioInputStream, Option<AudioInputFeeder>), AudioInputError> {
    let config = AudioInputConfig::new(RATE, 1);
    if is_synthetic { AudioInputStream::open_synthetic(config).map(|(stream, feeder)| (stream, Some(feeder))) } else { Ok((AudioInputStream::open(config)?, None)) }
}

/// Says what it hears until it is closed. If the plugin does not read for some 2 seconds, Rune drops the oldest sound without a word.
fn listen(closed: &Receiver<()>, is_synthetic: bool) {
    let (stream, feeder) = match start(is_synthetic) {
        Ok(opened) => opened,
        Err(AudioInputError::PermissionDenied(_)) => return denied(),
        Err(error) => return deaf(&format!("The microphone could not open: {error}")),
    };
    say(json!({ "hears": true }));
    let mut piece = [0.0_f32; PIECE];
    let mut lost = None;
    while lost.is_none() && matches!(closed.recv_timeout(LOOK), Err(RecvTimeoutError::Timeout)) {
        if let Some(feeder) = &feeder {
            feeder.push_sine(440.0, 0.2, PIECE / 2);
        }
        while stream.available_samples() >= PIECE {
            stream.try_read_samples(&mut piece);
            say(json!({ "heard": base64::encode(&piece.iter().flat_map(|one| one.to_le_bytes()).collect::<Vec<_>>()) }));
        }
        if let AudioInputState::DeviceLost(why) = stream.state() {
            lost = Some(why);
        }
    }
    stream.stop(); // in Linux its own thread would keep it open
    if let Some(why) = lost {
        deaf(&format!("The microphone stopped: {why}"));
    }
}

/// Opens it once the person allows it, unless it was closed before they answered.
pub fn open(is_synthetic: bool) -> Microphone {
    let (open, closed) = channel();
    Recorder::request_permission(move |permission| {
        if matches!(closed.try_recv(), Err(TryRecvError::Disconnected)) {
            return;
        }
        if permission != MicPermission::Granted {
            return denied();
        }
        std::thread::spawn(move || listen(&closed, is_synthetic));
    });
    Microphone(open)
}
