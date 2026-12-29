use crate::GameRuleEntry;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

const TAG_END: u8 = 0;
const TAG_BYTE: u8 = 1;
const TAG_SHORT: u8 = 2;
const TAG_INT: u8 = 3;
const TAG_LONG: u8 = 4;
const TAG_FLOAT: u8 = 5;
const TAG_DOUBLE: u8 = 6;
const TAG_BYTE_ARRAY: u8 = 7;
const TAG_STRING: u8 = 8;
const TAG_LIST: u8 = 9;
const TAG_COMPOUND: u8 = 10;
const TAG_INT_ARRAY: u8 = 11;
const TAG_LONG_ARRAY: u8 = 12;

#[derive(Debug, Clone)]
enum NbtValue {
    Byte(i8),
    Short(i16),
    Int(i32),
    Long(i64),
    Float(f32),
    Double(f64),
    ByteArray(Vec<i8>),
    String(String),
    List(u8, Vec<NbtValue>),
    Compound(Vec<(String, NbtValue)>),
    IntArray(Vec<i32>),
    LongArray(Vec<i64>),
}

struct Cursor<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Cursor<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }

    fn read_bytes(&mut self, n: usize) -> Result<&'a [u8], String> {
        let end = self
            .pos
            .checked_add(n)
            .ok_or_else(|| "Desbordamiento leyendo NBT".to_string())?;
        if end > self.data.len() {
            return Err("EOF inesperado leyendo NBT".to_string());
        }
        let slice = &self.data[self.pos..end];
        self.pos = end;
        Ok(slice)
    }

    fn read_u8(&mut self) -> Result<u8, String> {
        Ok(self.read_bytes(1)?[0])
    }

    fn read_i8(&mut self) -> Result<i8, String> {
        Ok(self.read_u8()? as i8)
    }

    fn read_i16(&mut self) -> Result<i16, String> {
        let b = self.read_bytes(2)?;
        Ok(i16::from_be_bytes([b[0], b[1]]))
    }

    fn read_u16(&mut self) -> Result<u16, String> {
        let b = self.read_bytes(2)?;
        Ok(u16::from_be_bytes([b[0], b[1]]))
    }

    fn read_i32(&mut self) -> Result<i32, String> {
        let b = self.read_bytes(4)?;
        Ok(i32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn read_i64(&mut self) -> Result<i64, String> {
        let b = self.read_bytes(8)?;
        Ok(i64::from_be_bytes([
            b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
        ]))
    }

    fn read_f32(&mut self) -> Result<f32, String> {
        let b = self.read_bytes(4)?;
        Ok(f32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn read_f64(&mut self) -> Result<f64, String> {
        let b = self.read_bytes(8)?;
        Ok(f64::from_be_bytes([
            b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
        ]))
    }

    fn read_string(&mut self) -> Result<String, String> {
        let len = self.read_u16()? as usize;
        let b = self.read_bytes(len)?;
        Ok(String::from_utf8_lossy(b).to_string())
    }

    fn read_payload(&mut self, tag_id: u8) -> Result<NbtValue, String> {
        match tag_id {
            TAG_BYTE => Ok(NbtValue::Byte(self.read_i8()?)),
            TAG_SHORT => Ok(NbtValue::Short(self.read_i16()?)),
            TAG_INT => Ok(NbtValue::Int(self.read_i32()?)),
            TAG_LONG => Ok(NbtValue::Long(self.read_i64()?)),
            TAG_FLOAT => Ok(NbtValue::Float(self.read_f32()?)),
            TAG_DOUBLE => Ok(NbtValue::Double(self.read_f64()?)),
            TAG_BYTE_ARRAY => {
                let len = self.read_i32()?.max(0) as usize;
                let mut v = Vec::with_capacity(len);
                for _ in 0..len {
                    v.push(self.read_i8()?);
                }
                Ok(NbtValue::ByteArray(v))
            }
            TAG_STRING => Ok(NbtValue::String(self.read_string()?)),
            TAG_LIST => {
                let elem_id = self.read_u8()?;
                let len = self.read_i32()?.max(0) as usize;
                let mut v = Vec::with_capacity(len);
                for _ in 0..len {
                    v.push(self.read_payload(elem_id)?);
                }
                Ok(NbtValue::List(elem_id, v))
            }
            TAG_COMPOUND => {
                let mut fields = Vec::new();
                loop {
                    let id = self.read_u8()?;
                    if id == TAG_END {
                        break;
                    }
                    let name = self.read_string()?;
                    let val = self.read_payload(id)?;
                    fields.push((name, val));
                }
                Ok(NbtValue::Compound(fields))
            }
            TAG_INT_ARRAY => {
                let len = self.read_i32()?.max(0) as usize;
                let mut v = Vec::with_capacity(len);
                for _ in 0..len {
                    v.push(self.read_i32()?);
                }
                Ok(NbtValue::IntArray(v))
            }
            TAG_LONG_ARRAY => {
                let len = self.read_i32()?.max(0) as usize;
                let mut v = Vec::with_capacity(len);
                for _ in 0..len {
                    v.push(self.read_i64()?);
                }
                Ok(NbtValue::LongArray(v))
            }
            other => Err(format!("Tag NBT no soportado: {other}")),
        }
    }
}

fn tag_id(val: &NbtValue) -> u8 {
    match val {
        NbtValue::Byte(_) => TAG_BYTE,
        NbtValue::Short(_) => TAG_SHORT,
        NbtValue::Int(_) => TAG_INT,
        NbtValue::Long(_) => TAG_LONG,
        NbtValue::Float(_) => TAG_FLOAT,
        NbtValue::Double(_) => TAG_DOUBLE,
        NbtValue::ByteArray(_) => TAG_BYTE_ARRAY,
        NbtValue::String(_) => TAG_STRING,
        NbtValue::List(_, _) => TAG_LIST,
        NbtValue::Compound(_) => TAG_COMPOUND,
        NbtValue::IntArray(_) => TAG_INT_ARRAY,
        NbtValue::LongArray(_) => TAG_LONG_ARRAY,
    }
}

fn write_string(out: &mut Vec<u8>, s: &str) -> Result<(), String> {
    let bytes = s.as_bytes();
    let len = u16::try_from(bytes.len())
        .map_err(|_| format!("Cadena NBT demasiado larga: {}", bytes.len()))?;
    out.extend_from_slice(&len.to_be_bytes());
    out.extend_from_slice(bytes);
    Ok(())
}

fn write_payload(out: &mut Vec<u8>, val: &NbtValue) -> Result<(), String> {
    match val {
        NbtValue::Byte(v) => out.push(*v as u8),
        NbtValue::Short(v) => out.extend_from_slice(&v.to_be_bytes()),
        NbtValue::Int(v) => out.extend_from_slice(&v.to_be_bytes()),
        NbtValue::Long(v) => out.extend_from_slice(&v.to_be_bytes()),
        NbtValue::Float(v) => out.extend_from_slice(&v.to_be_bytes()),
        NbtValue::Double(v) => out.extend_from_slice(&v.to_be_bytes()),
        NbtValue::ByteArray(v) => {
            out.extend_from_slice(&(v.len() as i32).to_be_bytes());
            for b in v {
                out.push(*b as u8);
            }
        }
        NbtValue::String(s) => write_string(out, s)?,
        NbtValue::List(elem_id, items) => {
            out.push(*elem_id);
            out.extend_from_slice(&(items.len() as i32).to_be_bytes());
            for item in items {
                write_payload(out, item)?;
            }
        }
        NbtValue::Compound(fields) => {
            for (name, v) in fields {
                out.push(tag_id(v));
                write_string(out, name)?;
                write_payload(out, v)?;
            }
            out.push(TAG_END);
        }
        NbtValue::IntArray(v) => {
            out.extend_from_slice(&(v.len() as i32).to_be_bytes());
            for n in v {
                out.extend_from_slice(&n.to_be_bytes());
            }
        }
        NbtValue::LongArray(v) => {
            out.extend_from_slice(&(v.len() as i32).to_be_bytes());
            for n in v {
                out.extend_from_slice(&n.to_be_bytes());
            }
        }
    }
    Ok(())
}

fn read_nbt_file(path: &Path) -> Result<(String, NbtValue), String> {
    let raw_gz = fs::read(path)
        .map_err(|e| format!("No se pudo leer {}: {e}", path.display()))?;
    let mut decoder = GzDecoder::new(raw_gz.as_slice());
    let mut buf = Vec::new();
    decoder
        .read_to_end(&mut buf)
        .map_err(|e| format!("No se pudo descomprimir {}: {e}", path.display()))?;

    let mut cursor = Cursor::new(&buf);
    let root_id = cursor.read_u8()?;
    if root_id != TAG_COMPOUND {
        return Err(format!("Raíz NBT inesperada: {root_id}"));
    }
    let root_name = cursor.read_string()?;
    let root_val = cursor.read_payload(root_id)?;
    Ok((root_name, root_val))
}

fn write_nbt_file(path: &Path, root_name: &str, root_val: &NbtValue) -> Result<(), String> {
    let mut raw = Vec::new();
    raw.push(tag_id(root_val));
    write_string(&mut raw, root_name)?;
    write_payload(&mut raw, root_val)?;

    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    encoder
        .write_all(&raw)
        .map_err(|e| format!("No se pudo comprimir NBT: {e}"))?;
    let gz = encoder
        .finish()
        .map_err(|e| format!("Error finalizando gzip NBT: {e}"))?;

    crate::fs_utils::atomic_write(path, &gz)?;
    Ok(())
}

pub fn game_rules_path(server_dir: &Path) -> PathBuf {
    let props = crate::info::parse_properties(&server_dir.join("server.properties"));
    let level_name = props
        .get("level-name")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("world");
    server_dir
        .join(level_name)
        .join("data")
        .join("minecraft")
        .join("game_rules.dat")
}

pub fn read_game_rules(server_dir: &Path) -> Result<Vec<GameRuleEntry>, String> {
    let path = game_rules_path(server_dir);
    if !path.is_file() {
        return Err(format!("No se encontró {}", path.display()));
    }
    let (_, root) = read_nbt_file(&path)?;
    let NbtValue::Compound(root_fields) = root else {
        return Err("Formato inválido en game_rules.dat".to_string());
    };
    let Some((_, NbtValue::Compound(data_fields))) =
        root_fields.iter().find(|(k, _)| k == "data")
    else {
        return Err("No se encontró el campo 'data' en game_rules.dat".to_string());
    };

    let mut rules = Vec::new();
    for (key, val) in data_fields {
        match val {
            NbtValue::Byte(b) => rules.push(GameRuleEntry {
                key: key.clone(),
                rule_type: "bool".to_string(),
                value: if *b != 0 {
                    "true".to_string()
                } else {
                    "false".to_string()
                },
            }),
            NbtValue::Int(n) => rules.push(GameRuleEntry {
                key: key.clone(),
                rule_type: "int".to_string(),
                value: n.to_string(),
            }),
            NbtValue::String(s) => rules.push(GameRuleEntry {
                key: key.clone(),
                rule_type: if s == "true" || s == "false" {
                    "bool".to_string()
                } else {
                    "int".to_string()
                },
                value: s.clone(),
            }),
            _ => {}
        }
    }

    rules.sort_by(|a, b| a.key.cmp(&b.key));
    Ok(rules)
}

pub fn write_game_rules(
    server_dir: &Path,
    entries: &[GameRuleEntry],
) -> Result<Vec<GameRuleEntry>, String> {
    let path = game_rules_path(server_dir);
    if !path.is_file() {
        return Err(format!("No se encontró {}", path.display()));
    }
    let (root_name, mut root) = read_nbt_file(&path)?;
    let NbtValue::Compound(ref mut root_fields) = root else {
        return Err("Formato inválido en game_rules.dat".to_string());
    };
    let Some((_, NbtValue::Compound(ref mut data_fields))) =
        root_fields.iter_mut().find(|(k, _)| k == "data")
    else {
        return Err("No se encontró el campo 'data' en game_rules.dat".to_string());
    };

    for entry in entries {
        let new_val = match entry.rule_type.as_str() {
            "bool" => {
                let b = match entry.value.trim().to_ascii_lowercase().as_str() {
                    "true" | "1" => 1i8,
                    "false" | "0" => 0i8,
                    other => {
                        return Err(format!(
                            "Valor booleano inválido para {}: {other}",
                            entry.key
                        ))
                    }
                };
                NbtValue::Byte(b)
            }
            "int" => {
                let n = entry
                    .value
                    .trim()
                    .parse::<i32>()
                    .map_err(|_| format!("Entero inválido para {}: {}", entry.key, entry.value))?;
                NbtValue::Int(n)
            }
            other => {
                return Err(format!("Tipo de gamerule no soportado ({other}) para {}", entry.key));
            }
        };

        if let Some((_, existing)) = data_fields.iter_mut().find(|(k, _)| k == &entry.key) {
            *existing = new_val;
        } else {
            data_fields.push((entry.key.clone(), new_val));
        }
    }

    write_nbt_file(&path, &root_name, &root)?;
    read_game_rules(server_dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_real_game_rules_file() {
        let dir = crate::info::resolve_default_server_dir();
        let rules = read_game_rules(&dir).expect("should read game_rules.dat");
        assert!(!rules.is_empty());
        assert!(rules.iter().any(|r| r.key == "minecraft:keep_inventory"));
        assert!(rules.iter().any(|r| r.key == "minecraft:random_tick_speed"));
        println!("Loaded {} gamerules", rules.len());
    }
}
