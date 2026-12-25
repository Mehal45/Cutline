//! The graphics card's encoder through Windows Media Foundation (AMD, NVIDIA, Intel and Qualcomm all come this way).
use crate::{nal, News};
use std::{mem::ManuallyDrop, sync::mpsc};
use windows::{core::*, Win32::{Media::MediaFoundation::*, System::{Com::*, Variant::*}}};

pub type Res<T> = std::result::Result<T, String>;
fn say<T>(r: Result<T>, what: &str) -> Res<T> { r.map_err(|e| format!("{what}: {} ({:#x})", e.message(), e.code().0)) }

pub struct Job { pub w: u32, pub h: u32, pub fps: f64, pub bitrate: u32, pub hevc: bool, pub gop: u32 }
enum In { Picture(Sample, bool), End }
struct Sample(IMFSample);
unsafe impl Send for Sample {} // Media Foundation samples may move between threads

/// The way in: pictures go to the encoder's own thread. Dropping it without end() cancels.
pub struct Feed { tx: mpsc::SyncSender<In>, pub size: usize, fps: f64, i: u32 }

pub fn start(job: Job, tell: impl Fn(News) + Send + 'static) -> Res<Feed> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        say(MFStartup(MF_VERSION, MFSTARTUP_LITE), "Media Foundation")?;
    }
    let (tx, rx) = mpsc::sync_channel::<In>(32);
    let feed = Feed { tx, size: (job.w * job.h * 3 / 2) as usize, fps: job.fps, i: 0 };
    std::thread::spawn(move || {
        let r = unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); run(&job, rx, &tell) };
        tell(match r { Ok(()) => News::text("done", ""), Err(e) => News::text("error", &e) });
    });
    Ok(feed)
}

impl Feed {
    pub fn push(&mut self, d: &[u8], key: bool) -> Res<()> {
        if d.len() < self.size { return Err("a picture of the wrong size".into()); }
        let s = unsafe {
            let buf = say(MFCreateMemoryBuffer(self.size as u32), "memory")?;
            let mut p = std::ptr::null_mut();
            say(buf.Lock(&mut p, None, None), "memory")?;
            std::ptr::copy_nonoverlapping(d.as_ptr(), p, self.size);
            say(buf.Unlock(), "memory")?;
            say(buf.SetCurrentLength(self.size as u32), "memory")?;
            let s = say(MFCreateSample(), "memory")?;
            say(s.AddBuffer(&buf), "memory")?;
            let at = |i: u32| (i as f64 * 1e7 / self.fps).round() as i64;
            say(s.SetSampleTime(at(self.i)), "time")?;
            say(s.SetSampleDuration(at(self.i + 1) - at(self.i)), "time")?;
            s
        };
        self.i += 1;
        self.tx.send(In::Picture(Sample(s), key)).map_err(|_| "the encoder has stopped".to_string())
    }
    pub fn end(self) { let _ = self.tx.send(In::End); }
}

unsafe fn kind(j: &Job, g: &GUID) -> Result<IMFMediaType> {
    let t = MFCreateMediaType()?;
    t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
    t.SetGUID(&MF_MT_SUBTYPE, g)?;
    t.SetUINT64(&MF_MT_FRAME_SIZE, (j.w as u64) << 32 | j.h as u64)?;
    let (n, d) = if j.fps.fract() == 0.0 { (j.fps as u64, 1) } else { ((j.fps * 1001.0).round() as u64, 1001) };
    t.SetUINT64(&MF_MT_FRAME_RATE, n << 32 | d)?;
    t.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, 1 << 32 | 1)?;
    t.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
    t.SetUINT32(&MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709.0 as u32)?;
    t.SetUINT32(&MF_MT_VIDEO_PRIMARIES, MFVideoPrimaries_BT709.0 as u32)?;
    t.SetUINT32(&MF_MT_TRANSFER_FUNCTION, MFVideoTransFunc_sRGB.0 as u32)?;
    t.SetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235.0 as u32)?;
    Ok(t)
}

unsafe fn set(c: &ICodecAPI, id: &GUID, v: impl Into<VARIANT>) -> bool { c.SetValue(id, &v.into()).is_ok() }

