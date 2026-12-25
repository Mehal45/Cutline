//! Cutline's fast video writer for Windows, loaded by desktop/encoder.cjs in a process of its own (so a graphics
//! driver that crashes never takes the editor with it). The editor draws every picture itself; this only turns
//! finished pictures (NV12) into H.264/HEVC with the graphics card's own encoder, and gives the packets back.
mod mf;
mod nal;
mod shared;

use napi::{bindgen_prelude::*, threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode}};
use napi_derive::napi;

/// kind: "ready" (text = the encoder's name), "ack" (a picture was taken), "config" (data = avcC/hvcC),
/// "packet" (data, n, key), "done", "error" (text).
#[napi(object)]
pub struct News { pub kind: String, pub text: Option<String>, pub n: Option<u32>, pub key: Option<bool>, pub data: Option<Buffer> }
impl News {
    fn text(kind: &str, t: &str) -> Self { News { kind: kind.into(), text: Some(t.into()), n: None, key: None, data: None } }
    fn data(kind: &str, n: u32, key: bool, d: Vec<u8>) -> Self { News { kind: kind.into(), text: None, n: Some(n), key: Some(key), data: Some(d.into()) } }
}
type Tell = ThreadsafeFunction<News, (), News, Status, false>;

#[napi]
pub struct Encoder { inner: Option<mf::Feed> }

#[napi]
impl Encoder {
    #[napi(constructor)]
    pub fn new(w: u32, h: u32, fps: f64, bitrate: u32, hevc: bool, gop: u32, tell: Tell) -> Result<Self> {
        if w % 4 != 0 || h % 2 != 0 || !(64..=8192).contains(&w) || !(64..=8192).contains(&h) || !(1.0..=480.0).contains(&fps) { return Err(Error::from_reason("this size isn't supported")); }
        let job = mf::Job { w, h, fps, bitrate, hevc, gop: gop.max(1) };
        Ok(Encoder { inner: Some(mf::start(job, move |n| { tell.call(n, ThreadsafeFunctionCallMode::NonBlocking); }).map_err(Error::from_reason)?) })
    }
    /// One picture: NV12, width * height * 3 / 2 bytes (more is ignored). Copied before this returns.
    #[napi]
    pub fn push(&mut self, picture: Uint8Array, key: bool) -> Result<()> {
        self.inner.as_mut().ok_or_else(|| Error::from_reason("already finished"))?.push(&picture, key).map_err(Error::from_reason)
    }
    /// The same, for a picture that lies in shared memory.
    #[napi]
    pub fn push_shared(&mut self, block: &Shared, at: u32, key: bool) -> Result<()> {
        let f = self.inner.as_mut().ok_or_else(|| Error::from_reason("already finished"))?;
        block.0.get(at as usize, f.size).and_then(|d| f.push(d, key)).map_err(Error::from_reason)
    }
    #[napi]
    pub fn end(&mut self) { if let Some(f) = self.inner.take() { f.end(); } }
}

/// Memory that several processes see under the same name.
#[napi]
pub struct Shared(shared::Block);

#[napi]
impl Shared {
    #[napi(constructor)]
    pub fn new(name: String, size: u32) -> Result<Self> { shared::Block::open(&name, size as usize).map(Shared).map_err(Error::from_reason) }
    #[napi]
    pub fn put(&self, at: u32, d: Uint8Array) -> Result<()> { self.0.put(at as usize, &d).map_err(Error::from_reason) }
}
