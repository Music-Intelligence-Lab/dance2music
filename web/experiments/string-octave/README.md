# String Octave

A body arranges four string parts, or (the Song versions) sings one or two
lines with no harmony at all. Open a video of someone moving (or use the
camera) and hear the music that comes out.

Online: `musicintelligencelab.com/dance2music/experiments/string-octave/`
(add `?version=duet` to start in the Duet).
Locally: serve `web/` (e.g. `python -m http.server -d web`) and open
`/experiments/string-octave/`. Everything runs in the browser; a video you
open is not uploaded anywhere. Chrome is the browser it was checked in.

## Links that carry the setup

`?version=duet` opens the page in a named version. `?set=key:value,key:value` adds settings on
top of the version (or of the defaults), by the names of the Mapping tab's constants, for example
`?version=duet&set=sngScale:minor pentatonic,sngHi1:81`. Unknown names and values are ignored and
numbers are kept inside their slider's range. **Copy link** in the header writes such a link for
the page as it is set now. A visitor arriving by a link sees two buttons, **Use the camera** and
**Open a video…**; the camera or the video is always their own choice.

## What the body does

| Body | Music |
|---|---|
| **Height** (standing tall … lunging, folding … the floor) | The **bass** walks the scale: the upper tonic when standing, down one step at a time as the body lowers, back up as it rises. Steps land on landings (a gesture ending, a foot coming down). |
| The bass note and its direction | The **chord**, by the Rule of the Octave (the 18th-century partimento rule that gives every bass step its own chord, different going up and coming down). |
| **Hands** (the higher hand's height) | The **top line** in the violins walks the scale towards the hand and settles on a chord tone. In the "Sung strokes" version each decisive arm stroke is one note instead. |
| (nothing: they follow) | **Violas and cellos** fill the chord with the least motion, avoiding parallel fifths and octaves. |
| **How much each part of the body moves** | **Dynamics**: the top voice follows the hands, the bass the legs, the middle the whole body. The range is kept moderate and a swell falls slowly, so the piece keeps one level. |

### Song: no harmony, the body shapes how a line is played

The versions **Duet**, **Song** and **Duet, pentatonic** drop the harmony. Each
hand is a line (her right hand a violin, her left a cello a tenth below), and
the body controls expression rather than chords.

| Body | Music |
|---|---|
| **Hand height**, hip to above the head | The line's place on a scale (D dorian, D4 to F5). A slow hand steps from note to note, each glided into. |
| **A fast hand** | The note is held while the hand flies, then the line leaps to where the hand lands, with a portamento (longer for a wider leap). |
| **Open hand** | The bow is on the string. |
| **Fist** | The bow is lifted: silence. |
| **A hand hanging at the side**, or still for 2.5 s | The line rests, so a phrase is one excursion of the hand. |
| **Hand speed** | Loudness: quick to swell, slower to fall, over a slow level from the whole body. A sudden movement accents. |
| **Holding a note** | Vibrato grows in, and stops when the line moves. |
| **Hand far from the body** | Brighter; close to the body, or a body low to the floor, darker. |
| **Two hands** (Duet) | A leap lands on a consonance with the other line; a dissonance that is held resolves by step. |

The Song versions work from close up too (a laptop camera, the picture ending
above the hips): the tracker's own placing of hips it cannot see is used, a
hand that drops out of the bottom of the picture rests its line, and nobody is
"offstage" for being near. The four-voice versions still want the whole body.

A line rests only with its own hand (hanging, still for 2.5 s, a fist, out of the picture). The
rest of the body may stay still for as long as it likes: the four-voice versions fade to nothing
after 15 s of whole-body stillness, the Song versions do not. A hand counts as moving from a slow
drift on (speed 0.03; a resting hand reads under 0.02).

In **Song** there is one line and the higher open hand leads it. The hands are
read in the page by a second model (MediaPipe Gesture Recognizer on a crop
around each wrist, one hand every third frame). A hand it cannot read counts as
open, so from far away only hanging and still hands rest a line.

The **Version** menu holds named settings (Walking octave, Adagio, Sung
strokes, Bowed, Lament in the minor, and the three Song versions); the Mapping
tab has every constant as a slider. The row of scores is a judge that reads the notes (voice leading,
melody, harmony, fit to the movement, expression). It ranks versions; it
cannot hear.

## How it works

| File | What |
|---|---|
| `pose.js` | MediaPipe Pose Landmarker (heavy) in the page: 33 landmarks per frame, on screen and in metres; for the Song versions also the hands (open or a fist) |
| `analyze.js`, `body/`, `dictionary.js`, `spin.js` | the movement, causally, one frame at a time (`Analyzer.push`): kinematics and Laban Efforts, balance, strokes of the four limbs, height, fold, reach |
| `octave.js` | the walking bass, the Rule of the Octave, the hands' line, the inner voices |
| `song.js` | the Song versions: each hand's line as notes and as curves (pitch, loudness, vibrato, brightness), one frame at a time |
| `arrange.js` | the arranger, one frame at a time (`Arranger.step`): dynamics, and the older chord-map texture |
| `sampler.js` | the player: notes start and stop as the arranger writes them; a sung line is the nearest recording bent to follow its pitch curve |
| `midi.js` | the same score as live MIDI (channels 1–4: soprano, alto, tenor, bass; CC 11 dynamics) and as a MIDI file. Song: the upper line on channel 1 and the lower on channel 3, as slurred notes (default) or as one note a bow with pitch bend (the instrument's bend range must then be 24 semitones); CC 11 loudness, CC 1 vibrato depth, CC 19 vibrato rate, CC 74 brightness |
| `judge.js`, `versions.js` | the judge and the named versions |
| `app.js`, `view.js`, `index.html`, `config.js` | the page |

Only the pose model and the hand reader are learned. After them: filters, a table of chords, rate-limited
followers, and one small search (the inner voices: every alto and tenor pair
is scored at each chord change and the cheapest is taken).

Tests: `node --test tests/string_octave.test.mjs`.

## Using the page

- **The picture** can be made bigger: drag the right edge of its column (double-click: back).
- **While the camera runs** the clock shows the tracker's frames a second, and the badge says
  "nobody in the picture" when the body is lost.
- **MIDI to a DAW**: Out tab, choose the port, tick "Mute the page's own strings". The port can be
  chosen before or while the camera runs.

## Sound

`samples/` holds string sections from
[Versilian Studios Chamber Orchestra 2 Community Edition](https://github.com/sgossner/VSCO-2-CE)
(CC0 1.0), cut to short seamless loops: violin, viola and cello sections and a
solo double bass (the library has no bass section), sustained, tremolo and
pizzicato. Credit: Versilian Studios / Sam Gossner. `samples/manifest.json`
lists the source commit and files.

## Not checked

- Nobody has listened to this sample set yet; it was checked by numbers only (loop seams, pitch, levels).
- Not tried on a phone or in Firefox; Safari only through Playwright's WebKit build, with a video file. A first visit downloads about 50 MB (the status line counts it); if the browser holds the sound back, a "Sound is off: click here" button appears.
- The fist that lifts the bow has not been seen working on real footage: nobody makes a fist in the videos this was tuned on. Synthetic tests cover it.
- The sung lines were tuned on a physically modelled solo violin and cello over MIDI; in the page they are section recordings bent to pitch, which is rougher.
- For the four-voice versions the whole body should be in the picture; the mapping was tuned on wide shots of one dancer. In them a body closer than a fifth of the picture's height counts as offstage.
- Close-up use of the Song versions was checked on dance footage re-framed to end above the hips, not yet by a person at a laptop.
