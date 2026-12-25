// Reads each layer's ffn_norm weights from a GGUF model file
use std::collections::HashMap;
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

struct Tensor { dims: Vec<u64>, kind: u32, offset: u64 }

// Opens the file and lists every tensor with where its data begins
fn open(path: &str) -> io::Result<(R, HashMap<String, Tensor>)> {
    let mut reader = BufReader::new(File::open(path)?);
    let r = &mut reader;
    if &bytes::<4>(r)? != b"GGUF" { return Err(io::Error::other("not a GGUF file")); }
    u32_(r)?; // version
    let (count, keys) = (u64_(r)?, u64_(r)?);
    let mut align = 32;
    for _ in 0..keys {
        let key = text(r)?;
        let kind = u32_(r)?;
        if key == "general.alignment" && kind == 4 { align = u32_(r)? as u64; } else { skip(r, kind)?; }
    }
    let mut tensors = HashMap::new();
    for _ in 0..count {
        let name = text(r)?;
        let dims = (0..u32_(r)?).map(|_| u64_(r)).collect::<io::Result<Vec<_>>>()?;
        let (kind, offset) = (u32_(r)?, u64_(r)?);
        tensors.insert(name, Tensor { dims, kind, offset });
    }
    let start = r.stream_position()?.div_ceil(align) * align;
    for t in tensors.values_mut() { t.offset += start; }
    Ok((reader, tensors))
}

fn floats(r: &mut R, t: &Tensor) -> io::Result<Vec<f32>> {
    if t.kind != 0 { return Err(io::Error::other("normalization weights are not F32")); }
    r.seek(SeekFrom::Start(t.offset))?;
    (0..t.dims.iter().product::<u64>()).map(|_| Ok(f32::from_le_bytes(bytes(r)?))).collect()
}

fn average(values: &[f32], groups: usize) -> Vec<f32> {
    values.chunks(values.len().div_ceil(groups).max(1))
        .map(|c| c.iter().map(|v| v.abs()).sum::<f32>() / c.len() as f32)
        .collect()
}

fn half(bits: u16) -> f32 {
    let sign = if bits & 0x8000 != 0 { -1.0 } else { 1.0 };
    let (exp, frac) = (((bits >> 10) & 31) as i32, (bits & 1023) as f32);
    sign * if exp == 0 { frac * 2f32.powi(-24) } else { (1.0 + frac / 1024.0) * 2f32.powi(exp - 15) }
}

