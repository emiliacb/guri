//! The icon of the program in Windows, which in the other systems is in the package, and the manifest: without it a question of the system has no buttons of its own.
fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    #[cfg(windows)]
    {
        use rune_update::win_install::resources::{Resources, embed};
        embed(&Resources::new("icon.ico".as_ref(), "windows.manifest".as_ref(), "guri-desktop.exe", env!("CARGO_PKG_VERSION")).names("guri", "guri", "guri")).unwrap();
    }
}
