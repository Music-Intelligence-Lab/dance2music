# Feature Tutorials

The browser translation is now available locally:

- [Open a website setup in the Mac app](#open-a-website-setup-in-the-mac-app)
- [Play with MRT3 Accompaniment](#play-with-mrt3-accompaniment)
- [Share a Live setup](#share-a-live-setup)
- [Pair watches or M5StickS3 units in Live](#pair-watches-or-m5sticks3-units-in-live)
- [Play Spectral Bass in Live](#play-spectral-bass-in-live)
- [Play the instrument in JavaScript](#play-anthonys-instrument-in-the-browser)
- [Save a smaller performance recording](#save-a-smaller-performance-recording)
- [Use the iPhone camera and sound with --phone](#iphone-camera-and-sound)
- [Movement Dictionary: count body quarter and half turns](#movement-dictionary-body-quarter-and-half-turns)

Start here for the current native Python instrument:

- [Change roots: interval map, octaves and T mode switch](#relative-roots-and-switching-modes)
- [Transfer the ball from palm to fist](#transfer-the-ball-to-one-hand)
- [Split and merge the ball](#1--control-and-split-the-ball)
- [Lock a root](#0--lock-a-chord-root)
- [Choose chord qualities](#2--choose-roots-and-chord-qualities)
- [Play sustained chords in Ableton](#play-sustained-chords-in-ableton)
- [Play one note in Ableton](#play-one-root-note-in-ableton)
- [Safari website MIDI through your Mac's IAC ports](#safari-on-macos-iac-midi)
- [Run on macOS](#native-instrument-on-macos)

## Open a website setup in the Mac app

This feature requires the updated website and Dance2Music **0.2.0 or later**.
Version 0.1.0 supports the Google Magenta scene only.

1. On an Apple Silicon Mac with macOS 14 or later and Google Chrome, set up
   [Dance2Music Live](https://musicintelligencelab.com/dance2music/live/).
   Open **Sound & music → MRT3 Accompaniment**.
2. Choose **Open in Dance2Music** and allow the browser to open the app.
   If needed, use **Download for Mac** or **Update Dance2Music** when available.
   Quit any older copy, drag the new app into Applications, open it once and
   return to the website to try again. [First setup](google-magenta.md#install-the-mac-app)
   needs internet for about 7.7 GB. Subsequent sessions work offline.
3. When the local Chrome tab opens, check your setup. A shared Google Magenta
   scene appears here even if the website showed **None**. To play a file,
   select it again. Choose **Start**, then **Enable accompaniment**.
4. If you see **Busy — Retry**, disable accompaniment in the other tab,
   wait for its worker to stop and press **Retry** here. You can keep
   playing and recording in the meantime.

The link carries the same 14 portable settings as **Copy settings link**.
It leaves audio, recordings, files, device permissions and connections in the
original session. Your local MRT3 preferences and style stay on your Mac.
Processing is local, with no account or session time limit. On other devices,
use **Copy settings link** and open it on a compatible Mac.

## Play with MRT3 Accompaniment

1. On a capable Apple Silicon Mac, complete the local launcher setup or run
   `python live.py --offline` once with internet. Later, use the launcher or
   `python live.py` in Chrome. Choose any harmony mode, a camera or a video
   file, then **Start**.
2. Open **Sound & music → MRT3 Accompaniment**. Leave **Listen to** on
   **Live mix** and turn on **Enable accompaniment**. Start playing when
   it says **Waiting for sound**. Bass and drums start at −6 dB.
3. Change **Role** during the performance, or type a style such as
   “gentle brushed drums” and click **Apply**. Watch for the applied prompt.
   Adjust **Backing level** independently. Under **During silence**, choose
   **Keep playing** for an uninterrupted groove through rests. The default
   fades after two seconds of quiet.
4. To add MRT2, select **Google Magenta** in Scene before starting a camera
   session. The blend you hear also becomes MRT3's Live input. If the Mac
   falls behind, MRT3 releases its worker first. Reduce the load and use
   **Retry** without stopping the performance.

### Connect a DAW return

Send a dedicated stereo mix from Ableton to a virtual cable such as BlackHole
or an interface loopback pair. Keep monitoring in Ableton. Exclude the
browser output from the send to avoid feedback. See
[Ableton’s routing guide](https://help.ableton.com/hc/en-us/articles/360010526359-How-to-route-audio-between-applications).

In the MRT3 section, choose that named **Audio input**, press **Connect** and
check the meter. If input names are hidden, **Show audio inputs** requests
brief microphone access to list them. Select **DAW return** or **Both**.
Anthony instrument’s **MIDI only** route selects the return automatically.
Use **Both** when the browser and the DAW contribute different parts.

**Record** includes the connected return once, even with backing off. The
separate mic option still produces its own file. Choose **Disconnect** to
exclude the return. **Stop** releases it too. If a device disappears, select
and reconnect it explicitly. Musical settings persist locally. Each new page
requires explicit activation and connection.
See [installation and troubleshooting](google-magenta.md) and the
[recording fields](browser-recording.md#mrt3-accompaniment).

## Share a Live setup

Choose **Sphere → hidden**, **Pad timbre → glass**, **Scene → Floor Piano** and
the **Rhythm** movement preset. Set **Listening** to **Piano + body music** if
you want to hear the glass pad alongside the keys. Click **Copy settings link**
beside the page title. It copies a public Live URL even from the Mac app or
localhost. If the browser blocks clipboard access, copy the selected text.

The link captures the controls as they are when you copy it. Your friend opens
it and presses **Start** when ready. Opening it keeps their saved preferences.
On the public site you can also copy the address bar. To write a partial link,
append `?sphere=off&timbre=glass&scene=floor-piano&preset=rhythm` to the Live
page address. Use just `?sphere=off` to change only the sphere.

Editing a built-in mapping removes its preset from the link. Use **Export** and
**Import** to share that custom mapping. Camera choices, files, MIDI ports and
paired sensors stay on each device.

## Pair watches or M5StickS3 units in Live

1. Run `python live.py` and open **Motion sensors → Sensor kit** in Chrome.
   Choose **Watches** (the default) or **M5StickS3**. For first pairing,
   power only that kit. Both kits broadcast the same four names.
2. Click **Connect watch** or **Connect M5StickS3**. Pick the Bluetooth name
   ending in the pair and side printed on the device. By default, `00-L/R`
   are the left and right arms, and `01-L/R` are the legs. Repeat for each
   device you want to use. Confirm previously authorized devices this way once.
3. Watch each limb reach **streaming**. Under **Live sensor graphs**, select
   **Gyroscope XYZ** and rotate a StickS3 to see angular velocity in °/s.
   For T-Watches, choose **Acceleration XYZ** to see motion. Their gyro reads zero.
4. Press **Start**, then **Record** for a take. After the ZIP is ready you can
   switch kits. Live releases the old connections, clears the plots, and
   reconnects the selected kit when automatic connection is enabled. Use the
   same Chrome profile and page address next time to restore your selection.
   On the public website and in a tab opened from a website setup, automatic
   reconnection waits until **Start**. You can also connect sensors manually.

## Play Spectral Bass in Live

1. Run `python live.py` and open Live. Choose a camera or video, press **Start**,
   and select **Sound & music → Mode → Spectral Bass**. You can change mode or
   version during a take. Each entry starts the bass at D2.
2. **Classic** opens on first use. Press **Calibrate upright** and stand upright
   for the three-second count. Raise your hands to brighten the bass, spread
   them to move its resonance, lean sideways to change the harmonics, curve
   your spine to stretch them, and move faster for roughness. Loudness stays
   fixed at the instrument. Hand tracking can stay off.
3. Stroke one wrist up or down to step through D Dorian. **Stroke needs**
   adjusts sensitivity. With **Groove** on, choose **Next eighth** or
   **Immediately**. With the groove off, strokes play immediately.
4. In **Routed**, turn on **Hands → Tracking** for hand-controlled volume.
   Choose **far** for a full-body view or **near** for close work. The more open
   hand controls volume by default. A lost hand holds for one second, then
   gradually opens. Under **Knob routing**, choose a movement for any of the
   eleven knobs, press **⇄** to reverse it, or choose **held (slider)** to set a
   fixed value. **LFO moves** selects the modulation target. Live remembers
   your version and routing.
5. Use the **bass** fader for the spectral instrument and its groove. **Master**
   controls the full mix. To play with Floor Piano, choose **Piano + body music**
   in the scene's Listening control. Scene objects keep their own fader.
6. Press **Record** to include the bass in Live’s usual ZIP. A video take shows
   the note, spectrum, and stroke arrows. Each version used gets its own CSV,
   with times measured from the start of the same recording.

## Save a smaller performance recording

In the live app, press **Start**, open **Recording**, choose **video + sound**
and press **Record**. Press **Stop recording** to download the ZIP. The
compact H.264 export is automatic for sources above 640 pixels. A 1080p
camera produces a 720p recording. The camera resolution still controls the
detail available to the live tracker.

Open the video for playback, or use `observations.jsonl` for the pose, hand
and gesture results captured during the take. Choose **sound only** when you
want the performance audio and movement data without a video track.
See the [recording format and compression measurements](browser-recording.md#video-recording-size-and-analysis).

## Movement Dictionary body quarter and half turns

Anthony's experiment lives on `codex/anthony-movement-dictionary`, separate from
`main` and `ableton`. Serve this checkout with `.venv/bin/python live.py --port 5094`
and open <http://127.0.0.1:5094/experiments/movement-dictionary/#body-turns> in
Safari. Refresh an already-open page to load the new **Body turns** study.

1. Press **Start**, allow the camera, and face it upright. Step back so both
   shoulders, hips, and your separated hands or knees/ankles are visible.
2. Choose **Body turns**. Turn left or right through **90°**: that counts one
   quarter turn. **180°** gives two quarters plus one half; a complete 360° turn
   gives four quarters plus two halves. The large counter and progress bar show
   quarters; half-turn totals remain below. Direction follows your own body,
   including in mirrored view.
   Each confirmed quarter also changes the sustained choir's pitch: **left up
   one D-major step, right down one**. The turn tonic starts at D4, then left
   turns give E4, F♯4, G4, A4, B4, C♯5, D5 and continue through octaves.
3. Read **torso**, **limb confirmation** and **pose face cues** if a turn does
   not count. Shoulders and hips must agree. Quarter turns need a hand or leg
   rotating with the torso; half turns also require a position swap. A side-on
   90° turn can count before the limbs swap sides. Crossing arms/legs without turning, or just hiding the face, is
   insufficient. Face cues are estimated pose visibility, not a face detector.
4. **Reset turns** clears counts and returns the turn tonic to D4 without
   stopping the camera. **Stop/Start**
   begins a new performance. A long tracking gap clears partial progress but
   retains the count. Calibration is for the other posture studies; body-turn
   counting does not require it.
5. Try a quarter and half turn in each direction, a full turn, crossed arms, and turning
   partway then returning. These camera trials are still needed to assess the
   model's accuracy. These diagnostics belong only to **Body turns**.

All choir voices, including the bass, shift by the same interval and hold the new
pitch. The tonic follows D-major degrees while the current chord quality stays
intact: the default D-major choir becomes E major after the first left turn.
A 180° turn changes pitch twice, a full turn four times; the half-turn event
does not add another change. Unconfirmed turns and repeated frames do not step.
Pitch continues through octaves within **D3–D6**; a visible limit message tells
you to turn the other way at an endpoint. **Turn tonic** and actual choir notes
show what is playing. The **Sound plays** switch still controls when it is heard.

Only **Body turns** uses this mapping. **Circles** and **Together** retain Bakarji’s
original circular-motion notes and shoulder-spin stereo effect. Other studies use their
original pitch; returning resumes the stored turn pitch without counting turns
made in those other studies. Tracking loss alone holds the last pitch. Turning
quickly also moves sound in stereo. Recordings append the turn tonic, offset,
scale steps and range limit to the CSV. The
[research and detection contract](../web/experiments/movement-dictionary/spin-research.md)
explains thresholds, supporting papers and limitations.

## Repository layout and moved commands

Run all commands from the repository root. Guides and ideas live in `docs/`;
feature specifications and evidence remain in `specs/`. The original pipeline
commands and `python -m instrument` keep their existing entry points.

The additional dependency files and model helper moved on 2026-10-05:

| Previous path | Current path or command |
| --- | --- |
| `requirements-dev.txt` | `requirements/dev.txt` |
| `requirements-instrument.txt` | `requirements/instrument.txt` |
| `requirements-instrument-lock.txt` | `requirements/instrument-lock.txt` (tested Windows environment) |
| `python scripts/setup_instrument_models.py` | `python -m instrument.setup_models` |

After activating your environment, install development tools with
`python -m pip install -r requirements/dev.txt`. For native instrument runtime
dependencies use `requirements/instrument.txt`. Model setup remains explicit;
`python -m instrument.setup_models --directory output/models` downloads and verifies
the models, and `--help` shows its options without downloading anything.

## Native instrument on macOS

From the repository root, use `.venv/bin/python` (Windows uses `.venv/Scripts/python.exe`):

```bash
.venv/bin/python -m pip install -r requirements/instrument.txt -r requirements/dev.txt
.venv/bin/python -m instrument.setup_models
.venv/bin/python -m instrument --model-smoke
.venv/bin/python -m instrument --camera 0
```

Model setup downloads and verifies both files in `output/models`; it is needed once
before camera mode. The macOS runtime requirements select MediaPipe 1.1.0, validated
with Python 3.11.17; 1.0.1 aborted during model initialization on this Mac.
For a scripted demo use `--demo` instead of `--camera 0`. Press Q or Escape to quit.
Restart after updates to see the larger chord, root and gesture labels with dark
outlines and shadows. Controls occupy a 450-pixel panel above the full camera frame.
At the very top, **LEFT HAND** and **RIGHT HAND** show each confirmed gesture in
large text. The smaller **Seeing:** line shows the current model label and confidence;
it can differ while recognition waits for a stable gesture. **UNKNOWN** means no
gesture is confirmed, **Wrist only; no gesture** means body tracking has no hand
details, and **NOT SEEN** means that hand is absent. Readouts follow corrected hand
identities even when the hands cross.

## Play sustained chords in Ableton

Send the selected chord's actual notes directly to a regular Ableton synth:

```bash
.venv/bin/python -m pip install -r requirements/midi.txt
.venv/bin/python -m instrument --camera 0 --midi-chords --mute
```

1. Keep the instrument running. In Ableton **Settings → Link, Tempo & MIDI**,
   enable **Track** for **dance2music - Chords to Ableton**.
2. Load a **polyphonic synth** on a MIDI track. Set **MIDI From** to that cable,
   channel **1**, and **Monitor → In** (or Auto with the track armed). Use a pad
   or a patch with a sustaining envelope to hear a continuous held chord.
3. Show your torso and required wrist(s) so the ball becomes active. The initial
   C major chord sends MIDI notes **48, 52, 55** together. Use the existing
   [quality gestures](#2--choose-roots-and-chord-qualities) and
   [root/interval/octave controls](#relative-roots-and-switching-modes).
   For example, changing C major to C minor sends **48, 51, 55**.
4. The MIDI row shows **CHORD**, its name and the actual **NOTES**. Notes hold
   while the ball is active. A changed voicing releases every previous note
   before starting the new chord; unchanged frames do not retrigger it.
5. **P** toggles persistent MIDI pause/resume. Pause releases the whole chord;
   resume starts the latest chord on the next active frame. Tracking loss or
   zero gain releases it; recovery starts the current chord. It does not latch
   a chord after your hands disappear. **Q**, Escape, window close and Ctrl-C
   release all held notes and remove the process-owned cable.

All **25 qualities × 12 roots = 300 chords** use the same three-to-six-note
voicings as local synthesis, including voice leading and octave shifts. Root lock
still permits quality changes. Split/merge/transfer preserves the MIDI chord when
its voicing is unchanged; an owned ball needs its owner and torso only.
`--mute` stops the local synth so you hear Ableton. MIDI velocity remains constant,
default **96**; `--volume` and ball size do not automate the Ableton synth's volume.

For a camera-free test, run
`.venv/bin/python -m instrument --demo --midi-chords --mute`.
To use an existing cable, add `--midi-port "exact listed destination"` alongside
`--midi-chords`; use `--list-midi-ports` to inspect names. Windows requires an
existing loopMIDI cable. Channel and velocity overrides work in both MIDI modes.
`--output output/anthony-instrument/ableton-chords` records every Note On/Off byte.
Use a normal polyphonic instrument with this output; an Expressive Chords device
would interpret each constituent pitch as another chord trigger.

The [routing and troubleshooting steps below](#play-one-root-note-in-ableton)
also apply, selecting **Chords to Ableton** instead of **Notes to Ableton**.
See the [MIDI contract](../specs/001-anthony-instrument/midi-output.md).

## Play one root note in Ableton

The native Python instrument now sends **one held root note**. Interval and octave
gestures change its pitch. Chord-quality gestures still affect the local synth;
the MIDI output stays on the root. Use
[sustained chord mode](#play-sustained-chords-in-ableton) to send the full voicing.

The cable names are:

| Cable | Purpose |
| --- | --- |
| **dance2music - Notes to Ableton** | Single-root source with `--midi` |
| **dance2music - Chords to Ableton** | Full-chord source with `--midi-chords` |

Only the selected mode creates its cable. Choose one mode per process.

On this Mac, install the optional MIDI dependency once, then start the instrument:

```bash
.venv/bin/python -m pip install -r requirements/midi.txt
.venv/bin/python -m instrument --camera 0 --midi --mute
```

`--mute` turns off the local synth so you hear Ableton. The process creates the
**Notes to Ableton** source automatically; you do not need to create an IAC bus.
The cable appears while the instrument is running and disappears when it exits.
For a camera-free connection test, run:

```bash
.venv/bin/python -m instrument --demo --midi --mute
```

1. Keep the instrument running. In Ableton **Settings → Link, Tempo & MIDI**, find
   input **dance2music - Notes to Ableton** and turn **Track** on. Sync and Remote
   are not needed for this note input.
2. Create a MIDI track and load a synth/instrument. Set **MIDI From** to that exact
   source and its channel to **1**. Set **Monitor** to **In**, or use **Auto** and
   arm the track. Start with a regular instrument for this single-note stage.
3. In camera mode, show shoulders/hips and the required wrist(s). A ball with
   positive gain starts root note **48** initially. Center both hands, then use
   the [root controls](#relative-roots-and-switching-modes). Left hand left + right
   hand up changes 48 → 55; both hands up changes the current root by +12.
   Different applications name octaves differently; MIDI numbers are authoritative.
4. The MIDI row shows the cable, channel and **NOTE**, **WAITING** or **PAUSED**.
   Press **P** to pause/resume MIDI. Pausing releases the note immediately; it stays
   paused through later frames. Local synthesis continues if you omitted `--mute`.
5. The note holds through quality, split and transfer changes when the root stays
   the same. Body/required-wrist loss or zero gain releases it. Recovery starts the
   current root again. Root changes release the old pitch before starting the new
   one. Q, Escape, closing the window and Ctrl-C release it and close the cable.

Channel defaults to 1 and velocity to 96. Override with `--midi-channel 2` or
`--midi-velocity 80`. Velocity stays constant; ball size and `--volume` do not send
MIDI volume automation in this stage. An owned ball needs its owner and torso;
the other wrist may leave view without releasing the note.

If you prefer an existing IAC cable, create/rename its bus to
**dance2music - Notes to Ableton**, enable the IAC driver in Audio MIDI Setup,
then inspect and select its full destination name:

```bash
.venv/bin/python -m instrument --list-midi-ports
.venv/bin/python -m instrument --camera 0 --mute --midi-port "IAC Driver dance2music - Notes to Ableton"
```

Copy the actual listed name if it differs. `--midi-port` enables MIDI by itself;
an ambiguous or missing name fails with available destinations. Windows requires
an existing loopMIDI cable with this name and `.venv/Scripts/python.exe`; the default
process-owned virtual source is supported on macOS/Linux. Existing ARIA_IN/ARIA_OUT
ports are independent; there is no need to rename them for the default route.

If Ableton is silent, first run the demo and check its MIDI input indicator,
the exact source/channel, Track switch, monitoring/arm and loaded instrument.
**WAITING** in camera mode means the controller has no active ball/gain. **PAUSED**
means press P to resume. Restart the Python process after code updates. macOS
CoreMIDI checks passed from the normal desktop environment; the restricted agent
sandbox could not create a CoreMIDI client, so use your usual Terminal.

`--output output/anthony-instrument/ableton-test` also saves `midi.jsonl` with exact
sent bytes and cleanup. Headless MIDI runs follow source timing. Automated tests
and real macOS loopback verify delivery/lifecycle; audible Ableton acceptance is
still pending. See the [MIDI contract](../specs/001-anthony-instrument/midi-output.md)
and [validation evidence](../specs/001-anthony-instrument/evidence.md).
Routing references: [Ableton routing and monitoring](https://www.ableton.com/en/manual/routing-and-i-o/)
and [Ableton virtual MIDI buses](https://help.ableton.com/hc/en-us/articles/209774225-Setting-up-a-virtual-MIDI-bus).

## Relative roots and switching modes

**Native Python and the website share the interval map.** The default
is **INTERVAL**: each hand's position selects a signed change from the current root.
**T** switches to the original **MIDPOINT** root ring and back. Restart the instrument
after updates, focus its window, and check the top panel says **ROOT: INTERVAL**.

```bash
.venv/bin/python -m instrument --camera 0 --root-mode interval
```

### First try: C → G → D

These steps use the native Python labels. For the website, use the
[displayed-hand map and exercise below](#website-relative-root-map).

1. Press **R** to reset to C3, unlocked. Use open palms or your chosen quality signs;
   avoid fists while choosing intervals because they perform ball/lock actions.
2. Put each wrist inside its own **L CENTER / R CENTER** circle, around chest height,
   and hold **both** there for **0.20 seconds**. Wait for **READY — MOVE BOTH HANDS**.
3. Move the **left hand left** from its circle and the **right hand up** from its
   circle. Hold both directions for **0.35 seconds**. The root becomes **G3** (+7).
4. Return **both** wrists to center for 0.20s. Repeat the same pair: G3 becomes
   **D4** (+7 again). Every change uses the current root, so the moves accumulate.
5. Center again, then move **both hands up** for an octave up, or **both hands down**
   for an octave down. These shift the sounding notes by exactly 12 semitones.

Use the **LEFT HAND / RIGHT HAND** readouts for hand identity. Movement directions
follow the mirrored camera image and are measured from each hand's own center;
crossing your hands does not swap their identities. Move clearly along one axis:
diagonal positions are ambiguous. The top panel shows the recognized directions,
signed interval, target note and hold progress.

### Complete relative root map

This first table uses the **native Python hand labels**: rows are left, columns
right. Website users should use the [displayed-hand table below](#website-relative-root-map).
Numbers are semitones from the current root. These are position directions,
independent of the finger-sign table used for chord qualities below.

| Left hand / Right hand | Left | Right | Up | Down |
| --- | --- | --- | --- | --- |
| Left | Fourth down **−5** | Whole step up **+2** | Fifth up **+7** | Fifth down **−7** |
| Right | Whole step down **−2** | Fourth up **+5** | Half step up **+1** | Half step down **−1** |
| Up | Minor third down **−3** | Major third up **+4** | Octave up **+12** | Tritone down **−6** |
| Down | Minor third up **+3** | Major third down **−4** | Tritone up **+6** | Octave down **−12** |

From C, +1 through +6 reach C#, D, Eb, E, F, F#; −1 through −6 reach B, Bb, A,
Ab, G, F#. C plus these changes covers **all 12 root notes**. For example, left
hand right + right hand down takes **C3 → B2** (−1), crossing into the lower octave.
A fifth up (+7) and fourth down (−5) share a note name one octave apart; a fifth
down (−7) reaches a different note name.

### Website relative root map

Use the website's **displayed** hand names, including the on-page **Interval
directions** chart. Displayed L is stored R, and displayed R is stored L, so this
table is the transpose of the native one. Directions follow the camera image.

| Displayed left hand / displayed right hand | Left | Right | Up | Down |
| --- | --- | --- | --- | --- |
| Left | Fourth down **−5** | Whole step down **−2** | Minor third down **−3** | Minor third up **+3** |
| Right | Whole step up **+2** | Fourth up **+5** | Major third up **+4** | Major third down **−4** |
| Up | Fifth up **+7** | Half step up **+1** | Octave up **+12** | Tritone up **+6** |
| Down | Fifth down **−7** | Half step down **−1** | Tritone down **−6** | Octave down **−12** |

For mixed horizontal/vertical pairs, **keep the horizontal direction fixed and
flip only up/down** to reverse the interval. For example, displayed left hand
left + right hand up is a minor third down; left hand left + right hand down is
a minor third up. If the left hand provides the vertical direction, up + left
and down + left are fifth up/down. Both left/right are fourth down/up;
left-right/right-left are whole step down/up. Both up/down are octave up/down;
up-down/down-up are tritone up/down. Return both wrists to center between moves.

From C3, both left gives G2 (−5); center, then both right restores C3 (+5).
For the website C → G → D exercise, use **displayed left hand up + right hand left**
twice, returning to center between steps. All 12 pitch classes remain reachable.

This 2026-10-15 revision replaces the old map. In particular, both right now means
fourth up (+5), replacing whole step up (+2). Finger-sign chord qualities are unchanged.

### Repeating, switching and recovery

- Return **both** hands to center before every interval. Holding a pair, or moving
  directly to a different pair, never repeats a change. One-hand ball ownership
  does not change this: interval controls still need both wrists.
- Root lock freezes root and octave in both modes; quality remains editable.
  Fist + non-palm or two distant fists toggles lock. **Fist + palm transfers to the fist.**
- Missing wrists/body points, fist controls or tracking gaps cancel pending
  intervals. Return to center after recovery. A register-limit warning refuses
  the change; center and choose an interval toward the playable range.
- **T** preserves root/register/quality/lock and ball ownership. In **MIDPOINT**,
  move the hands' midpoint to a labeled sector and hold 0.35s. Press T again for
  intervals, then center both hands to rearm. To start with the ring directly,
  use `--root-mode midpoint`.
- **R** resets chord/register/lock/ball while retaining the active root mode.
  Old replay files without mode metadata use midpoint root selection; old fist+palm
  lock recordings now use the current transfer behavior.

The [design reference](../specs/001-anthony-instrument/relative-root.md) records
zone thresholds, register bounds and replay details. The automated checks cover
all 16 pairs at every root, all 300 chords, signed/octave sound changes and recovery.
Live camera recognition and performer comfort still need a trial.

**Split/merge:** reopen to arm, then close both fists within **1.0 torso length**
(previously 0.6). From midpoint this splits; from split or owned mode it merges to
midpoint. Hold until recognized; reopen before repeating. Fists farther apart toggle root lock.
If a custom `--config` supplies `split_torsos`, it overrides this new default.

## Spec Kit on macOS and Windows

Invoke the same `$speckit-constitution`, `$speckit-plan`, `$speckit-tasks`, and other
Spec Kit skills on either platform. The shared skills select the official Bash helpers on
macOS/Linux and PowerShell helpers on Windows. macOS does not require PowerShell.

Both use `.specify/memory/constitution.md`, the templates under `.specify/templates/`,
and feature documents under `specs/`. Both helper sets were copied unchanged from the
installed `specify-cli` 1.1.0 bundle, keeping their logic at the same upstream version.
Do not maintain separate Mac and Windows copies of these documents.

The current feature is selected locally in ignored `.specify/feature.json`. This checkout
selects `specs/001-anthony-instrument`. Use repository-relative paths with forward slashes
for portability. Each checkout keeps its own selection while sharing feature documents.
The `script: ps` initialization metadata records how this project was originally installed;
the shared skills choose the native shell at execution time.

When upgrading Spec Kit, refresh both official helper sets together and preserve the skills'
platform selection and project amendments. Run `python -m unittest tests.test_speckit_scripts`
to check the helpers available on that machine. Preset-composition checks also need PyYAML,
which is included in the Specify CLI's own environment.

## Python environment on macOS

From the repository root, using Python 3.11:

```sh
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m pip check
```

Activate with `source .venv/bin/activate` in each new terminal; use `deactivate`
to leave the environment. On macOS, use `.venv/bin/python` in place of the
Windows `.venv/Scripts/python.exe` commands below. The native instrument's
separate requirements and model setup are documented in the quickstart.

## Start the Python instrument

Run from the repository root:

```powershell
.venv/Scripts/python.exe -m instrument --camera 0
# Scripted demo:
.venv/Scripts/python.exe -m instrument --demo
```

Keep shoulders, hips and both hands visible. Open your hands for at least
about 0.60 seconds before using fist controls (recognition plus rearming).
Add `--mute` to disable sound.
Whole-body joints are drawn, including visible legs and feet. The ball uses body
wrists even when palms face sideways. Detailed hand recognition uses wrist crops
for smaller hands; missing hand details do not hide a ball supported by body wrists.
Add `--volume 0.5` to halve playback and exported WAV volume.
Restart after code changes. Resize/maximize the native window to see the complete
camera frame; the controls are above the image. Camera mode requests 1280x720.
Use --camera-width / --camera-height to request another supported device mode.
Hand diagnostic text and root notes use larger, light lettering with a dark
outline and shadow so they remain readable against the camera image and ball glow.
Fresh-machine setup: [quickstart](../specs/001-anthony-instrument/quickstart.md).

## 0 — Lock a chord root

1. Select a root with interval controls above, or press T to use the ring. Keep your hands apart.
2. Close either fist while the other hand shows a non-palm sign (such as Point),
   or close both fists while apart. Hold about **0.60 seconds** to lock the root.
   The display confirms **ROOT LOCKED**; it stays visible when you reopen.
   Detection matches web/main's **far** mode: alternating wrist crops, a 0.5
   confidence threshold, and 0.35 seconds to confirm label changes. The first line
   under a hand is the confirmed gesture; **raw** below shows the classifier result.
   Brief raw None/fist alternation retains the last confirmed label. A new fist
   must first be consistently recognized for 0.35s. Joint shape does not override
   None. Missing detections are tolerated for 0.4s, then gesture actions cancel.
3. Reopen. Move freely or change chord quality; the root stays locked.
4. Repeat that fist/non-palm or distant two-fist gesture to unlock. Reopen between toggles.

Nearby two fists split/merge instead of root lock; fist + palm transfers the ball.

## 1 — Control and split the ball

- Move both hands: the ball follows their midpoint.
- Spread your hands: the ball grows and sound gets louder.
- Start with open hands for about **0.60 seconds**, then close both fists and
  bring them together. Keep wrist spacing within 1.0 times your shoulder-to-hip
  distance. Both fists must be confirmed for **0.35 seconds**; they can be
  recognized while apart and brought together afterward, even after root locking.
  The top panel confirms **TWO BALLS**. Spread your hands to see them clearly.
- Reopen: the two balls stay attached to your hands and share the chord.
- Repeat the same nearby two-fist gesture to **merge into one ball**. Reopen
  between gestures; holding fists produces only one change. The panel confirms
  **ONE BALL** after merging. Both directions preserve the chord and root lock.
- Press **M** to return to the midpoint; reopen before another split or transfer.
  **S** switches fire/light appearance.

### Transfer the ball to one hand

1. Reopen to arm. Close one fist while the other hand shows **Open Palm**.
   Hold about **0.60 seconds** (0.35s confirmed closure + 0.25s arbitration).
   The ball transfers **from the palm to the closed fist**; the panel shows
   **ONE BALL: LEFT/RIGHT HAND** for the fist hand.
2. Relax or move the owning hand: the ball stays attached to its wrist. Size and
   loudness are captured at transfer; changing the other hand's distance has no
   effect. Radius follows torso scale if you move toward/away from the camera.
   The other wrist can leave view. Missing owning wrist or torso hides/mutes the
   ball; tracking recovery restores it without changing ownership.
3. Reopen, then reverse fist/palm to transfer to the other fist hand. This also collects
   two split balls into that fist. Transfer preserves root lock and chord;
   normal root/quality controls remain available afterward.
4. To return to the midpoint, **close both fists and bring them within 1.0 torso
   length**. This is the same merge gesture used for split balls. Held fists merge
   once; reopen before the next action. From midpoint, the next nearby two-fist
   closure splits into two balls. **M** also returns to midpoint; **R** resets.

Both labels must be reliable. If the pair changes or tracking drops during
arbitration, transfer cancels; reopen before retrying. Nearby fists take priority
over a pending transfer. Fist + palm does **not** toggle root lock.

### Collect energy from split balls

Start in **TWO BALLS**, then reopen to arm. Keep the donating hand an **open palm**
and close the receiving hand into a **fist**. Hold about 0.60s: the palm's ball
disappears and the fist's ball grows to contain both. The HUD changes to
**ONE BALL: LEFT/RIGHT HAND**. This works in either direction.

The balls' **visible areas add**, conserving their combined energy. The new radius
is `sqrt(receiver_radius² + donor_radius²)`: two radius-40 balls become one of
radius about **57**. Two equal balls produce a receiver about **1.41×** their
individual radius. Their existing shared loudness stays the same.

Size and loudness are captured once at transfer; continuing to hold the pair
does not repeatedly grow the ball. Reopen before another action. Both nearby
closed fists return the collected ball to midpoint, using the same merge control.

## 2 — Choose roots and chord qualities

The default is [relative interval control](#relative-roots-and-switching-modes).
Press **T** for midpoint mode: move the midpoint toward a labeled root and hold **0.35 seconds**.
C is on the right; the 12 roots run clockwise. The central circle holds your root.

Use both hands to select a cell; hold the pair for **0.35 seconds** after recognition.
Rows are your **right** hand, columns your **left** hand. Examples use root C:

| Right / Left | Open palm | Point | V | Thumb up | Thumb down |
| --- | --- | --- | --- | --- | --- |
| Open palm | C | Cm6 | Cm7b5 | C6 | C6/9 |
| Point | Cm | Cm11 | Cm9 | Cm13 | Cm6/9 |
| V | Cdim7 | C7b9 | Caug | C7#9 | C7sus4 |
| Thumb up | Cmaj7 | Cmaj9 | Cmaj7#11 | Cmaj13 | Cm(maj7) |
| Thumb down | Cm7 | C9 | Csus4 | C7 | C13 |

**Point:** index pointing up, middle/ring/little fingers curled, thumb tucked.
**V:** Victory sign. Hand identity follows your body, including when hands cross;
the labels **L/R** do not mean the left/right side of the screen. The live pose-side
assignments were swapped on 2026-10-12 at Anthony's request to correct reversed
controls in his mirrored view. Restart camera mode for the corrected labels and
chord combinations. Existing replay files keep their recorded hand identities.
Camera recognition also needs about 0.35 seconds of a stable sign before the pair dwell begins.

Both recognized non-fist signs are required. Missing, uncertain, low-confidence or
heart/love signs hold the quality; fists retain ball/lock controls. Brief reopening
holds the quality; **both open palms held 1.5 seconds** select major. Quality remains
editable while the root is locked. Root controls work independently when unlocked.

The catalogue contains **25 qualities × 12 roots = 300 selectable chords**. Extended
chords use five or six notes; thirteenths include ninths and omit the natural eleventh.
Compared with the earlier shortcuts, left Point with right palm now selects m6,
left thumb up selects 6, left thumb down selects 6/9, and both V signs select augmented.
See the [approved map and tone sets](../specs/001-anthony-instrument/chord-map.md).

## Save, replay or use video

```powershell
# Save observations, states, preview video, WAV and images:
.venv/Scripts/python.exe -m instrument --camera 0 --output output/instrument-session
# Replay those observations:
.venv/Scripts/python.exe -m instrument --replay output/instrument-session/frames.jsonl
# Track an existing video (replace the path):
.venv/Scripts/python.exe -m instrument --video videos/example.mp4
```

## Reset or quit

**R:** reset to C major, unlocked, one ball. **Q / Escape:** quit.
Body/wrist loss mutes sound; hand-detail loss preserves the body-driven ball and
audio. Reopen your hands after gesture tracking returns before another fist toggle.

## Play Anthony's instrument in the browser

```powershell
.venv/Scripts/python.exe live.py
```

Open **Sound & music → Harmony → Mode**, choose **Anthony instrument · 300
chords**, then Start. Desktop sessions keep upstream's six-chord default; phone
sessions default to Anthony's instrument. An existing saved harmony mode is
preserved. Root control, Merge ball and Reset appear beneath the mode selector;
open the chord chart, interval directions or How to play for help. Hand tracking
defaults to **far**, cropping each body wrist in alternating frames. For an
instrument close to the camera, **near** is also available. Both detailed signs
must be reliable to choose a chord quality; **None**, missing signs, fists and
heart signs hold the current quality. Both palms held for 1.5 seconds return to
major. Use the on-page chord chart or the [approved map](../specs/001-anthony-instrument/chord-map.md).

The browser preserves the native controls:

- **Fist + palm:** transfer the ball to the fist, retaining its size and loudness.
  The owning body wrist can continue controlling it when the other wrist disappears.
- **Fist + another sign, or two distant fists:** toggle root-only lock; chord
  quality remains editable. Held fists act once; reopen before repeating.
- **Two nearby fists:** toggle split/merge, or return an owned ball to midpoint.
  This takes priority over root lock. Proximity is 1.0 torso length.
- **Relative intervals:** center both wrists in the marked chest circles for
  0.2 seconds, then hold a cardinal direction pair for 0.35 seconds. Each step
  applies once; return to center before another. Both up/down moves a real octave.
  Consult the [website interval map](#website-relative-root-map).
- **Root control selector / T:** switch to the 12-sector midpoint ring or back
  without changing the current chord, register, ball ownership or lock.
- **Merge ball / M:** return to midpoint. **Reset / R:** C major, unlocked, merged.
  These buttons work on touch screens. Space starts/stops on a keyboard.

The ball uses body wrists, so finger-detail loss alone does not stop it. Missing
required body/wrist tracking silences sound; persistent chord/lock/ownership
survives recovery. Instrument L/R uses the same corrected joint identities as
Python, including crossed hands, independent of whether the preview is mirrored.
At Anthony's request, the website swaps the displayed hand names for the mirrored
view: stored/controller L is shown as R and R as L. This applies to hand readouts,
owner/transfer text, neutral guides and chart headings. Tracking identities,
gesture identities, chord qualities, MIDI routing and native Python labels are
unchanged by these display aliases. The revised root intervals above apply to
both runtimes. The website chart reflects displayed names; native tutorials use native IDs.

Choose **native instrument** for the sine-plus-harmonic tone. It is selected when
entering instrument mode unless you have already saved a timbre preference. All existing web
timbres now support three through six chord notes. Instrument loudness follows
the ball's size or captured transfer gain. The Mix pad/master faders still apply;
instrument mode keeps the pad sounding while a ball is active. Legacy harmony,
mapping, drum and gesture-action modes remain available in the Harmony selector.
In instrument mode, signs control chords/balls rather than legacy drum/preset actions.

On the upstream integration branch, **Record** exports upstream's recording ZIP
with the preview/browser sound, raw pose and hand observations, model provenance,
and the current instrument state. Optional microphone capture remains in
**Recording**, off by default. See [recording details](browser-recording.md).
Use the Record button in instrument mode because R is its reset shortcut.

Find the separate **Body turns** study under **Movement & mapping → Movement
Dictionary studies → Body turns study**. It opens the experiment in a new tab; Circles
and Together retain their original mappings. Collapsing a settings section does
not stop playback or change MIDI routing. **Performance view** remains available
from the preview.

## iPhone camera and sound

```powershell
.venv/Scripts/python.exe live.py --phone
```

Use **Safari**, with the iPhone and laptop on the same Wi-Fi. The command prints
an HTTP setup URL (default port 5093) and an HTTPS instrument URL (port 5092).
Open the **setup URL on the iPhone** first. Follow its one-time steps:

1. Download the local certificate profile.
2. In Settings → General → VPN & Device Management, install
   **dance2music local phone camera**.
3. In Settings → General → About → Certificate Trust Settings, enable full trust
   for **dance2music local phone CA**.
4. Return to Safari and open the HTTPS instrument link. Tap Start and allow the
   camera. If needed, tap **Tap for sound**.

## Desktop browser MIDI to Ableton

Run `.venv/bin/python live.py` on macOS (Windows: `.venv/Scripts/python.exe live.py`)
and open the printed localhost URL. Select **Anthony instrument** under
**Sound & music → Harmony → Mode**.
Safari on this Mac uses the [local IAC bridge](#safari-on-macos-iac-midi).
Chrome, Edge and Firefox use native Web MIDI; that direct route also works from
an HTTPS hosted page. Safari's local route needs the running server on your Mac.

1. Create a virtual MIDI port on your computer. On Windows, use loopMIDI and
   create a port such as **dance2music**; keep loopMIDI running. On macOS, enable
   an IAC Driver bus in Audio MIDI Setup. See
   [Ableton's virtual MIDI bus guide](https://help.ableton.com/hc/en-us/articles/209774225-Setting-up-a-virtual-MIDI-bus).
2. In Ableton's MIDI settings, enable **Track** for that port's input. Create a
   MIDI track, choose that port and the matching channel under **MIDI From**, set
   **Monitor: In** (or arm the track with Auto), and load an instrument.
   Use a dedicated channel/port for this website. Do not route Ableton's output
   back into the same bus. See [Ableton routing](https://www.ableton.com/en/manual/routing-and-i-o/).
3. Open **Sound & music → Ableton / MIDI**, click **Connect / refresh MIDI**
   and approve MIDI access when prompted. Select your output port and channel (default 1).
   Firefox may request a site permission add-on; follow its permission prompt.
   Safari lists the Mac's current destinations through the local server. No SysEx
   access is requested.
4. Choose **All chord notes** to send the voiced three-to-six-note chord into
   an Ableton instrument, or **One root note** to send only the held root.
   In root-only mode, changing hand quality changes the visual/browser chord
   without changing that MIDI note. Neither mode needs a chord-generating device.
5. Choose **MIDI only** to hear Ableton, or **Browser + MIDI** to hear both, then
   click **Start** and allow the camera. **Browser only** is the default on every
   new page load; the site never automatically selects a port or starts MIDI.

**Linear hand-span velocity (2026-10-19):** hold both hands next to each other
for **0** (notes release), then spread your arms. Half of the usable span gives
**64**; fully extended opposite arms give **127**. This replaces the old curved
ball-loudness mapping, which reached maximum too early. No reach recording or
calibration step is needed.

The model estimates full wrist reach from shoulder width plus both upper arms
and forearms. It uses the existing 3D pose when available, with image pose as a
fallback; keep shoulders, elbows and wrists visible. A small hands-together zone
(quarter of shoulder width) accounts for the distance between wrists when palms
touch. Beyond that zone, the MIDI scale is linear. This is a model estimate,
so tracking quality and body orientation can affect the endpoint.

Velocity and **CC11** follow this span from 0–127. Positive pad/master levels
control browser audio without boosting or compressing the MIDI span. Muting the
pad or setting pad/master to zero still silences MIDI. Split balls use the same
span; transferring to one hand captures the current level, which stays held
when the other wrist leaves. Merge restores live span control.

When rounded velocity changes, the website releases and restarts all wanted
notes, including shared chord tones and unchanged roots. A steady value sustains;
resizing can retrigger synth envelopes or leave release tails. At zero, the app
sends Note Off and CC11=0; a velocity-zero Note On would also mean Note Off in MIDI.
This applies to both MIDI note modes and Safari's IAC bridge. The separate native
CLI retains its explicit `--midi-velocity` setting.

If the Ableton instrument doesn't respond to CC11, enable **Remote** for the
port input and MIDI-map CC11 to a volume/Utility gain control with a suitable
range. Until it is mapped, CC11 expression may not affect Ableton sound;
zero gain still releases notes. No percussion or other mixer layers are exported.

Stop, tracking loss, reset, hidden tab, route/channel/port changes and page exit
release notes. A camera stall releases them after 500ms, checked every 100ms.
**Panic / release MIDI notes** also clears sustain/all-notes on the selected
channel and changes the route to Browser only, so notes stay off until you
enable MIDI again. On disconnect, reselect the port after reconnection; the app
does not resume it automatically. A broken physical connection or browser crash
can prevent note-offs reaching Ableton; use Ableton's stop/panic if needed.

Browser recordings capture browser audio, **not Ableton audio**. Record MIDI and
Ableton sound in Ableton when using MIDI only. Lower Ableton's audio buffer to
reduce audible latency. Native Web MIDI sends directly; Safari's bridge sends
ordered batches immediately over localhost without a musical scheduling buffer.
Actual camera-to-sound latency remains dependent on inference and audio setup.

After a code update, reload the page, then select the MIDI port and route again.
The localhost server requires module revalidation; the linear-span build
also uses versioned entry/MIDI/frame URLs to replace older Safari-cached code. A fixed
velocity of 100 while CC11 changes is a sign that an old page is still running.

If no ports appear, start your virtual MIDI driver and click refresh. If access
fails, check browser site permissions and use localhost or trusted HTTPS.
Hosted pages must allow the `midi` Permissions Policy; embedded pages also need
permission delegated by the embedding site.
[Web MIDI requirements](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/requestMIDIAccess).

## Safari on macOS: IAC MIDI

From the repository root, install the optional MIDI dependency once and start the
local Anthony instrument server:

```bash
.venv/bin/python -m pip install -r requirements/midi.txt
.venv/bin/python live.py --port 5094
```

Open **http://127.0.0.1:5094/live/** in Safari, then:

1. Under **Sound & music → Harmony → Mode**, choose **Anthony instrument · 300 chords**.
2. Open **Sound & music → Ableton / MIDI**, click **Connect / refresh MIDI**. Choose an existing
   IAC destination by its current name, for example **IAC Driver dance2music**,
   **IAC Driver ARIA_IN** or **IAC Driver ARIA_OUT**. Select the bus you configured
   as input in Ableton. Refresh again after adding/removing a bus.
3. Select channel **1** (or your track's channel), **All chord notes** and
   **MIDI only** or **Browser + MIDI**. In Ableton, enable **Track** for that bus,
   choose it under the track's **MIDI From**, and monitor a polyphonic instrument.
4. Press **Start**. An active ball plays the current voicing. **Panic / release
   MIDI notes** releases it and returns to browser sound. Existing tracking-loss,
   stop, root/quality and expression CC11 behavior remains the same.

Opening the page and listing ports do not open a MIDI connection or play notes.
The bridge uses your selected existing port; it does not create or rename IAC
buses. Keep the Python server running while testing. A Safari crash/stall releases
the server's owned notes after 750ms of lost contact (checked every 100ms).
After a disconnect, long background pause or server restart, refresh/reselect the
port. This bridge is for Safari on the same Mac; phone MIDI remains deferred.

If the status says the local MIDI server is unavailable, use `live.py`, restart it
after updates and reload Safari. If the dependency is missing, the status shows
the `requirements/midi.txt` installation command. A selected bus cannot be owned
by two local bridge tabs at once; stop/deselect it in the other tab first.
See the [Safari bridge contract](../specs/001-anthony-instrument/safari-midi.md).
Safari lacks the direct API in
[MDN's browser compatibility data](https://github.com/mdn/browser-compat-data/blob/main/api/Navigator.json).

This trust step is required for Safari camera access; bypassing a certificate
warning is not a substitute. See [Apple's certificate trust instructions](https://support.apple.com/en-us/102390)
and [browser camera security requirements](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia).
No system trust stores are changed by the CLI. Remove the profile from the
iPhone when it is no longer needed. Certificates/keys stay under ignored
`output/phone/`; the setup server only exposes the public certificate profile.

OpenSSL 3.x must be on the laptop's PATH (**3.4.0 tested on this Windows machine**).
Ordinary localhost mode needs no OpenSSL. On this machine it is already available
through MSYS2; on another machine use its package manager, e.g. `brew install
openssl@3` on macOS or `sudo apt install openssl` on Debian/Ubuntu. The command
reports an actionable error if OpenSSL or a listener is unavailable.

Phone mode prefers the **rear camera**, **lite** pose model and **640×480 at a
requested 30 fps**. Front/rear switching is in Camera. Tracking and synthesis run
on the iPhone; the laptop only serves files. There is no video stream back to the
laptop, MIDI or Ableton integration in this port. Use the phone speaker or wired
audio for latency testing. Keep Safari visible; backgrounding releases sound,
and returning may require another sound tap. iPhone inference and audible latency
still require a real-device trial. The displayed audio latency is a browser
estimate, not measured movement-to-sound latency. Gesture confirmation/dwell
times deliberately match the native instrument.

If the auto-detected address uses a VPN/other adapter, specify the laptop's Wi-Fi IP:

```powershell
.venv/Scripts/python.exe live.py --phone --phone-host 192.168.1.50
# Custom listener ports:
.venv/Scripts/python.exe live.py --phone --port 5100 --setup-port 5101
```

Allow those local TCP ports through the laptop firewall if prompted. Restart
after a Wi-Fi IP change; the server reissues its leaf certificate under the same
local CA, so the iPhone trust step need not repeat. Ctrl+C closes both servers.
For a venue without internet, run `live.py --offline` beforehand; it now downloads
the hand model as well as pose/WASM assets. The ordinary camera command stays local
to `127.0.0.1` unless `--phone` is supplied.

### Web-port validation commands

```powershell
# Device-free native -> JavaScript fixtures, then JS parity/audio checks (Node 24 tested):
.venv/Scripts/python.exe tests/web/generate_reference.py
node --test tests/web/instrument.test.mjs tests/web/audio.test.mjs
# Python HTTPS/CLI tests:
.venv/Scripts/python.exe -m pytest tests/test_phone_server.py -q
.venv/Scripts/python.exe -m ruff check live.py web/phone_server.py tests/test_phone_server.py tests/web/generate_reference.py
.venv/Scripts/python.exe -m ruff format --check live.py web/phone_server.py tests/test_phone_server.py tests/web/generate_reference.py
.venv/Scripts/python.exe -m mypy --explicit-package-bases live.py web/phone_server.py tests/web/generate_reference.py
```

`tests/web/browser-smoke.cjs` uses Playwright and Chromium, a synthetic
camera/model and real browser media APIs. Set `NODE_PATH` to an existing Playwright
installation, or install it under ignored `output/web-port/browser-tools` with
`npm install --prefix output/web-port/browser-tools playwright@1.64.1`, then set
`NODE_PATH` to that folder's `node_modules`. Install its matching Chromium with
Playwright's CLI and set `CHROME_EXECUTABLE` to that executable, or leave it unset
to use installed Chrome. Run `node tests/web/browser-smoke.cjs`; `PYTHON` can
override the default `.venv/bin/python` (Windows: `.venv/Scripts/python.exe`).
The integration was checked with Playwright **1.64.1** and Chromium **156.0.8078.4**.
Screenshots/results are saved under `output/web-port/`. Upstream's
`tests/test_browser_live_layout.py` and `tests/test_browser_recording.py` also
accept `CHROME_EXECUTABLE` for the same browser.
These checks do not establish real iPhone camera recognition or performance.
