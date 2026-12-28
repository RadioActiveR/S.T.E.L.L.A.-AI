fn main() {
    // Rebuild the program whenever the icon changes
    println!("cargo:rerun-if-changed=icons/icon.ico");
    tauri_build::build()
}
