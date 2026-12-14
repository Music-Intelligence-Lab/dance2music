"""Exercise Live settings sharing across two isolated Chrome profiles, entirely locally."""

import functools
import http.server
import threading
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit

from live_ui_helpers import open_control, open_live_sections
from playwright.sync_api import Browser, BrowserContext, Page, Route, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_SITE = "https://musicintelligencelab.com/dance2music/"
PUBLIC_LIVE = PUBLIC_SITE + "live/"
RHYTHM_SOURCE = '#map select[data-k="drums.level"][data-f="src"]'

# Deliberately select non-defaults so a receiver falling back to saved values is visible.
SETUP = {
    "sphere": "off",
    "mirror": "off",
    "scene": "floor-piano",
    "piano-listening": "piano-body",
    "piano-keys": "far",
    "harmony": "instrument",
    "root": "midpoint",
    "timbre": "glass",
    "drums": "hits+bounce",
    "accent": "up",
    "sync": "-35",
    "hands": "near",
    "energy": "4.5",
    "preset": "rhythm",
}


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        pass


def params(url: str) -> dict[str, str]:
    return dict(parse_qsl(urlsplit(url).query))


def profile(browser: Browser, local: str) -> BrowserContext:
    context = browser.new_context(permissions=["camera"], service_workers="block")
    context.add_init_script("""
      window.captureRequests = 0;
      const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = (...args) => {
        window.captureRequests++;
        return getMedia(...args);
      };
      Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
        async writeText(link) {
          if (window.denyClipboard) throw new DOMException('Denied', 'NotAllowedError');
          window.copiedLink = link;
        }
      }});
    """)

    def route(request: Route) -> None:
        url = request.request.url
        if url.startswith(PUBLIC_SITE):
            # Serve the public address and its relative imports from the local checkout.
            path = urlsplit(url).path.removeprefix("/dance2music/")
            target = ROOT / "web" / path
            if path.endswith("/"):
                target /= "index.html"
            if target.is_file():
                request.fulfill(path=target)
            else:
                request.fulfill(status=404)
        elif url.startswith(local.split("/web/live/")[0] + "/"):
            request.continue_()
        else:
            request.abort()

    context.route("**/*", route)
    return context


def open_setup(page: Page, url: str) -> None:
    page.goto(url)
    open_live_sections(page)
    assert page.locator("#go").inner_text() == "Start"
    assert page.evaluate("captureRequests") == 0, "opening a setup requested capture"


def copy_setup(page: Page) -> str:
    open_control(page, "#copySettingsLink")
    page.evaluate("window.copiedLink = null")
    page.locator("#copySettingsLink").click()
    page.wait_for_function("window.copiedLink")
    return page.evaluate("copiedLink")


def sender_setup(page: Page, local: str) -> str:
    open_setup(page, local + "?phone=1&local-debug=on#stage")
    history = page.evaluate("history.length")
    page.evaluate("window.initialDocument = document")
    for selector, value in [
        ("#mode", "instrument"),
        ("#sphereShow", "off"),
        ("#timbre", "glass"),
        ("#sceneMode", "floor-piano"),
        ("#pianoListening", "piano-body"),
        ("#mirror", "0"),
        ("#drumMode", "hits+bounce"),
        ("#accent", "up"),
        ("#handMode", "near"),
        ("#preset", "Rhythm"),
    ]:
        page.locator(selector).select_option(value)
    page.locator("#pianoNearCamera").uncheck()
    page.locator("#syncOff").fill("-35")
    page.locator("#energyS").fill("4.5")
    page.evaluate("document.activeElement.blur()")
    page.keyboard.press("t")
    assert page.locator("#rootMode").input_value() == "midpoint"
    assert params(page.url) == {**SETUP, "phone": "1", "local-debug": "on"}, page.url
    assert urlsplit(page.url).path == "/web/live/" and urlsplit(page.url).fragment == "stage"
    assert page.evaluate("history.length") == history
    assert page.evaluate("document === initialDocument")

    copied = copy_setup(page)
    assert copied.startswith(PUBLIC_LIVE + "?")
    assert params(copied) == {**SETUP, "phone": "1"}
    assert not urlsplit(copied).fragment
    page.locator("#preset").select_option("")
    assert params(page.url)["preset"] == "rhythm"
    open_control(page, RHYTHM_SOURCE)
    page.locator(RHYTHM_SOURCE).select_option("weight")
    assert "preset" not in params(page.url)
    assert "preset" not in params(copy_setup(page))

    page.evaluate("window.denyClipboard = true")
    page.locator("#copySettingsLink").click()
    field = page.locator("#settingsLink")
    assert field.is_visible() and field.input_value().startswith(PUBLIC_LIVE)
    assert field.evaluate("e => e.selectionStart === 0 && e.selectionEnd === e.value.length")
    # Restoring the actual mapping recognizes Rhythm without re-selecting its preset.
    page.locator(RHYTHM_SOURCE).select_option("rhythm")
    assert params(page.url)["preset"] == "rhythm"
    return copied


