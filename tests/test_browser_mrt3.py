"""Exercise MRT3 in offline Chrome with synthetic signals. Use --native for real MLX."""

import argparse
import base64
import io
import json
import sys
import threading
import time
import zipfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from playwright.sync_api import Page, Route, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from live import create_server  # noqa: E402
from magenta_runtime import MagentaRuntime, Mrt3Runtime  # noqa: E402

OUT = ROOT / "output/mrt3-browser"


@contextmanager
def service(origin: str | None) -> Iterator[str]:
    if origin:
        yield origin.rstrip("/")
        return
    scene, backing = MagentaRuntime(), Mrt3Runtime()
    server = create_server(runtime=scene, mrt3_runtime=backing, port=0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
        assert backing.process is None and scene.process is None
    finally:
        server.shutdown()
        backing.stop(shutdown=True)
        scene.stop(shutdown=True)
        server.server_close()
        thread.join()


def setup(page: Page, origin: str, native: bool, *, scene: bool = True) -> None:
    def serve(route: Route) -> None:
        url = route.request.url
        if not url.startswith(origin + "/"):
            route.abort()
        elif url.endswith("vision_bundle.mjs"):
            route.fulfill(path=ROOT / "tests/vision-fixture.js", content_type="text/javascript")
        elif "/test-fixtures/" in url:
            js = (ROOT / "tests" / url.split("/")[-1]).read_text()
            route.fulfill(
                body=js.replace("'../web/live/", "'/live/"), content_type="text/javascript"
            )
        elif not native and url.endswith("/magenta/mrt3/status"):
            route.fulfill(
                json={
                    "ready": True,
                    "token": "fixture",
                    "provenance": {"models": {"revision": "fixture"}},
                }
            )
        elif not native and url.endswith("/magenta/status"):
            route.fulfill(json={"ready": False})
        else:
            route.continue_()

    page.route("**/*", serve)
    page.goto(origin + "/live/")
    page.wait_for_function("document.body.dataset.ready==='true'", timeout=45000)
    if not native:
        for module, function in [
            ("mrt3-worklet", "runMrt3WorkletTests"),
            ("daw-return", "runDawReturnTests"),
        ]:
            print(
                page.evaluate(
                    f"async()=> (await import('/test-fixtures/{module}.test.js')).{function}()"
                ),
                flush=True,
            )
    page.evaluate((ROOT / "tests/mrt3-browser.js").read_text(), native)
    page.evaluate("""() => {
      for (const d of document.querySelectorAll('aside details')) d.open = true;
      document.querySelector('#handMode').value='far';
    }""")
    assert not page.is_checked("#mrt3Enable")
    assert page.input_value("#mrt3Level") == "-6"
    assert page.input_value("#mrt3Role") == "bass+drums"
    assert page.input_value("#mrt3Source") == "live"
    if native and scene:
        page.select_option("#sceneMode", "magenta")
        page.select_option("#magenta-model", "base")
        page.select_option("#magenta-listening", "both")
    page.click("#go")
    page.wait_for_function("window.backing?.running", timeout=30000)
    page.evaluate("""() => {
        engine.bus.gain.value = 0;
        window.liveTone = tone(engine.originalMix,200);
        window.monitor = analyse(engine.limiter);
        window.recorded = analyse(engine.ctx.createMediaStreamSource(engine.recordStream()));
    }""")
    if native and scene:
        page.wait_for_function("window.sceneMusic?.ready", timeout=150000)
        page.wait_for_timeout(500)
    else:
        page.wait_for_function("monitor()[0]>.08")
    assert page.evaluate("openedTracks.length") == 0


def state(page: Page, expected: str, timeout: int = 15000) -> None:
    page.wait_for_function(
        "value=>backing.state===value || ['failure','overload','busy'].includes(backing.state)",
        arg=expected,
        timeout=timeout,
    )
    assert page.evaluate("backing.state") == expected, page.inner_text("#mrt3Status")


def expect_busy(page: Page) -> None:
    state(page, "busy")
    assert page.inner_text("#mrt3State") == "Busy — Retry"
    assert page.is_visible("#mrt3Retry")
    assert page.evaluate("!backing.stream && backing.running && engine.peak()>.01")


def competing_tab(owner: Page, origin: str) -> None:
    # Separate storage keeps the second tab on the default scene, so it
    # competes only for MRT3, while the first tab continues running MRT2.
    browser = owner.context.browser
    assert browser
    other = browser.new_page(viewport={"width": 1340, "height": 1000})
    try:
        setup(other, origin, native=True, scene=False)
        other.check("#mrt3Enable")
        expect_busy(other)
        assert other.evaluate("outputs===0 && openedTracks.length===0")
        state(owner, "playing")
        assert owner.evaluate("sceneMusic.ready && backing.daw.connected")
        before = owner.evaluate("outputs")
        owner.wait_for_function("before=>outputs>before+5", arg=before)
        owner.uncheck("#mrt3Enable")
        state(owner, "off")
        # The UI turns off immediately. The helper still owns the slot until
        # its process and socket workers finish shutting down.
        deadline = time.monotonic() + 30
        while True:
            response = other.request.get(
                origin + "/magenta/mrt3/status", headers={"X-D2M-Local": "1"}
            )
            if not response.json().get("busy"):
                assert response.json()["ready"]
                break
            assert time.monotonic() < deadline, "MRT3 helper did not release its session"
            time.sleep(0.1)
        other.click("#mrt3Retry")
        state(other, "playing", 120000)
        other.wait_for_function("outputs>10")
        assert not other.is_visible("#mrt3Retry")
        other.click("#go")
        print("PASS competing tabs, uninterrupted MRT2 and MRT3, retry after release", flush=True)
    finally:
        other.close()


def read_zip(page: Page) -> dict[str, Any]:
    page.wait_for_selector("#recMsg a", state="attached", timeout=30000)
    encoded = page.evaluate("""async()=>{
        const blob=await (await fetch(document.querySelector('#recMsg a').href)).blob();
        return new Promise(resolve=>{
          const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);
          reader.readAsDataURL(blob);
        });
    }""")
    data = base64.b64decode(encoded)
    (OUT / "recording.zip").write_bytes(data)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        assert archive.testzip() is None
        assert any(name.startswith("microphone.") for name in archive.namelist())
        media = next(name for name in archive.namelist() if name.startswith("recording."))
        assert len(archive.read(media)) > 10000
        manifest = json.loads(archive.read("manifest.json"))
        assert manifest["schema_version"] == 1
        assert manifest["microphone"]["outcome"] == "complete"
        assert "loopback" not in json.dumps(manifest)
        return manifest


def integration(page: Page, native: bool) -> None:
    page.select_option("#recWhat", "audio")
    page.check("#recMic")
    page.click("#rec")
    page.wait_for_function("window.recorder?.active")
    page.select_option("#dawDevice", "loopback")
    page.click("#dawConnect")
    page.wait_for_function("backing.daw.connected && document.querySelector('#dawMeter').value>.05")
    page.wait_for_function("recorded()[1]>.08")
    assert page.evaluate("monitor()[1]<.01 && recorded()[1]<.12 && recorded()[3]<.01")
    page.check("#mrt3Enable")
    state(page, "playing", 120000)
    page.wait_for_function("outputs>25")
    page.wait_for_function("frequencies[0]>.03 && frequencies[1]<.01 && frequencies[3]<.01")
    if not native:
        page.wait_for_function("monitor()[2]>.04")
        assert page.evaluate("frequencies[2]<.001 && Math.abs(monitor()[2]/monitor()[0]-.501)<.01")
    page.select_option("#mrt3Source", "both")
    page.wait_for_function("frequencies[0]>.03 && frequencies[1]>.08")
    page.select_option("#mrt3Role", "drums")
    page.fill("#mrt3Style", "bright jazz piano")
    page.click("#mrt3Apply")
    page.wait_for_function(
        "backing.applied?.style==='bright jazz piano' && backing.applied.role==='drums'"
    )
    page.select_option("#mode", "instrument")
    page.select_option("#soundRoute", "midi")
    assert page.input_value("#mrt3Source") == "daw"
    page.wait_for_function("frequencies[0]<.001 && frequencies[1]>.08")
    page.wait_for_function("engine.browserRoute.gain.value<.001 && engine.master.gain.value>.9")
    page.wait_for_timeout(850)
    page.wait_for_function(
        "engine.peak()>.001 && recorded()[1]>.07 && monitor()[1]<.02", timeout=5000
    )
    page.evaluate("engine.masterLevel(0)")
    page.wait_for_function("engine.peak()<.001 && recorded()[1]>.08")
    page.evaluate("engine.masterLevel(1); dawTone.value=0")
    state(page, "waiting", 5000)
    page.wait_for_function("engine.peak()<.001")
    page.evaluate("dawTone.value=.1")
    state(page, "playing")
    page.select_option("#mrt3Silence", "keep")
    page.evaluate("dawTone.value=0")
    page.wait_for_timeout(2400)
    state(page, "playing")
    page.evaluate("dawTone.value=.1")
    page.wait_for_function("recorded()[1]>.08")
    page.locator("#mrt3Controls").screenshot(path=OUT / "controls.png")
    if native:
        assert page.evaluate("sceneMusic.ready && sceneMusic.effective==='base'")
    else:
        page.evaluate("window.stall=true")
        state(page, "overload", 5000)
        assert page.evaluate("!backing.stream && backing.daw.connected && recorded()[1]>.08")
        page.evaluate("window.stall=false")
        page.click("#mrt3Retry")
        state(page, "playing")
    page.uncheck("#mrt3Enable")
    page.wait_for_function("engine.peak()<.001 && recorded()[1]>.08")
    # The analyser retains 120 ms of audio after the 40 ms monitor fade.
    page.wait_for_timeout(300)
    assert page.evaluate("recorded()[1]<.12 && recorded()[3]<.001")
    page.click("#dawDisconnect")
    page.wait_for_function("recorded()[1]<.001")
    assert page.evaluate(
        "openedTracks[1].readyState==='ended' && openedTracks[0].readyState==='live'"
    )
    # Simulate a browser-initiated end while the instrument continues.
    page.evaluate("recorder.rec.stop()")
    manifest = read_zip(page)
    events = manifest["accompaniment_events"]
    assert {"source", "daw-connected", "daw-disconnected", "applied", "disable"} <= {
        e["type"] for e in events
    }
    assert any(e.get("style") == "bright jazz piano" and e["type"] == "applied" for e in events)
    assert any(
        c["settings"]["accompaniment"].get("model", {}).get("models", {}).get("revision")
        for c in manifest["configurations"]
        if c["settings"]["accompaniment"].get("model")
    )
    assert all(e["timestamp_s"] <= manifest["duration_s"] for e in events)
    assert page.evaluate("backing.running && openedTracks.every(t=>t.readyState==='ended')")
    print(
        "PASS recording, edits, isolation, DAW level, MIDI-only, silence, interruption", flush=True
    )


def modes(page: Page) -> None:
    page.select_option("#soundRoute", "browser")
    page.select_option("#mrt3Source", "live")
    page.route(
        "**/magenta/mrt3/status",
        lambda route: route.fulfill(json={"ready": False, "message": "Missing model fixture"}),
        times=1,
    )
    page.check("#mrt3Enable")
    state(page, "failure")
    assert page.evaluate("!backing.stream && engine.peak()>.01")
    page.uncheck("#mrt3Enable")
    page.evaluate("for (let i=0; i<4; i++) {backing.enable(true); backing.enable(false)}")
    page.route(
        "**/magenta/mrt3/status",
        lambda route: route.fulfill(json={"ready": False, "busy": True}),
        times=1,
    )
    page.check("#mrt3Enable")
    expect_busy(page)
    page.click("#mrt3Retry")
    state(page, "playing")
    page.evaluate("backing.stream.socket.onclose({code:1013,reason:'busy'})")
    expect_busy(page)
    page.click("#mrt3Retry")
    state(page, "playing")
    print(
        page.evaluate(
            "async()=> (await import('/test-fixtures/mrt3-modes.test.js')).runModeTests()"
        ),
        flush=True,
    )
    page.evaluate("""async () => {
      const c=document.createElement('canvas'); c.width=320; c.height=240;
      const ctx=c.getContext('2d'), stream=c.captureStream(20);
      const rec=new MediaRecorder(stream,{mimeType:'video/webm'}), chunks=[];
      rec.ondataavailable=e=>chunks.push(e.data);
      const done=new Promise(resolve=>rec.onstop=resolve);
      rec.start();
      for(let i=0;i<15;i++) {
        ctx.fillStyle=i%2?'#123':'#789'; ctx.fillRect(0,0,320,240);
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      rec.stop(); await done; stream.getTracks().forEach(track=>track.stop());
      const files=new DataTransfer();
      files.items.add(new File(chunks,'fixture.webm',{type:'video/webm'}));
      document.querySelector('#file').files=files.files;
      globalThis.beforeSwitch=outputs;
    }""")
    page.select_option("#source", "file")
    page.wait_for_function("""()=>document.querySelector('#v').videoWidth===320 &&
        document.querySelector('#v').currentTime>0 && outputs>beforeSwitch+10""")
    state(page, "playing")
    page.select_option("#source", "camera")
    page.wait_for_function("document.querySelector('#v').srcObject?.active")
    page.uncheck("#mrt3Enable")
    print("PASS missing-model isolation, rapid toggles and camera/file switching", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin")
    parser.add_argument("--native", action="store_true")
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    with service(args.origin) as origin, sync_playwright() as driver:
        browser = driver.chromium.launch(
            channel="chrome",
            headless=True,
            args=[
                "--use-fake-device-for-media-stream",
                "--use-fake-ui-for-media-stream",
                "--autoplay-policy=no-user-gesture-required",
            ],
        )
        page = browser.new_page(viewport={"width": 1340, "height": 1000}, accept_downloads=True)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        try:
            setup(page, origin, args.native)
            integration(page, args.native)
            if not args.native:
                modes(page)
            page.click("#dawConnect")
            page.wait_for_function("backing.daw.connected")
            page.check("#mrt3Enable")
            state(page, "playing", 120000)
            if args.native:
                competing_tab(page, origin)
            page.click("#go")
            page.wait_for_function("document.querySelector('#go').textContent==='Start'")
            assert page.evaluate("!backing.stream && openedTracks.every(t=>t.readyState==='ended')")
            page.reload()
            page.wait_for_function("document.body.dataset.ready==='true'", timeout=45000)
            assert not page.is_checked("#mrt3Enable")
            assert page.input_value("#mrt3Style") == "bright jazz piano"
            assert page.input_value("#mrt3Role") == "drums"
            assert not errors, errors
            print("PASS offline start/stop, worker release and explicit reactivation", flush=True)
        except Exception:
            print("Browser errors", errors)
            print(
                page.evaluate("""()=>[window.frequencies,window.monitor?.(),window.recorded?.(),
                window.blocks,window.outputs,window.backing?.state]""")
            )
            print(
                page.evaluate("""()=> ['mrt3Status','dawStatus','magentaStatus','recMsg'].map(
                id=>document.getElementById(id)?.textContent)""")
            )
            raise
        finally:
            browser.close()


if __name__ == "__main__":
    main()