/// Sets one encoder up; Err when this one can't do the job (the next is tried).
unsafe fn open(a: &IMFActivate, j: &Job) -> Result<(IMFTransform, ICodecAPI)> {
    let t: IMFTransform = a.ActivateObject()?;
    let at = t.GetAttributes()?;
    at.SetUINT32(&MF_TRANSFORM_ASYNC_UNLOCK, 1)?;
    let c: ICodecAPI = t.cast()?;
    set(&c, &CODECAPI_AVEncCommonRateControlMode, eAVEncCommonRateControlMode_PeakConstrainedVBR.0 as u32);
    set(&c, &CODECAPI_AVEncCommonMeanBitRate, j.bitrate);
    set(&c, &CODECAPI_AVEncCommonMaxBitRate, (j.bitrate as u64 * 3 / 2).min(u32::MAX as u64) as u32);
    set(&c, &CODECAPI_AVEncMPVDefaultBPictureCount, 0u32);
    set(&c, &CODECAPI_AVEncMPVGOPSize, j.gop);
    let o = kind(j, if j.hevc { &MFVideoFormat_HEVC } else { &MFVideoFormat_H264 })?;
    o.SetUINT32(&MF_MT_AVG_BITRATE, j.bitrate)?;
    o.SetUINT32(&MF_MT_MPEG2_PROFILE, if j.hevc { eAVEncH265VProfile_Main_420_8.0 } else { eAVEncH264VProfile_High.0 } as u32)?;
    t.SetOutputType(0, &o, 0)?;
    t.SetInputType(0, &kind(j, &MFVideoFormat_NV12)?, 0)?;
    // Some drivers only listen to these once the format is known.
    set(&c, &CODECAPI_AVEncCommonMeanBitRate, j.bitrate);
    t.ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0)?;
    t.ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0)?;
    Ok((t, c))
}

unsafe fn find(j: &Job) -> Res<(IMFTransform, ICodecAPI, String)> {
    let want = MFT_REGISTER_TYPE_INFO { guidMajorType: MFMediaType_Video, guidSubtype: if j.hevc { MFVideoFormat_HEVC } else { MFVideoFormat_H264 } };
    let (mut list, mut n) = (std::ptr::null_mut::<Option<IMFActivate>>(), 0);
    say(MFTEnumEx(MFT_CATEGORY_VIDEO_ENCODER, MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_SORTANDFILTER, None, Some(&want), &mut list, &mut n), "no encoder list")?;
    let all: Vec<IMFActivate> = (0..n as usize).filter_map(|i| std::ptr::read(list.add(i))).collect();
    CoTaskMemFree(Some(list as _));
    let mut why = "the graphics card has no encoder for this format".to_string();
    for a in &all {
        let (mut name, mut len) = (PWSTR::null(), 0);
        let name = if a.GetAllocatedString(&MFT_FRIENDLY_NAME_Attribute, &mut name, &mut len).is_ok() { let s = name.to_string().unwrap_or_default(); CoTaskMemFree(Some(name.0 as _)); s } else { String::new() };
        match open(a, j) {
            Ok((t, c)) => return Ok((t, c, name)),
            Err(e) => { why = format!("{name}: {} ({:#x})", e.message(), e.code().0); a.ShutdownObject().ok(); }
        }
    }
    Err(why)
}

unsafe fn run(j: &Job, rx: mpsc::Receiver<In>, tell: &dyn Fn(News)) -> Res<()> {
    let (t, c, name) = find(j)?;
    tell(News::text("ready", &name));
    let r = pump(j, &t, &c, rx, tell);
    let _ = t.ProcessMessage(MFT_MESSAGE_NOTIFY_END_STREAMING, 0);
    if let Ok(s) = t.cast::<IMFShutdown>() { s.Shutdown().ok(); }
    r
}

