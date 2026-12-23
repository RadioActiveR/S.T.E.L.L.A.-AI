use std::{os::windows::process::CommandExt, process::Command, sync::Mutex, time::Instant};
use sysinfo::{CpuRefreshKind, Disks, Networks, System};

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
    gpu: Option<Gpu>,
    cores: Vec<f32>,
    ghz: f32,
    swap_used: u64,
    swap_total: u64,
}

// load %, memory used MB, total MB, temperature, watts, core MHz. Some laptops omit a few.
#[derive(serde::Serialize)]
pub struct Gpu { name: String, values: Vec<Option<f32>> }

// NVIDIA cards only
fn gpu() -> Option<Gpu> {
    let out = Command::new("nvidia-smi")
        .args(["--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,clocks.sm", "--format=csv,noheader,nounits"])
        .creation_flags(0x0800_0000) // no console window
        .output()
        .ok()?;
    let text = String::from_utf8(out.stdout).ok()?;
    let mut fields = text.lines().next()?.split(',').map(str::trim);
    let name = fields.next()?.to_string();
    let values: Vec<Option<f32>> = fields.map(|v| v.parse().ok()).collect();
    (values.len() == 6).then_some(Gpu { name, values })
}

#[tauri::command]
pub async fn metrics(monitor: tauri::State<'_, Monitor>) -> Result<Metrics, String> {
    let gpu = gpu();
    let mut guard = monitor.0.lock().map_err(|e| e.to_string())?;
    let (system, networks, last) = &mut *guard;
    system.refresh_cpu_specifics(CpuRefreshKind::nothing().with_cpu_usage().with_frequency());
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
        cores: system.cpus().iter().map(|c| c.cpu_usage()).collect(),
        ghz: system.cpus().first().map_or(0.0, |c| c.frequency() as f32 / 1000.0),
        swap_used: system.used_swap(),
        swap_total: system.total_swap(),
    })
}
