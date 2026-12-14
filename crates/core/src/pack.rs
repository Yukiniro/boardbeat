use std::collections::{BTreeMap, HashMap};
use std::fmt;
use std::io::Cursor;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::SoundGroup;

/// Samples quieter than this before the first strike are dropped, so the
/// sound starts the moment the key goes down.
const SILENCE_THRESHOLD: f32 = 0.004;
const PRE_ROLL_SECONDS: f32 = 0.0005;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    format_version: u32,
    id: String,
    name: String,
    #[serde(default)]
    description: Option<String>,
    author: String,
    license: String,
    #[serde(default)]
    source: Option<String>,
    groups: BTreeMap<SoundGroup, GroupFiles>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct GroupFiles {
    down: Vec<String>,
    #[serde(default)]
    up: Vec<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackInfo {
    pub id: String,
    pub name: String,
    /// One line on how the pack sounds, shown next to its name.
    pub description: Option<String>,
    pub author: String,
    pub license: String,
    pub source: Option<String>,
}

/// Decoded interleaved stereo audio.
#[derive(Clone, Debug)]
pub struct Sample {
    pub sample_rate: u32,
    pub frames: Vec<[f32; 2]>,
}

#[derive(Clone, Debug, Default)]
pub struct GroupSamples {
    pub down: Vec<usize>,
    pub up: Vec<usize>,
}

/// A sound pack decoded into memory, with every group resolved so lookups
/// never need a fallback branch.
#[derive(Debug)]
pub struct Soundpack {
    pub info: PackInfo,
    samples: Vec<Sample>,
    groups: [GroupSamples; SoundGroup::ALL.len()],
}

#[derive(Debug)]
pub enum PackError {
    Io { file: String, source: std::io::Error },
    Manifest(serde_json::Error),
    UnsupportedVersion(u32),
    MissingDefaultGroup,
    UnsafePath(String),
    Decode { file: String, message: String },
}

impl fmt::Display for PackError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            PackError::Io { file, source } => write!(f, "cannot read {file}: {source}"),
            PackError::Manifest(e) => write!(f, "invalid pack.json: {e}"),
            PackError::UnsupportedVersion(v) => write!(f, "unsupported pack formatVersion {v}"),
            PackError::MissingDefaultGroup => {
                write!(f, "pack.json needs a \"default\" group with at least one down sample")
            }
            PackError::UnsafePath(p) => write!(f, "sample path must stay inside the pack: {p}"),
            PackError::Decode { file, message } => write!(f, "cannot decode {file}: {message}"),
        }
    }
}

impl std::error::Error for PackError {}

impl Soundpack {
    pub fn load_dir(dir: &Path) -> Result<Soundpack, PackError> {
        let read = |name: &str| {
            std::fs::read(dir.join(name)).map_err(|source| PackError::Io { file: name.to_owned(), source })
        };
        let manifest = read("pack.json")?;
        let manifest = std::str::from_utf8(&manifest)
            .map_err(|e| PackError::Decode { file: "pack.json".into(), message: e.to_string() })?;
        Soundpack::from_manifest(manifest, read)
    }

    pub fn from_manifest(
        manifest: &str,
        mut read: impl FnMut(&str) -> Result<Vec<u8>, PackError>,
    ) -> Result<Soundpack, PackError> {
        let manifest: Manifest = serde_json::from_str(manifest).map_err(PackError::Manifest)?;
        if manifest.format_version != 1 {
            return Err(PackError::UnsupportedVersion(manifest.format_version));
        }
        if manifest.groups.get(&SoundGroup::Default).is_none_or(|g| g.down.is_empty()) {
            return Err(PackError::MissingDefaultGroup);
        }

        let mut samples = Vec::new();
        let mut index_of: HashMap<String, usize> = HashMap::new();
        let mut load = |name: &String| -> Result<usize, PackError> {
            if let Some(&i) = index_of.get(name) {
                return Ok(i);
            }
            if !is_safe_relative(name) {
                return Err(PackError::UnsafePath(name.clone()));
            }
            let sample = decode_wav(&read(name)?)
                .map_err(|message| PackError::Decode { file: name.clone(), message })?;
            samples.push(trim_leading_silence(sample));
            index_of.insert(name.clone(), samples.len() - 1);
            Ok(samples.len() - 1)
        };

        let mut declared: BTreeMap<SoundGroup, GroupSamples> = BTreeMap::new();
        for (group, files) in &manifest.groups {
            let down = files.down.iter().map(&mut load).collect::<Result<Vec<_>, _>>()?;
            let up = files.up.iter().map(&mut load).collect::<Result<Vec<_>, _>>()?;
            declared.insert(*group, GroupSamples { down, up });
        }
        let fallback = declared[&SoundGroup::Default].clone();
        let groups = SoundGroup::ALL.map(|group| match declared.get(&group) {
            Some(g) if !g.down.is_empty() => g.clone(),
            _ => fallback.clone(),
        });

        Ok(Soundpack {
            info: PackInfo {
                id: manifest.id,
                name: manifest.name,
                description: manifest.description,
                author: manifest.author,
                license: manifest.license,
                source: manifest.source,
            },
            samples,
            groups,
        })
    }