unsafe fn pump(j: &Job, t: &IMFTransform, c: &ICodecAPI, rx: mpsc::Receiver<In>, tell: &dyn Fn(News)) -> Res<()> {
    let events: IMFMediaEventGenerator = say(t.cast(), "events")?;
    let (mut sets, mut sent, mut given, mut got, mut ending) = (nal::Sets::default(), None::<nal::Sets>, 0u32, 0u32, false);
    loop {
        let e = say(events.GetEvent(MEDIA_EVENT_GENERATOR_GET_EVENT_FLAGS(0)), "the encoder stopped")?;
        say(say(e.GetStatus(), "event")?.ok(), "the encoder failed")?;
        let what = say(e.GetType(), "event")?;
        if what == METransformNeedInput.0 as u32 {
            if ending { continue; }
            match rx.recv() {
                Ok(In::Picture(s, key)) => {
                    if key { set(c, &CODECAPI_AVEncVideoForceKeyFrame, 1u32); }
                    say(t.ProcessInput(0, &s.0, 0), "a picture was refused")?;
                    given += 1;
                    tell(News::text("ack", ""));
                }
                Ok(In::End) => { ending = true; say(t.ProcessMessage(MFT_MESSAGE_COMMAND_DRAIN, 0), "finishing")?; }
                Err(_) => return Ok(()), // cancelled
            }
        } else if what == METransformHaveOutput.0 as u32 {
            let mut o = [MFT_OUTPUT_DATA_BUFFER::default()];
            let info = say(t.GetOutputStreamInfo(0), "output")?;
            let own = MFT_OUTPUT_STREAM_PROVIDES_SAMPLES.0 as u32 | MFT_OUTPUT_STREAM_CAN_PROVIDE_SAMPLES.0 as u32;
            if info.dwFlags & own == 0 {
                let s = say(MFCreateSample(), "memory")?;
                say(s.AddBuffer(&say(MFCreateMemoryBuffer(info.cbSize.max(j.w * j.h * 2)), "memory")?), "memory")?;
                o[0].pSample = ManuallyDrop::new(Some(s));
            }
            let mut st = 0;
            let r = t.ProcessOutput(0, &mut o, &mut st);
            let s = ManuallyDrop::take(&mut o[0].pSample);
            ManuallyDrop::drop(&mut o[0].pEvents);
            if let Err(e) = &r {
                if e.code() == MF_E_TRANSFORM_STREAM_CHANGE { let n = say(t.GetOutputAvailableType(0, 0), "format")?; say(t.SetOutputType(0, &n, 0), "format")?; continue; }
            }
            say(r, "a packet was lost")?;
            let s = s.ok_or("an empty packet")?;
            let at = (say(s.GetSampleTime(), "time")? as f64 * j.fps / 1e7).round() as i64;
            if at != got as i64 { return Err(format!("packets out of order ({at} instead of {got})")); }
            let b = say(s.ConvertToContiguousBuffer(), "packet")?;
            let (mut p, mut n) = (std::ptr::null_mut(), 0);
            say(b.Lock(&mut p, None, Some(&mut n)), "packet")?;
            let data = nal::packet(std::slice::from_raw_parts(p, n as usize), j.hevc, &mut sets);
            say(b.Unlock(), "packet")?;
            if sent.is_none() {
                if nal::config(&sets, j.hevc).is_none() { // not in the packets: the format has them
                    if let Ok(ty) = t.GetOutputCurrentType(0) {
                        if let Ok(n) = ty.GetBlobSize(&MF_MT_MPEG_SEQUENCE_HEADER) { let mut h = vec![0; n as usize]; if ty.GetBlob(&MF_MT_MPEG_SEQUENCE_HEADER, &mut h, None).is_ok() { nal::packet(&h, j.hevc, &mut sets); } }
                    }
                }
                tell(News::data("config", 0, false, nal::config(&sets, j.hevc).ok_or("no picture settings came from the encoder")?));
                sent = Some(sets.clone());
            } else if sent.as_ref() != Some(&sets) { return Err("the encoder changed its settings part-way".into()); }
            let key = s.GetUINT32(&MFSampleExtension_CleanPoint).unwrap_or(0) == 1;
            if got == 0 && !key { return Err("the first picture isn't a key frame".into()); }
            tell(News::data("packet", got, key, data));
            got += 1;
        } else if what == METransformDrainComplete.0 as u32 {
            return if got == given { Ok(()) } else { Err(format!("{} pictures were lost", given - got)) };
        }
    }
}
