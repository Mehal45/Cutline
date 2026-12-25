# Cutline

A free, open-source CapCut-style video editor for Windows, Mac and Android. No account, no watermark, no upload: everything runs on your own device.

## Download

**Click the button for your device. The download starts by itself.**

<p>
  <a href="https://github.com/Mehal45/Cutline/releases/latest/download/Cutline-Setup-Windows.exe"><img src="docs/download-windows.svg" alt="Download for Windows" width="284"></a>
  <a href="https://github.com/Mehal45/Cutline/releases/latest/download/Cutline-Mac.dmg"><img src="docs/download-mac.svg" alt="Download for Mac" width="284"></a>
  <a href="https://github.com/Mehal45/Cutline/releases/latest/download/Cutline-Android.apk"><img src="docs/download-android.svg" alt="Download for Android" width="284"></a>
</p>

You don't need a GitHub account, and you don't need the green **Code** button: that one is for programmers.

## How to install

### Windows

1. Click **[Download for Windows](https://github.com/Mehal45/Cutline/releases/latest/download/Cutline-Setup-Windows.exe)** and wait for the download to finish.
2. Open the file **`Cutline-Setup-Windows.exe`** from your **Downloads** folder.
3. If a blue box says *"Windows protected your PC"*, click **More info**, then **Run anyway**. Windows shows this because the app isn't code-signed yet (signing costs money).
4. Click **Next** until it finishes. Cutline is now on your desktop and in the Start menu.

To remove it: **Settings → Apps → Installed apps → Cutline → Uninstall**.

### Mac

1. Click **[Download for Mac](https://github.com/Mehal45/Cutline/releases/latest/download/Cutline-Mac.dmg)** and wait for the download to finish.
2. Open the file **`Cutline-Mac.dmg`** from your **Downloads** folder and drag **Cutline** into **Applications**.
3. Open Cutline. The first time, macOS blocks it because it isn't notarized by Apple. Open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to the Cutline message.
   - Or run this once in Terminal: `xattr -dr com.apple.quarantine /Applications/Cutline.app`

### Android

1. Open this page on your phone and tap **[Download for Android](https://github.com/Mehal45/Cutline/releases/latest/download/Cutline-Android.apk)**. If the browser warns about the file type, tap **Download anyway**.
2. Open the file **`Cutline-Android.apk`** from your notifications or your **Downloads** folder.
3. Android asks whether your browser may install apps, because Cutline isn't from the Play Store. Tap **Settings**, turn on **Allow from this source**, and go back.
4. Tap **Install**, then **Open**.

Finished videos are in your gallery, in **Movies › Cutline**. Pinch to zoom the timeline, and press and hold a clip for its menu. Cutline updates itself: when a new version is ready, tap **Update** in the bar at the top; your projects stay. The first time, Android asks you to allow Cutline to install updates.

### Good to know

- **Internet:** on a computer, Cutline needs a connection to start, because a few editor libraries load online. The Android app starts without it. The caption model downloads once, the first time you use Auto captions.
- **Your videos never leave your device.** Editing, captions and export all run locally.
- **Updates:** Cutline checks for a new version when it opens and shows a bar when one is out. On Windows, click **Update now**, then **Restart & update**: it saves your project, installs the new version and opens again. On Android it is downloaded in the background and you just tap **Update**. On a Mac the button downloads the new `.dmg`. Check by hand or turn the automatic check off in **Menu › Settings › Updates**. (Versions before 1.23 can't update themselves: install 1.23 once from the release page.)

## What it can do

- **Multi-track:** a main video track plus picture-in-picture layers, audio tracks (music, voice-overs) and timeline effects
- **Keyframes** for position, scale, rotation, opacity, volume, colour, effect strength and masks, with a curve editor
- **83 GPU effects, 32 filters, 14 colour adjustments and 67 transitions**, all live in the preview
- **85 in and out animations and 38 constant ones** for clips and texts: whole, letter by letter, word by word or line by line
- **Built-in library:** 14 music tracks, 32 sound effects (made for Cutline, free to use in any video) and 53 animated stickers
- **Background removal** for people, plus a **chroma key** (green screen)
- **Auto-captions** (Whisper) and **text-to-speech** with 16 natural voices (Kokoro), both on-device
- **Voice cleanup** (reduce noise, enhance voice, level loudness) and **13 voice effects** (chipmunk, robot, telephone…)
- **My presets:** save a text's whole look (font, size, colour, shadow, position, animation, length) and add it again in one click (or make it the default for **T** / Add text); save adjustment layers and audio settings (volume, fades, cleanup, voice effect) the same way
- **3D text:** real depth, bevel and light, in gold, chrome, brushed metal, plastic, matte, neon or flat colour. Turn it in 3D with keyframes, bring its letters in one by one (flip, fly in, drop and bounce, tumble, assemble…) and keep it moving (sway, spin, float, wave…). 8 ready looks in Text › 3D text
- **Motion blur and wiggle** on clips, layers and texts, like in After Effects
- **Edit many clips at once:** select several clips and the inspector shows Audio (volume, ±dB that keeps their balance, mute, fades, cleanup, voice effect), Adjust (filter, colour, effects) and Speed for all of them; audio and adjustment presets apply to every selected clip in one click
- **Media kits** (desktop app): save the music, sound effects and clips you use in every video and add them all to the library with one click
- **Text boxes:** titles stay on one straight line (Enter starts a new one); drag the side handles in the preview to set a text box width it wraps to, and the corners to resize
- **Titles:** 32 built-in fonts plus every font installed on your computer, outline, shadow, background plate, letter spacing and 18 presets
- **Keyframes:** click a keyframe on the timeline to jump to it and edit its values, drag it to move it, right-click or Delete to remove it; **Keyframe all** (Transform) keys position, scale, rotation and opacity together
- **Speed curves:** smooth speed ramps (e.g. normal → fast → normal) with presets and an editable curve, plus one-click smooth (ease in & out) motion for keyframes
- **Preview quality** Full / ½ / ¼ for smooth playback on slower computers (export is always full quality)
- **Smooth preview** (⚡ in the viewer bar, off until you turn it on): light 720p copies of your videos are made in the background, so scrubbing, fast-forward and animations play smoothly even with OBS recordings. Building pauses while you play or export, and copies are reused next time (desktop app). Export always uses the originals
- **Sound on text:** give a title a sound effect (drag it from the library onto the text, right-click › Sound with this text, or the text's Sound section). It plays as the in-animation finishes, when the text appears, or after a delay you choose, follows the text when you move it, and can be applied to every text or caption at once
- **Smooth speed at cuts:** right-click a cut ◆ or a clip to ease the speed into the next clip, in from the previous one, or across the cut (0.3, 0.6 or 1 s ramp)
- **Exact numbers:** every slider has a number box you can type into; volume is shown in decibels (0 dB = unchanged, −6 dB = half)
- **Cut fast:** split, trim, ripple delete, merge, freeze frame, detach audio, speed 0.1–10×, magnetic snapping
- **Timeline toggles (right of the timeline toolbar), like CapCut:** main track magnet (off = deleting, trimming or moving a main clip leaves empty space; on again closes the gaps), auto snapping, linkage (texts, layers, audio and effects move with the main clip they sit on) and preview axis (hover over the timeline to preview that moment)
- **Masks:** Video › Mask: rectangle, square, circle, ellipse, heart, star, split and band; drag the shape in the player to move, resize, rotate and round its corners; feather and invert. **Keyframe the mask** keys its position, size and rotation so the shape moves and grows over time (after that, dragging it adds a keyframe at the playhead)
- **Crop tool:** Crop button next to Freeze / Mirror (and in the timeline toolbar): drag the box in the player, with Free, Original, 16:9, 9:16, 1:1, 4:3 and 3:4
- **Shapes:** library › Shapes: rectangles, circles, triangles, polygons, stars, hearts, speech bubbles, lines and many arrows; fill, outline or both, colours with opacity, outline width, size and corner radius
- **Copy / paste settings:** copy every setting of a text or clip (style, font, animation, position, effects…) and paste it onto one or many others (Ctrl+Alt+C / Ctrl+Alt+V)
- **Text:** Bold / Italic / Underline / Caps buttons, no outline by default, opacity for outline and shadow, and "Remember these settings for new texts"
- **Settings (Ctrl+,):** projects folder, autosave interval, open the last project on start, export defaults (resolution, frame rate, format, quality), hardware or software encoder, export folder, preview quality and frame rate, picture / text length, GPU acceleration
- **Remembers durations:** new transitions and in / out animations start with the length you used last
- **Preview frame rate:** play the preview at 60, 30, 24, 20 or 15 fps to save CPU / GPU
- **Timeline:** the time ruler stays at the top when you scroll; dragging the playhead to the edge scrolls the timeline; dark scrollbars
- **Text tracks:** a text added on top of another goes onto its own text row (Text 1, Text 2…) instead of overlapping; drag texts between rows. Higher rows show on top
- **Replace clip:** drag a video or picture from the library onto a clip and choose *Replace clip*; a trimmer opens already set to the clip's length (e.g. the first 5 s of a 10 s video for a 5 s clip), drag it to pick the part you want. Position, effects, filter, animation and keyframes stay
- **Blend modes, crop and flips** on any clip or layer
- **Saved elements:** right-click a clip or layer › **Save as element** to keep it with all its settings (e.g. a green screen with its key, size and position done). The **Elements** tab adds it to any project in one click or by dragging, and brings in the file if it isn't in the library yet
- **Compound clips:** select clips, layers and texts and press **Alt+G** (or right-click › Create compound clip) to pack them into one clip you can trim, speed up, move and add effects to. Double-click it to edit what's inside (◂ Back returns), nest them as deep as you like, reuse them from the library, or **Break apart** to unpack
- **Long recordings of any size:** multi-GB OBS recordings (MKV or MP4) are read a piece at a time, so they export quickly, with their sound, without loading the whole file into memory
- **Opening projects:** double-click a `.cutline` file (or Open with › Cutline) to open it
- **Smooth motion export:** export 60 fps recordings at 90 or 120 fps with GPU motion interpolation (or frame blending), plus optional light motion blur (both off by default); also smooths slow motion
- **Lower under voice:** music gets quieter by itself while someone talks, and follows the voice when you move or cut clips
- **Markers:** name points on the time ruler (Shift+M), jump between them, split everything at one
- **Export prepared while you edit** (Windows, Mac and Android): in quiet moments Cutline already makes the finished pieces of your video, so Export only has to join them: a 5 minute 1080p60 video in about 7 seconds instead of 2½ minutes on a Windows PC. After a change only the pieces it touches are made again. Uses up to 8 GB of disk space (1.5 GB on a phone); switch it off in Settings › Export
- **Update an earlier export:** change a few seconds and put only that part into the video you exported before; the rest is copied without quality loss
- **Checked exports:** the finished file is opened again and compared with the timeline; anything wrong is marked for you
- **Export** H.264, HEVC, AV1 or VP9 MP4 up to 4K 120 fps at any bitrate (e.g. 40,000 kbps), plus WAV audio and PNG stills
- **Projects** save and open as `.cutline` files. The desktop app saves by itself: every 20 seconds, when you switch projects and when you close it (new projects go to Documents › Cutline Projects), and work from a crash comes back automatically. It opens on a Home screen of recent projects

## Run from source (developers)

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/Mehal45/Cutline.git
cd Cutline
npm install
npm start            # the desktop app
npm run web          # or: in Chrome/Edge at http://localhost:5173 (no install needed)
npm run dist:win     # build the Windows installer into dist/
npm run dist:mac     # build the Mac .dmg (run this on a Mac)
```

**Releases:** pushing a tag like `v1.0.1` makes GitHub Actions build the Windows and Mac installers and publish a release. The signed Android app is added to it by hand as `Cutline-Android.apk`. Keep the file names the same in every release: the download buttons above and the app's own updates depend on them.

## Use

**Layout:** a familiar desktop-editor workspace:
- **Top bar:** Menu (open, save, import, export, shortcuts), the save status, the project name and **Export**.
- **Left:** media library with icon tabs: Media, Audio, Text, Effects, Transitions, Captions, Filters and Adjustment, each with a sub-menu.
- **Centre:** the player with timecode, play controls, preview quality, canvas ratio, guides and fullscreen.
- **Right:** properties tabs (Video · Effects · Audio · Speed · Animation · Adjust). Video has Basic, Remove BG and Mask.
- **Bottom:** the timeline, with a tool bar and per-track lock / hide / mute buttons.


- **Import** clips (or drop files on the left panel). They go into the **media library**, not straight onto the timeline.
- **Preview before adding:** click a library item to play it in the viewer. Mark **In** / **Out** (I / O) to use only part of it. Press **Add to timeline** (Enter) or **Add as layer**.
- **Other ways to add:** double-click a library item, click **＋ Add** / **＋ Layer** on it, or drag it straight onto the timeline where you want it.
- **Edit in the preview:** click a clip, layer or text to select it, drag to move (it snaps to the centre), drag a corner to resize, or drag the top handle to rotate (hold Shift to snap to 15°).
- **Timeline:** drag edges to trim and drag items to move them; the clip follows the mouse. Drag main-track clips left/right to reorder them, or up to turn them into a layer; drag a layer down onto the main track to put it back. Hold a dragged clip near the edge and the timeline keeps scrolling. Zoom from about 2 hours on screen down to single frames (Ctrl + mouse wheel, the slider, or **⤢ Fit**). Drag across empty space to box-select, and Shift/Ctrl+click to add to the selection. **🧲 Snap** lines edges up with the playhead and other clips. Drag the top edge of the timeline to resize it.
- **Inspector tabs** (right panel), for a selected clip or layer:
  - **Basic:** position, size, opacity, speed, timing, blend mode, crop, flips, freeze frame and merge.
  - **Colour:** filters and adjustments.
  - **Effects:** everything that changes how the clip looks, in one list: effects (switch off, swap, reorder, set the amount), filter, colour changes, mask, shadow, animations and transition. Click the ✦ on a timeline clip to open it.
  - **Cutout:** remove the background or a colour.
  - **Audio:** volume, fades, cleanup and voice effects.
  - **Animate:** in/out animations and keyframe curves.
- **Keyframes:** move the playhead and press **◆** next to any slider. Move the playhead again and change the value, and it animates between them. Yellow diamonds on the timeline show where the keyframes are.
- **Effects / Filters tabs** (left panel) show live previews on the current frame. Click one to apply it to the selected clips, or with nothing selected to add a timeline effect over everything below it. **+ Adjustment layer** grades every clip under it at once.
- **Audio tab:** add music, or type text and press **Generate voice-over** (text-to-speech; the ~90 MB voice model downloads once).
- **Auto captions** transcribes the timeline audio on your computer and adds word-highlighted captions.
  - **Style all captions at once:** select a caption and tick **Apply changes to all captions**. Font, size, colours, outline, shadow, background and in/out animation then change on every caption.
  - **Edit several at once:** press **Select all** (or box-select texts on the timeline). The inspector shows one set of font, size, colour, animation and position controls for all of them.
- **File menu:** new, open, save (Ctrl+S), save as, export the current frame (PNG) and export the audio (WAV).
- **Export:** choose the resolution (720p–4K), frame rate (24–60), format (H.264, HEVC, AV1, VP9) and quality.

### Shortcuts

Press **?** in the app for the full list. On a Mac, use ⌘ where it says Ctrl.

| Keys | Action |
|---|---|
| Space | Play / pause |
| ← → (Shift: 1 s) · Home / End | Step a frame · jump to start / end |
| Ctrl + mouse wheel | Zoom the timeline around the pointer (trackpad pinch too) |
| Shift + mouse wheel | Scroll the timeline sideways |
| + / − · Ctrl+= / Ctrl+− · Ctrl+0 · Shift+Z | Zoom the timeline in / out · reset zoom · fit the whole project |
| S | Split the selection (or the main clip) at the playhead |
| S / Ctrl+B | Split the selected items at the playhead |
| Ctrl+Shift+B | Split everything under the playhead |
| B | Razor tool: click a clip to cut it there |
| H · middle mouse drag | Hand tool: drag to pan the timeline |
| Delete · Shift+Delete · Esc | Delete · ripple delete · clear selection (or leave a tool) |
| Q · W | Delete the part of the clip before · after the playhead |
| V · Right-click ◇ | Select tool · remove all keyframes of that property |
| M · F · N · G | Mute · freeze frame · snapping · preview guides |
| Ctrl+Z · Ctrl+Y (or Ctrl+Shift+Z) | Undo · redo |
| Ctrl+C · Ctrl+X · Ctrl+V | Copy · cut · paste at the playhead |
| Ctrl+D · Ctrl+A | Duplicate · select all |
| Shift+M · Alt+← / Alt+→ | Add a marker · jump to the previous / next marker |
| Ctrl+I · Ctrl+E | Import media · export |
| Ctrl+S · Ctrl+Shift+S · Ctrl+O · Ctrl+W · Ctrl+Q | Save · save as · open · close project · quit |

## Headless export and the Cutline MCP

Cutline can export without opening a window, so scripts and AI assistants can make videos:

```
Cutline --export project.cutline --out video.mp4 --opts '{"fps":60,"res":1080,"quality":"max"}'
Cutline --export project.cutline --out video-2.mp4 --opts '{"fps":60,"res":1080,"quality":"max","base":"video.mp4","ranges":[[12,14.5]]}'
Cutline --export project.cutline --out frame.png --opts '{"frame":12.5}'
```

It prints `PROGRESS 0.42` lines, then `DONE <path>` or `ERROR <message>`, and runs beside an open Cutline window
(it uses its own settings folder). On macOS the program is `/Applications/Cutline.app/Contents/MacOS/Cutline`.

`mcp/` is an MCP server (Model Context Protocol) built on this: an assistant can create and edit projects
(clips, texts, audio, keyframes, backgrounds, zooms inside a framed clip), look at any frame and export, then open
the result in Cutline for you to change by hand. Install with `cd mcp && npm install`, then add it to your
assistant, e.g. `claude mcp add cutline -- node /path/to/cutline/mcp/server.mjs`.

Project fields added in 1.25: `tiltX` / `tiltY` / `perspective` (3D tilt, keyframeable), `shadow`, `border` on clips;
`behind: true` on texts (sits behind the person); `backgrounds: [{ start, dur, type: "glow"|"gradient", colors }]`.

## Files

| File | What it does |
|---|---|
| `src/store.js` | Project model (seconds): main track, texts, layers, audio, timeline effects; undo/redo snapshots |
| `src/keyframes.js` | Keyframe values, easing curves (Bézier), splitting |
| `src/animations.js`, `src/transitions.js` | In, out and constant animations; the newer transitions |
| `src/native-encoder.js`, `desktop/encoder.cjs`, `native/encoder` | Fast export on Windows: the graphics card's encoder, driven from Rust |
| `src/fx.js` | GPU colour grading, filters, chroma key and the effect catalogue (WebGL2) |
| `src/text3d.js` | 3D text: letters as bevelled 3D shapes, materials, light, per-letter motion (WebGL2) |
| `src/phone.js`, `src/phone.css` | Phone layout and touch |
| `src/ready.js`, `src/export-method.js` | Export pieces made in advance; which way of writing is quickest on this computer |
| `src/audiofx.js`, `src/voice-worklet.js` | Volume, fades, voice cleanup and voice effects (Web Audio + AudioWorklet), shared by preview and export |
| `src/segment.js` | Background removal for people (MediaPipe selfie segmenter) |
| `src/tts.js`, `src/tts-worker.js` | Text-to-speech (Kokoro-82M via kokoro-js) |
| `src/project-io.js` | Saving/opening `.cutline` projects, relinking media, autosave |
| `src/ui/*.js` | Inspector, timeline, effect/filter/audio/text catalogues, fonts, shared UI pieces |
| `src/engine.js` | Compositing, animation presets, text rendering, WebGL transition shaders, video sync |
| `src/export.js` | Offline audio mix + WebCodecs H.264/AAC encode → mp4-muxer |
| `src/decode.js` | mp4box demux + forward-only WebCodecs decoders that feed export frames |
| `src/captions.js`, `src/whisper-worker.js` | Whisper (transformers.js) in a worker; words → caption segments |
| `src/actions.js` | Editing commands: split, delete, clipboard, speed, transitions, playback clock |
| `src/app.js` | UI (React + htm): panels, preview transform overlay, timeline, shortcuts |
| `desktop/main.cjs`, `desktop/preload.cjs` | Desktop app (Electron): serves the editor and local media files, file dialogs, autosave |
| `desktop/updater.cjs`, `src/ui/updates.js` | In-app updates from GitHub Releases |
| `android/` | Android app. Build: `npm install && npm run build` in `android/web`, then `gradle assembleDebug` in `android` |
| `server.mjs` | Run in a normal browser instead (`npm run web`) |
| `.github/workflows/release.yml` | Builds the Windows and Mac installers on each version tag |

## Known limits

- **Internet on first use:** the editor libraries, fonts and AI models (captions, voices, background removal) load online. After the first use the models are cached.
- **Smooth preview copies take disk space** (about 1 GB per hour of video, in the app's data folder). Turn ⚡ off to stop making them.
- **Fast export needs MP4, MOV or MKV clips** (H.264, HEVC, VP9 or AV1, if the computer can decode the codec); smooth-motion export needs this fast path too. Other files export through a much slower seek-per-frame path.
- **Sped-up audio changes pitch in the exported file.** The live preview keeps the original pitch.
- **Volume above 100%, voice cleanup and voice effects** are heard in the preview once you've pressed play once (browsers only start audio processing after a click).
- **Background removal** handles people only (not arbitrary objects), and text-to-speech speaks English only.
- **Projects opened in the browser version** ask you to locate media files again; the desktop app remembers where they are.
- **Video formats:** anything Chromium plays works (H.264/HEVC/VP9/AV1 in MP4, MOV, MKV or WebM). Some ProRes, DNxHD and old camera formats can't be shown; Cutline says so on import, and converting them to MP4 (H.264) with HandBrake fixes it.
- **Installed fonts:** they appear automatically in the desktop app. In a browser, click **Show fonts installed on this computer** and allow it once.

## Third-party models and libraries

Cutline's own code is MIT. It downloads these at run time; none of them are bundled:

- [Whisper](https://huggingface.co/Xenova/whisper-tiny.en) via [Transformers.js](https://github.com/huggingface/transformers.js) (Apache-2.0)
- [Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) (Apache-2.0) via [kokoro-js](https://github.com/hexgrad/kokoro) (Apache-2.0), which uses espeak-ng (GPL-3.0) for pronunciation
- [MediaPipe selfie segmenter](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter) (Apache-2.0)
- [Google Fonts](https://fonts.google.com) (SIL Open Font License)
- React, htm, mp4box.js and mp4-muxer (MIT/BSD)
- [Lucide](https://lucide.dev) icons (ISC), bundled in `src/vendor/lucide`