// Reads one weight, unpacking the compressed block that holds it
fn weight(r: &mut R, t: &Tensor, index: u64) -> io::Result<f32> {
    let (block, n) = (index / 32, (index % 32) as usize);
    Ok(match t.kind {
        0 => { r.seek(SeekFrom::Start(t.offset + index * 4))?; f32::from_le_bytes(bytes(r)?) }
        1 => { r.seek(SeekFrom::Start(t.offset + index * 2))?; half(u16::from_le_bytes(bytes(r)?)) }
        2 => { // Q4_0: a scale, then 16 bytes holding 32 four-bit values
            r.seek(SeekFrom::Start(t.offset + block * 18))?;
            let scale = half(u16::from_le_bytes(bytes(r)?));
            let packed = bytes::<16>(r)?[n % 16];
            let nibble = if n < 16 { packed & 15 } else { packed >> 4 };
            (nibble as i32 - 8) as f32 * scale
        }
        8 => { // Q8_0: a scale, then 32 signed bytes
            r.seek(SeekFrom::Start(t.offset + block * 34))?;
            let scale = half(u16::from_le_bytes(bytes(r)?));
            bytes::<32>(r)?[n] as i8 as f32 * scale
        }
        12 => { // Q4_K: blocks of 256 with a scale and minimum for every 32 values
            let (block, n) = (index / 256, (index % 256) as usize);
            r.seek(SeekFrom::Start(t.offset + block * 144))?;
            let scale = half(u16::from_le_bytes(bytes(r)?));
            let min = half(u16::from_le_bytes(bytes(r)?));
            let packed = bytes::<12>(r)?;
            let values = bytes::<128>(r)?;
            let (pair, local) = (n / 64, n % 64);
            let j = 2 * pair + local / 32;
            let (s, m) = if j < 4 {
                (packed[j] & 63, packed[j + 4] & 63)
            } else {
                ((packed[j + 4] & 15) | ((packed[j - 4] >> 6) << 4), (packed[j + 4] >> 4) | ((packed[j] >> 6) << 4))
            };
            let byte = values[32 * pair + local % 32];
            let q = if local < 32 { byte & 15 } else { byte >> 4 };
            scale * s as f32 * q as f32 - min * m as f32
        }
        14 => { // Q6_K: blocks of 256 with a scale for every 16 values
            let (block, n) = (index / 256, (index % 256) as usize);
            r.seek(SeekFrom::Start(t.offset + block * 210))?;
            let low = bytes::<128>(r)?;
            let high = bytes::<64>(r)?;
            let scales = bytes::<16>(r)?;
            let d = half(u16::from_le_bytes(bytes(r)?));
            let (half_block, part, l) = (n / 128, (n % 128) / 32, n % 32);
            let byte = low[64 * half_block + 32 * (part % 2) + l];
            let four = if part < 2 { byte & 15 } else { byte >> 4 };
            let two = (high[32 * half_block + l] >> (2 * part)) & 3;
            let q = (four | (two << 4)) as i32 - 32;
            d * scales[8 * half_block + l / 16 + 2 * part] as i8 as f32 * q as f32
        }
        other => return Err(io::Error::other(format!("this model's compression (type {other}) is not supported yet"))),
    })
}

// An 8 by 8 sample of connections, spread evenly across a matrix
fn sample(r: &mut R, t: &Tensor) -> io::Result<Vec<f32>> {
    let (inputs, outputs) = (t.dims[0], t.dims[1]);
    let mut values = Vec::with_capacity(64);
    for from in 0..8 {
        for to in 0..8 {
            let index = (to * outputs / 8 + outputs / 16) * inputs + from * inputs / 8 + inputs / 16;
            values.push(weight(r, t, index)?);
        }
    }
    Ok(values)
}

#[derive(serde::Serialize)]
pub struct Layer { norms: [Vec<f32>; 2], links: [Vec<f32>; 2] }

fn find<'a>(tensors: &'a HashMap<String, Tensor>, layer: usize, name: &str) -> io::Result<&'a Tensor> {
    let full = format!("blk.{layer}.{name}.weight");
    tensors.get(&full).ok_or_else(|| io::Error::other(format!("{full} is missing")))
}

fn samples(path: &str) -> io::Result<Vec<Layer>> {
    let (mut r, t) = open(path)?;
    (0..).take_while(|i| t.contains_key(&format!("blk.{i}.attn_norm.weight"))).map(|i| {
        Ok(Layer {
            norms: [
                average(&floats(&mut r, find(&t, i, "attn_norm")?)?, 8),
                average(&floats(&mut r, find(&t, i, "ffn_norm")?)?, 8),
            ],
            links: [
                sample(&mut r, find(&t, i, "attn_output")?)?,
                sample(&mut r, find(&t, i, "ffn_down")?)?,
            ],
        })
    }).collect()
}

// About 160 values per ring for the Layer Weight Core
fn read(path: &str) -> io::Result<Vec<Vec<f32>>> {
    let (mut r, t) = open(path)?;
    (0..).map_while(|i| t.get(&format!("blk.{i}.ffn_norm.weight")))
        .map(|tensor| Ok(average(&floats(&mut r, tensor)?, 160)))
        .collect()
}

#[tauri::command]
pub async fn layer_samples(path: String) -> Result<Vec<Layer>, String> {
    samples(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn layer_weights(path: String) -> Result<Vec<Vec<f32>>, String> {
    read(&path).map_err(|e| e.to_string())
}
