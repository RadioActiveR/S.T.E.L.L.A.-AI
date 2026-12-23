// Reads each layer's ffn_norm weights from a GGUF model file
use std::fs::File;
use std::io::{self, BufReader, Read, Seek, SeekFrom};

type R = BufReader<File>;

fn bytes<const N: usize>(r: &mut R) -> io::Result<[u8; N]> {
    let mut b = [0; N];
    r.read_exact(&mut b)?;
    Ok(b)
}
fn u32_(r: &mut R) -> io::Result<u32> { Ok(u32::from_le_bytes(bytes(r)?)) }
fn u64_(r: &mut R) -> io::Result<u64> { Ok(u64::from_le_bytes(bytes(r)?)) }
fn text(r: &mut R) -> io::Result<String> {
    let mut b = vec![0; u64_(r)? as usize];
    r.read_exact(&mut b)?;
    Ok(String::from_utf8_lossy(&b).into_owned())
}

// Steps over one metadata value
fn skip(r: &mut R, kind: u32) -> io::Result<()> {
    let size: i64 = match kind {
        0 | 1 | 7 => 1,
        2 | 3 => 2,
        4..=6 => 4,
        10..=12 => 8,
        8 => u64_(r)? as i64,
        9 => {
            let inner = u32_(r)?;
            for _ in 0..u64_(r)? { skip(r, inner)?; }
            0
        }
        _ => return Err(io::Error::other("unknown value type")),
    };
    r.seek_relative(size)
}

fn read(path: &str) -> io::Result<Vec<Vec<f32>>> {
    let r = &mut BufReader::new(File::open(path)?);
    if &bytes::<4>(r)? != b"GGUF" { return Err(io::Error::other("not a GGUF file")); }
    u32_(r)?; // version
    let (tensors, keys) = (u64_(r)?, u64_(r)?);
    let mut align = 32;
    for _ in 0..keys {
        let key = text(r)?;
        let kind = u32_(r)?;
        if key == "general.alignment" && kind == 4 { align = u32_(r)? as u64; } else { skip(r, kind)?; }
    }

    let mut wanted = Vec::new();
    for _ in 0..tensors {
        let name = text(r)?;
        let mut count = 1;
        for _ in 0..u32_(r)? { count *= u64_(r)?; }
        let (kind, offset) = (u32_(r)?, u64_(r)?);
        let layer = name.strip_prefix("blk.").and_then(|n| n.strip_suffix(".ffn_norm.weight"));
        if let Some(Ok(layer)) = layer.map(str::parse::<usize>) {
            if kind == 0 { wanted.push((layer, count as usize, offset)); } // 0 = F32
        }
    }
    wanted.sort();
    let start = r.stream_position()?.div_ceil(align) * align;

    wanted.into_iter().map(|(_, count, offset)| {
        r.seek(SeekFrom::Start(start + offset))?;
        let mut raw = vec![0; count * 4];
        r.read_exact(&mut raw)?;
        let values: Vec<f32> = raw.chunks_exact(4)
            .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]).abs())
            .collect();
        // Average down to about 160 values per ring
        Ok(values.chunks(count.div_ceil(160).max(1))
            .map(|c| c.iter().sum::<f32>() / c.len() as f32)
            .collect())
    }).collect()
}

#[tauri::command]
pub async fn layer_weights(path: String) -> Result<Vec<Vec<f32>>, String> {
    read(&path).map_err(|e| e.to_string())
}
