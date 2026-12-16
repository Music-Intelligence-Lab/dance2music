// Never probe localhost from the public website. iPad desktop mode is touch MacIntel.
export function mobileDevice(nav = navigator) {
  return !!nav.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent || '') ||
    ((nav.platform === 'MacIntel' || /Macintosh/.test(nav.userAgent || '')) && nav.maxTouchPoints > 1);
}

export function localDesktop(nav = navigator, loc = location) {
  return !mobileDevice(nav) && loc.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(loc.hostname);
}

export function availableScene(mode, available) {
  return mode === 'magenta' && !available ? 'none' : mode;
}

export async function availability(nav = navigator, loc = location, request = fetch) {
  const mobile = mobileDevice(nav), local = localDesktop(nav, loc);
  if (!local) return {mobile, local, available: false};
  try {
    const response = await request('/magenta/status', {headers: {'X-D2M-Local': '1'}, signal: AbortSignal.timeout(30000)});
    const status = response.ok ? await response.json() : {};
    return {mobile, local, available: status.ready === true, message: status.message};
  } catch { return {mobile, local, available: false}; }
}

const $ = id => document.getElementById(id);

async function showDownloads(mac, request = fetch) {
  try {
    const response = await request(new URL('./app-release.json', import.meta.url), {mode: 'same-origin'});
    if (!response.ok) return;
    const {schema, release} = await response.json();
    if (schema !== 1 || !release) return;
    const {version, url, sha256, bytes, mrt3Handoff} = release;
    if (typeof version !== 'string' || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version)
        || url !== `https://github.com/Music-Intelligence-Lab/dance2music/releases/download/mac-v${version}/Dance2Music-${version}-arm64.dmg`
        || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)
        || !Number.isInteger(bytes) || bytes <= 0 || bytes >= 2 ** 31) return;
    const [major, minor] = version.split('.').map(Number);
    const compatible = mrt3Handoff === true && (major > 0 || minor >= 2);
    $('magentaDownload').href = url;
    $('magentaDownload').hidden = false;
    $('magentaInstallStatus').textContent = compatible
      ? `Dance2Music ${version} includes Google Magenta and MRT3.`
      : `Dance2Music ${version} supports Google Magenta (MRT2) only.`;
    if (mac && compatible) {
      $('mrt3Download').href = url;
      $('mrt3Download').hidden = false;
      $('mrt3Version').textContent = `Dance2Music ${version} · Quit an older copy before replacing it in Applications.`;
    }
  } catch { /* The installed app can still open if the release record is unavailable. */ }
}

export function initAppHandoff({local, mobile}, handoffURL) {
  if (local) {
    $('mrt3Local').hidden = false;
    if (location.hash === '#mrt3') {
      $('soundSettings').open = $('mrt3Controls').open = true;
      requestAnimationFrame(() => $('mrt3Controls').scrollIntoView({block: 'start'}));
    }
    return;
  }

  const mac = !mobile && /^Mac/.test(navigator.platform) && /Macintosh|Mac OS X/.test(navigator.userAgent);
  $('mrt3Controls').hidden = $('mrt3Website').hidden = false;
  $('mrt3State').textContent = 'Mac app';
  $('mrt3Unsupported').hidden = mac;
  if (!mobile) void showDownloads(mac);
  if (!mac) return;
  $('mrt3Mac').hidden = false;
  const open = $('mrt3Open');
  open.href = handoffURL();
  open.onclick = event => {
    if (open.hasAttribute('aria-disabled')) {
      event.preventDefault();
      return;
    }
    // Capture even a slider edit still waiting for its address-bar debounce.
    // Stay in the user gesture so the browser can ask to open the app.
    open.href = handoffURL();
    open.setAttribute('aria-disabled', 'true');
    setTimeout(() => open.removeAttribute('aria-disabled'), 1500);
    $('mrt3LaunchStatus').textContent = 'Allow your browser to open Dance2Music. In local Chrome, choose Start and Enable accompaniment.';
    $('mrt3Help').open = true;
    $('mrt3Download').textContent = 'Update Dance2Music';
  };
}
