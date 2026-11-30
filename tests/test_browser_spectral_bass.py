"""Exercise both Live spectral instruments and decode their shared recording in Chrome."""

import argparse
import base64
import csv
import functools
import http.server
import io
import json
import threading
import zipfile
from pathlib import Path

from live_ui_helpers import open_live_sections
from playwright.sync_api import Page, sync_playwright
from test_browser_recording import QuietHandler
from test_browser_watch_autoconnect import MOCK as WATCH_FIXTURE

ROOT = Path(__file__).resolve().parents[1]


def check(page: Page, origin: str, output: Path | None) -> None:
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(WATCH_FIXTURE)
    page.route(
        "**/vision_bundle.mjs",
        lambda r: r.fulfill(
            path=ROOT / "tests/spectral-live-fixture.js", content_type="text/javascript"
        ),
    )
    page.route("**/*.task", lambda r: r.fulfill(body="fixture-model"))
    page.goto(origin + "/web/live/")
    open_live_sections(page)
    for _ in range(4):
        page.locator("#watchConnect").click()
    mode, version = page.locator("#mode"), page.locator("#spectralVersion")
    assert mode.input_value() == "six"
    assert page.locator("#handMode").input_value() == "off"
    page.locator("#sceneMode").select_option("floor-piano")
    page.evaluate("""async () => {
      const {SceneController} = await import('/web/live/scene/controller.js');
      const {installDragFixture} = await import('/tests/scene-drag.test.js');
      SceneController.prototype.start = function(video, source, mode) {
        return installDragFixture(this, video, mode);
      };
      const {Engine} = await import('/web/live/audio.js');
      const start = Engine.prototype.start;
      Engine.prototype.start = function(...args) {
        window.engine = this; return start.apply(this,args);
      };
      const { Sound } = await import('/web/experiments/spectral-bass/sound.js');
      const attach = Sound.prototype.attach;
      Sound.prototype.attach = function(...args) {
        (window.sounds ??= []).push(this); return attach.apply(this, args);
      };
    }""")
    page.locator("#go").click()
    page.wait_for_function("document.querySelector('#go').textContent === 'Stop'")
    page.evaluate(
        "window.cameraTrack = document.querySelector('video').srcObject.getVideoTracks()[0]"
    )
    page.evaluate("window.sceneGeneration = dragScene.generation")
    page.locator("#rec").click()
    mode.select_option("spectral")
    assert version.input_value() == "classic"
    page.wait_for_function("engine.movement.gain.value === 0")
    page.locator("#pianoListening").select_option("piano-body")
    page.wait_for_function("engine.movement.gain.value > .99 && engine.peak() > .005")
    page.locator("#pianoListening").select_option("piano-only")
    page.wait_for_function("engine.movement.gain.value === 0 && engine.peak() < .001")
    page.locator("#pianoListening").select_option("piano-body")
    page.locator("#spectralGroove").select_option("off")
    page.locator("#spectralCalibrate").click()
    page.wait_for_function(
        "document.querySelector('#spectralCalibration').textContent.includes('saved')"
    )
    page.evaluate("window.wristHeight = -1.25")
    page.wait_for_function("window.sounds[0].note === 40")
    page.wait_for_function("document.querySelector('#sym').textContent === 'Classic'")
    page.wait_for_timeout(650)  # Include the audible step and stroke arrow in the encoded video.
    version.select_option("routed")
    page.locator("#handMode").select_option("near")
    page.locator("#spectralRouted summary").click()
    assert page.locator("#spectralKnobs select").count() == 11
    page.wait_for_function("sounds[1].vol.gain.value < .001")
    page.evaluate("window.missingHands = true")
    page.wait_for_function("sounds[1].vol.gain.value > .2")
    page.evaluate("window.missingHands = false")
    page.get_by_label("volume source", exact=True).select_option("fixed")
    page.get_by_label("Held volume", exact=True).fill("0.75")
    page.get_by_label("Reverse brightness", exact=True).click()
    page.locator("#spectralTarget").select_option("vibrato")
    page.locator("#spectralGroove").select_option("on")
    page.wait_for_function("window.sounds[1].spec && window.sounds[1].quantise")
    page.evaluate("window.wristHeight = 0")
    page.wait_for_function("window.sounds[1].note === 36")
    page.wait_for_timeout(650)
    assert page.evaluate("""() => cameraTrack.readyState === 'live'
      && document.querySelector('video').srcObject.getVideoTracks()[0] === cameraTrack
      && dragScene.generation === sceneGeneration
      && !sounds[0].ctx && sounds[0].voices.size === 0""")
    mode.select_option("fixed")
    assert page.evaluate("!sounds[1].ctx && sounds[1].voices.size === 0")
    page.locator("#rec").click()
    link = page.locator("#recMsg a[download]")
    link.wait_for()
    bundle = base64.b64decode(
        link.evaluate("""async a => {
      const blob = await (await fetch(a.href)).blob();
      return await new Promise(resolve => { const r = new FileReader();
        r.onload = () => resolve(r.result.split(',')[1]); r.readAsDataURL(blob); });
    }""")
    )
    with zipfile.ZipFile(io.BytesIO(bundle)) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        rows = [json.loads(row) for row in archive.read("observations.jsonl").splitlines()]
        samples = {}
        settings = [c["settings"] for c in manifest["configurations"]]
        assert len({s["source"]["id"] for s in settings}) == 1
        assert any(s.get("spectral_bass", {}).get("lfoTarget") == "vibrato" for s in settings)
        assert any(row["hands"]["inferences"] for row in rows)
        assert all(len(row["pose"]["world_landmarks"]) == 33 for row in rows)
        assert {"imu", "sensor_assignments", "metadata", "recording_meta"} <= manifest[
            "artifacts"
        ].keys()
        imu_rows = list(csv.DictReader(io.StringIO(archive.read("imu_data.csv").decode())))
        assert manifest["watches"]["device_count"] == 4
        assert len(imu_rows) == manifest["watches"]["sample_count"] > 0
        for name in ("classic", "routed"):
            content = archive.read(f"spectral-bass-{name}.csv").decode()
            reader = csv.DictReader(io.StringIO(content))
            columns = (
                "hands_height hands_span bright peak lean stretch energy speed"
                if name == "classic"
                else "volume bright peak sharp lean stretch rough lfoRate lfoDepth pan sub"
            )
            assert reader.fieldnames == ["t", *columns.split(), "centroid_hz", "note", "strokes"]
            samples[name] = list(reader)
            frame_times = [
                row["timestamp_s"]
                for row in rows
                if ((row["analysis"] or {}).get("spectral_bass") or {}).get("version") == name
            ]
            assert [r["t"] for r in samples[name]] == [f"{t:.3f}" for t in frame_times]
            assert samples[name] and any(r["strokes"] for r in samples[name])
        assert any(row["volume"] == "0.750" for row in samples["routed"])
        changes = manifest["spectral_note_changes"]
        assert [(e["version"], e["note"]) for e in changes] == [("classic", 40), ("routed", 36)]
        assert all(0 < e["timestamp_s"] <= manifest["duration_s"] for e in changes)
        name = manifest["artifacts"]["media"]["path"]
        media = archive.read(name)
    if output:
        output.mkdir(parents=True, exist_ok=True)
        (output / "take.zip").write_bytes(bundle)
        (output / name).write_bytes(media)
    # Decode the take through the regular file input and keep playback across both versions.
    page.locator("#go").click()
    page.wait_for_function("document.querySelector('#go').textContent === 'Start'")
    page.reload()
    open_live_sections(page)
    mode.select_option("spectral")
    assert version.input_value() == "routed"
    assert page.get_by_label("volume source", exact=True).input_value() == "fixed"
    page.locator("#source").select_option("file")
    page.locator("#file").set_input_files(
        {"name": name, "mimeType": manifest["media"]["mime_type"], "buffer": media}
    )
    page.locator("#go").click()
    page.wait_for_function("document.querySelector('#go').textContent === 'Stop'")
    page.evaluate("""async () => {
      const { Sound } = await import('/web/experiments/spectral-bass/sound.js');
      const attach = Sound.prototype.attach;
      Sound.prototype.attach = function(...args) {
        window.fileSound = this; return attach.apply(this, args);
      };
    }""")
    page.evaluate("window.originalFile = document.querySelector('video').currentSrc")
    version.select_option("classic")
    page.wait_for_function(
        "window.fileSound?.spec && document.querySelector('#sym').textContent === 'Classic'"
    )
    assert page.evaluate("document.querySelector('video').currentSrc === originalFile")
    page.evaluate("""() => {
      // Put the next eighth safely in the future and stop in the same turn.
      fileSound.gridStart = fileSound.now() + .2;
      fileSound.stroke(1);
      if (fileSound.pending.length !== 1) throw Error('expected a queued stroke');
      document.querySelector('#go').click();
    }""")
    page.wait_for_timeout(350)
    assert page.evaluate(
        "fileSound.note === 38 && !fileSound.ctx && fileSound.pending.length === 0"
    )
    page.wait_for_function("document.querySelector('#go').textContent === 'Start'")
    assert not errors, errors


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    server = http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(QuietHandler, directory=ROOT)
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(
                channel="chrome",
                args=[
                    "--autoplay-policy=no-user-gesture-required",
                    "--use-fake-device-for-media-stream",
                    "--use-fake-ui-for-media-stream",
                ],
            )
            check(
                browser.new_page(permissions=["camera"]),
                f"http://127.0.0.1:{server.server_port}",
                args.output,
            )
            browser.close()
            print("PASS spectral camera, file, calibration, switching, routing, strokes and ZIP")
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
