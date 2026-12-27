//! Links the core of Rubric, which is already made for some computers. For the others there is without.rs.
fn main() {
    let target = std::env::var("TARGET").unwrap();
    let place = format!("{}/lib/{target}", env!("CARGO_MANIFEST_DIR"));
    println!("cargo:rerun-if-changed={place}/librubric.a");
    println!("cargo:rustc-check-cfg=cfg(has_core)");
    if !std::path::Path::new(&place).join("librubric.a").exists() {
        return println!("cargo:warning=there is no Live preview in this window: Rubric has no library for {target}. A page has Source and Preview");
    }
    println!("cargo:rustc-cfg=has_core");
    println!("cargo:rustc-link-search=native={place}");
    println!("cargo:rustc-link-lib=static=rubric");
}
