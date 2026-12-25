//! One block of memory that several processes see: the receivers put pictures in, the encoder's process takes them out.
use windows::{core::HSTRING, Win32::{Foundation::*, System::Memory::*}};

pub struct Block { handle: HANDLE, at: *mut u8, pub size: usize }
unsafe impl Send for Block {}

impl Block {
    pub fn open(name: &str, size: usize) -> Result<Self, String> {
        unsafe {
            let handle = CreateFileMappingW(INVALID_HANDLE_VALUE, None, PAGE_READWRITE, (size as u64 >> 32) as u32, size as u32, &HSTRING::from(format!("Local\\{name}"))).map_err(|e| e.message())?;
            let v = MapViewOfFile(handle, FILE_MAP_ALL_ACCESS, 0, 0, size);
            if v.Value.is_null() { let _ = CloseHandle(handle); return Err("no shared memory".into()); }
            Ok(Block { handle, at: v.Value as *mut u8, size })
        }
    }
    pub fn put(&self, at: usize, d: &[u8]) -> Result<(), String> {
        if at.checked_add(d.len()).is_none_or(|e| e > self.size) { return Err("outside the shared memory".into()); }
        unsafe { std::ptr::copy_nonoverlapping(d.as_ptr(), self.at.add(at), d.len()); }
        Ok(())
    }
    /// Only for a part that its writer has finished with.
    pub fn get(&self, at: usize, n: usize) -> Result<&[u8], String> {
        if at.checked_add(n).is_none_or(|e| e > self.size) { return Err("outside the shared memory".into()); }
        Ok(unsafe { std::slice::from_raw_parts(self.at.add(at), n) })
    }
}
impl Drop for Block { fn drop(&mut self) { unsafe { let _ = UnmapViewOfFile(MEMORY_MAPPED_VIEW_ADDRESS { Value: self.at as _ }); let _ = CloseHandle(self.handle); } } }

#[cfg(test)]
mod tests {
    #[test]
    fn two_views_one_block() {
        let n = format!("cutline-test-{}", std::process::id());
        let (a, b) = (super::Block::open(&n, 100).unwrap(), super::Block::open(&n, 100).unwrap());
        a.put(90, &[7; 10]).unwrap();
        assert_eq!(b.get(90, 10).unwrap(), [7; 10]);
        assert!(a.put(91, &[7; 10]).is_err() && b.get(usize::MAX, 2).is_err());
    }
}