def saved(page: Page) -> dict[str, str]:
    return page.evaluate("Object.fromEntries(Object.entries(localStorage))")


def recipient_setup(page: Page, copied: str) -> None:
    open_setup(page, PUBLIC_LIVE)
    for selector, value in [
        ("#timbre", "organ"),
        ("#sphereShow", "light"),
        ("#preset", "Sphere"),
        ("#sceneMode", "percussion-kit"),
        ("#source", "file"),
    ]:
        page.locator(selector).select_option(value)
    before = saved(page)
    open_setup(page, copied)
    for visit in ("open", "reload"):
        if visit == "reload":
            page.reload()
            open_live_sections(page)
        for selector, value in [
            ("#sphereShow", "off"),
            ("#timbre", "glass"),
            ("#sceneMode", "floor-piano"),
            ("#pianoListening", "piano-body"),
            ("#mirror", "0"),
            ("#mode", "instrument"),
            ("#rootMode", "midpoint"),
            ("#drumMode", "hits+bounce"),
            ("#accent", "up"),
            ("#syncOff", "-35"),
            ("#handMode", "near"),
            ("#energyS", "4.5"),
            ("#source", "camera"),
            ("#preset", "Rhythm"),
            (RHYTHM_SOURCE, "rhythm"),
        ]:
            assert page.locator(selector).input_value() == value, selector
        assert params(page.url) == params(copied)
        assert not page.locator("#pianoNearCamera").is_checked()
        assert saved(page) == before
        assert page.evaluate("captureRequests") == 0

    page.locator("#source").select_option("file")
    copy_from_file = copy_setup(page)
    assert params(copy_from_file) == params(copied)
    page.reload()
    open_live_sections(page)
    assert page.locator("#source").input_value() == "file"
    assert page.evaluate("captureRequests") == 0
    fresh = page.context.new_page()
    open_setup(fresh, copy_from_file)
    assert fresh.locator("#source").input_value() == "camera"
    assert fresh.locator("#sceneMode").input_value() == "floor-piano"
    fresh.close()

    page.locator("#timbre").select_option("choir")
    assert saved(page) == {**before, "d2m:timbre": '"choir"'}
    open_setup(page, PUBLIC_LIVE + "?sphere=off")
    assert page.locator("#sphereShow").input_value() == "off"
    assert page.locator("#source").input_value() == "file"
    assert page.locator("#sceneMode").input_value() == "percussion-kit"
    assert page.locator("#timbre").input_value() == "choir"
    assert params(page.url).get("preset") == "sphere"
    page.reload()
    open_live_sections(page)
    assert page.locator("#source").input_value() == "file"
    assert page.locator("#sceneMode").input_value() == "percussion-kit"
    assert page.locator("#sphereShow").input_value() == "off"
    assert page.evaluate("captureRequests") == 0

    open_setup(
        page,
        PUBLIC_LIVE + "?sphere=off&scene=floor-piano&timbre=typo"
        "&harmony=instrument&hands=far&hands=off&energy=0.50&energy=3.25&sync=5e1",
    )
    assert page.locator("#mode").input_value() == "instrument"
    assert page.locator("#handMode").input_value() == "off"
    assert page.locator("#syncOff").input_value() == "0"
    assert page.locator("#energyS").input_value() == "0.5"
    assert page.locator("#sphereShow").input_value() == "off"
    assert page.locator("#timbre").input_value() == "choir"
    assert page.locator("#source").input_value() == "camera"
    assert page.locator("#sceneMode").input_value() == "floor-piano"
    open_setup(page, PUBLIC_LIVE + "?scene=magenta")
    assert page.locator("#sceneMode").input_value() == "none"
    assert "Google Magenta requires the Mac app" in page.locator("#sceneNote").inner_text()
    assert saved(page) == {**before, "d2m:timbre": '"choir"'}
    open_setup(page, PUBLIC_LIVE)
    assert page.locator("#sphereShow").input_value() == "light"
    assert page.locator("#sceneMode").input_value() == "percussion-kit"
    assert page.locator("#source").input_value() == "file"

    # A saved Mac-only choice may be unavailable in this browser.
    page.evaluate("""localStorage.setItem('d2m:sceneMode', JSON.stringify('magenta'))""")
    before_invalid = saved(page)
    open_setup(page, PUBLIC_LIVE + "?scene=typo")
    assert page.locator("#sceneMode").input_value() == "none"
    assert saved(page) == before_invalid


