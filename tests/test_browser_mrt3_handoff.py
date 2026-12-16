"""Exercise the public-to-local handoff in Chrome without contacting a site or installed app."""

import sys
from pathlib import Path
from typing import Any
from urllib.parse import urlencode, urlsplit

from live_ui_helpers import open_control
from playwright.sync_api import Page, Route, sync_playwright
from test_browser_settings_link import PUBLIC_LIVE, PUBLIC_SITE, SETUP, params

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from web.settings_link import LOCAL_LIVE_URL, handoff_destination, handoff_url  # noqa: E402

LOCAL_SITE = LOCAL_LIVE_URL.removesuffix("live/")
OUT = ROOT / "output/mrt3-browser"
START = """
window.launches = [];
window.devices = [];
document.addEventListener('click', event => {
  // Observe the final address, then simulate cancelling the external protocol prompt.
  if (event.target.id === 'mrt3Open' && !event.defaultPrevented) {
    launches.push(event.target.href);
    event.preventDefault();
  }
});
navigator.mediaDevices.getUserMedia = async () => { devices.push('media'); throw Error(); };
navigator.requestMIDIAccess = async () => { devices.push('midi'); throw Error(); };
Object.defineProperty(navigator, 'bluetooth', {value: {
  getDevices: async () => { devices.push('watches'); return []; },
  requestDevice: async () => { devices.push('chooser'); throw Error(); },
  getAvailability: async () => true,
}});
const local = location.protocol === 'http:';
localStorage.setItem('d2m:mrt3', JSON.stringify({
  level: -12, role: 'drums', style: local ? 'local style' : 'private prompt'
}));
"""


def release(version: str) -> dict[str, Any]:
    return {
        "version": version,
        "url": "https://github.com/Music-Intelligence-Lab/dance2music/releases/download/"
        f"mac-v{version}/Dance2Music-{version}-arm64.dmg",
        "sha256": "a" * 64,
        "bytes": 123456,
        "mrt3Handoff": True,
    }


def visit(page: Page, url: str) -> None:
    page.goto(url)
    page.wait_for_function("document.body.dataset.ready === 'true'")
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    assert page.evaluate("devices") == []
    assert page.inner_text("#go") == "Start"
    assert not page.is_checked("#mrt3Enable")
    assert not page.is_checked("#recMic")
    assert page.is_disabled("#dawConnect")


def check(page: Page) -> None:
    errors: list[str] = []
    requests: list[str] = []
    sockets: list[str] = []
    installer = release("0.2.0")

    def serve(route: Route) -> None:
        url = route.request.url
        requests.append(url)
        assert route.request.method == "GET", url
        if url == PUBLIC_LIVE + "app-release.json":
            route.fulfill(json={"schema": 1, "release": installer})
        elif url == LOCAL_SITE + "magenta/status":
            route.fulfill(json={"ready": True})
        elif url.startswith((PUBLIC_SITE, LOCAL_SITE)):
            path = urlsplit(url).path.removeprefix("/dance2music/").lstrip("/")
            target = ROOT / "web" / path
            if path.endswith("/"):
                target /= "index.html"
            if target.is_file():
                route.fulfill(path=target)
            else:
                route.fulfill(status=404)
        else:
            route.abort()

    page.add_init_script(START)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("websocket", lambda socket: sockets.append(socket.url))
    page.route("**/*", serve)
    for candidate in [
        release("0.1.0"),  # Even if accidentally marked compatible.
        {**release("0.2.0"), "mrt3Handoff": False},
        {**release("0.2.0"), "url": release("0.1.0")["url"]},
        {**release("0.2.0"), "sha256": "bad"},
    ]:
        installer = candidate
        visit(page, PUBLIC_LIVE)
        page.wait_for_load_state("networkidle")
        open_control(page, "#mrt3Open")
        assert page.is_visible("#mrt3Open")
        assert not page.is_visible("#mrt3Download")
        if candidate["version"] == "0.1.0":
            page.wait_for_function(
                "document.querySelector('#magentaInstallStatus').textContent.includes('MRT2) only')"
            )
    print("PASS incompatible and malformed installer records", flush=True)

    installer = release("0.2.0")
    snapshot = {**SETUP, "scene": "magenta"}
    visit(page, PUBLIC_LIVE + "?" + urlencode(snapshot) + "&phone=1&camera=private#debug")
    assert page.input_value("#sceneMode") == "none"
    assert params(page.url)["scene"] == "magenta"
    page.reload()
    page.wait_for_function("document.body.dataset.ready === 'true'")
    open_control(page, "#mrt3Open")
    page.wait_for_selector("#mrt3Download")
    assert page.get_attribute("#mrt3Download", "href") == installer["url"]
    page.locator("#mrt3Controls").screenshot(path=OUT / "public.png")
    page.select_option("#timbre", "choir")
    page.select_option("#source", "file")
    page.set_input_files(
        "#file", {"name": "private.webm", "mimeType": "video/webm", "buffer": b"x"}
    )
    page.evaluate("""() => {
      const slider = document.querySelector('#energyS');
      slider.value = 6.5;
      slider.dispatchEvent(new Event('input'));
      document.querySelector('#mrt3Open').click();
      document.querySelector('#mrt3Open').click();
    }""")
    updated = {**snapshot, "timbre": "choir", "energy": "6.5"}
    link = handoff_url(updated)
    assert page.evaluate("launches") == [link]
    assert page.evaluate("document.querySelector('#file').files[0].name") == "private.webm"
    assert page.inner_text("#mrt3Download") == "Update Dance2Music"
    assert page.locator("#mrt3Help").evaluate("e => e.open")
    page.select_option("#source", "camera")
    page.select_option("#sceneMode", "floor-piano")
    page.locator("#mrt3Open").click()
    assert page.evaluate("launches") == [link, handoff_url({**updated, "scene": "floor-piano"})]
    assert page.evaluate("devices") == []
    assert all(url.startswith(PUBLIC_SITE) and "/magenta/" not in url for url in requests)
    assert not sockets
    print("PASS public settings, scene edits, launch cancellation, retries and privacy", flush=True)

    requests.clear()
    visit(page, handoff_destination(link))
    assert page.locator("#mrt3Enable").is_visible()
    page.wait_for_function(
        "document.querySelector('#mrt3Enable').getBoundingClientRect().top < 850"
    )
    enable = page.locator("#mrt3Enable").bounding_box()
    assert enable and 0 <= enable["y"] < 850
    assert page.input_value("#sceneMode") == "magenta"
    assert page.input_value("#source") == "camera"
    assert page.input_value("#file") == ""
    assert params(page.url) == updated
    assert page.input_value("#mrt3Style") == "local style"
    assert page.input_value("#mrt3Level") == "-12"
    assert page.input_value("#mrt3Role") == "drums"
    assert not page.is_visible("#mrt3Open")
    assert all(url.startswith(LOCAL_SITE) and "/mrt3/" not in url for url in requests)
    assert not sockets and not errors, (sockets, errors)
    page.locator("aside").screenshot(path=OUT / "handoff.png")
    print("PASS local setup expanded with private preferences and devices idle", flush=True)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as driver:
        browser = driver.chromium.launch(channel="chrome", headless=True)
        try:
            check(browser.new_page(viewport={"width": 1300, "height": 850}))
        finally:
            browser.close()


if __name__ == "__main__":
    main()
