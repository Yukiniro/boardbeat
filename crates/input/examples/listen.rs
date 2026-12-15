//! Prints every keyboard event the system reports, one per line, for checking
//! key mapping and repeat handling on real hardware.
//!
//! cargo run -p boardbeat-input --example listen [seconds]

use std::io::Write;
use std::time::{Duration, Instant};

use boardbeat_input::{InputEvent, InputService, Permission};

fn main() {
    let seconds: u64 = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(30);
    if boardbeat_input::request_permission() != Permission::Granted {
        eprintln!("keyboard observation is not permitted; grant Input Monitoring and run again");
        std::process::exit(1);
    }
    let start = Instant::now();
    let sink = Box::new(move |event: InputEvent| {
        let mut out = std::io::stdout().lock();
        let _ = writeln!(out, "{:>8.3}s {event:?}", start.elapsed().as_secs_f64());
        let _ = out.flush();
    });
    match InputService::start(sink) {
        Ok(_service) => {
            println!("listening for {seconds}s");
            std::thread::sleep(Duration::from_secs(seconds));
        }
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
    println!("stopped");
}