    pub fn group(&self, group: SoundGroup) -> &GroupSamples {
        &self.groups[group as usize]
    }

    pub fn sample(&self, index: usize) -> &Sample {
        &self.samples[index]
    }

    pub fn sample_count(&self) -> usize {
        self.samples.len()
    }
}

fn is_safe_relative(name: &str) -> bool {
    let path = Path::new(name);
    !name.is_empty()
        && path.components().all(|c| matches!(c, std::path::Component::Normal(_)))
}

fn decode_wav(bytes: &[u8]) -> Result<Sample, String> {
    let mut reader = hound::WavReader::new(Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let spec = reader.spec();
    let channels = usize::from(spec.channels);
    if channels == 0 || channels > 2 {
        return Err(format!("{channels} channels; only mono and stereo are supported"));
    }
    let raw: Vec<f32> = match spec.sample_format {
        hound::SampleFormat::Float => reader.samples::<f32>().collect::<Result<_, _>>(),
        hound::SampleFormat::Int => {
            let scale = 1.0 / (1_i64 << (spec.bits_per_sample - 1)) as f32;
            reader.samples::<i32>().map(|s| s.map(|v| v as f32 * scale)).collect()
        }
    }
    .map_err(|e| e.to_string())?;
    let frames = raw
        .chunks_exact(channels)
        .map(|c| if channels == 1 { [c[0], c[0]] } else { [c[0], c[1]] })
        .collect();
    Ok(Sample { sample_rate: spec.sample_rate, frames })
}

fn trim_leading_silence(mut sample: Sample) -> Sample {
    let first_loud = sample
        .frames
        .iter()
        .position(|f| f[0].abs().max(f[1].abs()) > SILENCE_THRESHOLD)
        .unwrap_or(0);
    let pre_roll = (sample.sample_rate as f32 * PRE_ROLL_SECONDS) as usize;
    sample.frames.drain(..first_loud.saturating_sub(pre_roll));
    sample
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav(frames: &[i16]) -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 48_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut w = hound::WavWriter::new(&mut out, spec).unwrap();
        for &f in frames {
            w.write_sample(f).unwrap();
        }
        w.finalize().unwrap();
        out.into_inner()
    }

    fn pack(manifest: &str) -> Result<Soundpack, PackError> {
        let mut silent_then_click = vec![0_i16; 480];
        silent_then_click.extend([16_000, -16_000, 8_000]);
        Soundpack::from_manifest(manifest, |_| Ok(wav(&silent_then_click)))
    }

    #[test]
    fn missing_groups_fall_back_to_default_and_shared_files_decode_once() {
        let p = pack(
            r#"{"formatVersion":1,"id":"t","name":"T","author":"a","license":"CC0",
                "groups":{"default":{"down":["a.wav","b.wav"],"up":["u.wav"]},
                          "space":{"down":["s.wav"],"up":["u.wav"]}}}"#,
        )
        .unwrap();
        assert_eq!(p.sample_count(), 4);
        assert_eq!(p.group(SoundGroup::Enter).down, p.group(SoundGroup::Default).down);
        assert_eq!(p.group(SoundGroup::Space).down.len(), 1);
        assert_eq!(p.group(SoundGroup::Space).up, p.group(SoundGroup::Default).up);
    }

    #[test]
    fn leading_silence_is_trimmed_to_a_short_pre_roll() {
        let p = pack(
            r#"{"formatVersion":1,"id":"t","name":"T","author":"a","license":"CC0",
                "groups":{"default":{"down":["a.wav"]}}}"#,
        )
        .unwrap();
        let s = p.sample(0);
        assert_eq!(s.frames.len(), 24 + 3);
        assert_eq!(s.frames[0], [0.0, 0.0]);
    }

    #[test]
    fn rejects_paths_that_escape_the_pack() {
        let err = pack(
            r#"{"formatVersion":1,"id":"t","name":"T","author":"a","license":"CC0",
                "groups":{"default":{"down":["../secret.wav"]}}}"#,
        )
        .unwrap_err();
        assert!(matches!(err, PackError::UnsafePath(_)));
    }

    #[test]
    fn requires_a_default_group() {
        let err = pack(
            r#"{"formatVersion":1,"id":"t","name":"T","author":"a","license":"CC0",
                "groups":{"space":{"down":["a.wav"]}}}"#,
        )
        .unwrap_err();
        assert!(matches!(err, PackError::MissingDefaultGroup));
    }
}
