fn main() {
    // tauri-build doesn't watch the icons: without this, regenerated icons only
    // show up after a clean build (the exe and window icons are embedded)
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
