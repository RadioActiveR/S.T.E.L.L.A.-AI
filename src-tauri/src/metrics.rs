use std::{os::windows::process::CommandExt, process::Command, sync::Mutex, time::Instant};
use sysinfo::{Disks, Networks, System};

pub struct Monitor(Mutex<(System, Networks, Instant)>);

impl Monitor {
    pub fn new() -> Self {
        Self(Mutex::new((System::new(), Networks::new_with_refreshed_list(), Instant::now())))
    }
}

#[derive(serde::Serialize)]
pub struct Metrics {
    cpu: f32,
    ram_used: u64,
    ram_total: u64,
    disk_used: u64,
    disk_total: u64,
    down: f64,
    up: f64,
    uptime: u64,
    gpu: Option<Vec<f32>>, // load %, memory used MB, memory total MB, temperature
}

// NVIDIA cards only
fn gpu() -> Option<Vec<f32>> {
    let out = Command::new("nvidia-smi")
        .args(["--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader,nounits"])
        .creation_flags(0x0800_0000) // no console window
        .output()
        .ok()?;
    let text = String::from_utf8(out.stdout).ok()?;
    let values: Vec<f32> = text.lines().next()?.split(',').filter_map(|v| v.trim().parse().ok()).collect();
    (values.len() == 4).then_some(values)
}

#[tauri::command]
pub async fn metrics(monitor: tauri::State<'_, Monitor>) -> Result<Metrics, String> {
    let gpu = gpu();
    let mut guard = monitor.0.lock().map_err(|e| e.to_string())?;
    let (system, networks, last) = &mut *guard;
    system.refresh_cpu_usage();
    system.refresh_memory();
    networks.refresh(true);
    let seconds = last.elapsed().as_secs_f64().max(0.1);
    *last = Instant::now();
    let disks = Disks::new_with_refreshed_list();

    Ok(Metrics {
        cpu: system.global_cpu_usage(),
        ram_used: system.used_memory(),
        ram_total: system.total_memory(),
        disk_used: disks.iter().map(|d| d.total_space() - d.available_space()).sum(),
        disk_total: disks.iter().map(|d| d.total_space()).sum(),
        down: networks.iter().map(|(_, n)| n.received()).sum::<u64>() as f64 / seconds,
        up: networks.iter().map(|(_, n)| n.transmitted()).sum::<u64>() as f64 / seconds,
        uptime: System::uptime(),
        gpu,
    })
}