def hidden_sphere_session(page: Page, local: str) -> None:
    fixture = (ROOT / "tests/vision-fixture.js").read_text()
    page.route(
        "**/vision_bundle.mjs", lambda r: r.fulfill(body=fixture, content_type="text/javascript")
    )
    page.route("**/*.task", lambda r: r.fulfill(body="fixture-model"))
    open_setup(page, local + "?sphere=off&preset=sphere&harmony=six&hands=off&scene=none")
    page.evaluate("""async () => {
      const {Engine} = await import('./audio.js');
      const update = Engine.prototype.update;
      Engine.prototype.update = function(features, values, ...args) {
        update.call(this, features, values, ...args);
        window.sphereDrivesAudio = features.sphere > 0 && values['inst.level'] > 0
          && this.ctx.state === 'running';
      };
      const overlay = document.querySelector('#c').getContext('2d');
      const gradient = overlay.createRadialGradient.bind(overlay);
      window.sphereDraws = 0;
      overlay.createRadialGradient = (...args) => {
        window.sphereDraws++;
        return gradient(...args);
      };
    }""")
    page.locator("#go").click()
    page.wait_for_function("window.sphereDrivesAudio")
    assert page.evaluate("sphereDraws") == 0
    page.locator("#sphereShow").select_option("fire")
    page.wait_for_function("sphereDraws > 0")
    page.locator("#go").click()
    page.wait_for_function("document.querySelector('#go').textContent === 'Start'")


def main() -> None:
    handler = functools.partial(QuietHandler, directory=ROOT)
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        local = f"http://127.0.0.1:{server.server_port}/web/live/"
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(
                    channel="chrome",
                    headless=True,
                    args=[
                        "--use-fake-ui-for-media-stream",
                        "--use-fake-device-for-media-stream",
                    ],
                )
                errors: list[str] = []
                sender = profile(browser, local).new_page()
                recipient = profile(browser, local).new_page()
                for page in (sender, recipient):
                    page.on("pageerror", lambda e: errors.append(str(e)))
                copied = sender_setup(sender, local)
                print(
                    "PASS localhost snapshot, keyboard changes, preset edits and copying",
                    flush=True,
                )
                recipient_setup(recipient, copied)
                print(
                    "PASS public link, reload, visit-only settings and Magenta fallback", flush=True
                )
                hidden_sphere_session(sender, local)
                assert not errors, errors
                print(f"PASS two-profile setup sharing in Chrome {browser.version}")
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
