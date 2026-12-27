//! Links the core of Rubric, which is already made.
fn main() {
    let here = env!("CARGO_MANIFEST_DIR");
    println!("cargo:rerun-if-changed={here}/librubric.a");
    println!("cargo:rustc-link-search=native={here}");
    println!("cargo:rustc-link-lib=static=rubric");
}
