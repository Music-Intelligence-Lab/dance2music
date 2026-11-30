"""Opt-in four-sensor test through the live app's kit selector and Chrome chooser.

No fake Bluetooth adapter, camera access, or firmware changes. Selects only the
four explicitly named sensors and disconnects them on completion. Power only
the requested kit. Both kits advertise identical pair and side names.
"""
import argparse
import asyncio
import base64
import csv
import functools
import http.server
import io
import json
import threading
import zipfile
from pathlib import Path
from typing import Any

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
NAMES = {f'M5StickC-IMU-{pair}-{role}' for pair in ('00', '01') for role in ('L', 'R')}


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args: object) -> None:
        pass


async def run(args: argparse.Namespace) -> None:
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0),
        functools.partial(QuietHandler, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        async with async_playwright() as playwright:
            browser = await playwright.chromium.launch(channel='chrome', headless=False)
            try:
                page = await browser.new_page()
                await page.goto(f'http://127.0.0.1:{server.server_port}/web/live/')
                await page.bring_to_front()
                await page.wait_for_function("document.body.dataset.ready === 'true'")
                await page.get_by_label('Sensor kit', exact=True).select_option(args.kit)
                cdp = await page.context.new_cdp_session(page)
                await cdp.send('DeviceAccess.enable')
                prompt: dict[str, Any] = {}
                consumed_prompts: set[str] = set()

                def update_prompt(event: dict[str, Any]) -> None:
                    if event['id'] not in consumed_prompts:
                        prompt.update(event)
                cdp.on('DeviceAccess.deviceRequestPrompted', update_prompt)
                await page.evaluate('''async () => {
                    const { Watches } = await import('/web/live/watches.js');
                    const connect = Watches.prototype.connect;
                    window.hardwareSamples = [];
                    Watches.prototype.connect = function(...args) {
                        if (!window.hardwareWatches) {
                            const receive = this.onSample;
                            this.onSample = (sample, receipt) => {
                                hardwareSamples.push({...sample, receipt});
                                window.hardwareRecorder?.watchSample(sample, receipt);
                                receive(sample, receipt);
                            };
                        }
                        window.hardwareWatches = this;
                        return connect.apply(this, args);
                    };
                }''')
                selected: set[str] = set()
                for _ in range(4):
                    prompt.clear()
                    await page.click('#watchConnect')
                    for _ in range(120):
                        candidate = next((device for device in prompt.get('devices', [])
                            if device['name'] in NAMES - selected), None)
                        if candidate:
                            consumed_prompts.add(prompt['id'])
                            await cdp.send('DeviceAccess.selectPrompt',
                                {'id': prompt['id'], 'deviceId': candidate['id']})
                            selected.add(candidate['name'])
                            break
                        await asyncio.sleep(.25)
                    else:
                        if prompt.get('id'):
                            await cdp.send('DeviceAccess.cancelPrompt', {'id': prompt['id']})
                        raise AssertionError(
                            f'No remaining {args.kit} device found. Connected: {sorted(selected)}. '
                            'Check device power, Chrome Bluetooth permission and other apps.'
                        )
                    assert candidate is not None
                    await page.wait_for_function('''name => [...hardwareWatches.devices.values()].some(
                        device => device.name === name && hardwareWatches.status(device) === 'streaming')''',
                        arg=candidate['name'], timeout=20000)
                    print('CONNECTED', candidate['name'], flush=True)
                    await asyncio.sleep(.5)
                # Synthetic video/audio exercise the real recorder while every
                # sensor notification comes from the four physical watches.
                await page.evaluate('''async () => {
                    const { Recorder } = await import('/web/live/recorder.js');
                    window.hardwareRecorder = new Recorder();
                    const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 120;
                    const context = canvas.getContext('2d');
                    window.hardwarePainter = setInterval(() => {
                        context.fillStyle = '#234'; context.fillRect(0,0,160,120);
                        context.fillStyle = '#fff'; context.fillText('Watch hardware test', 10,60);
                    }, 33);
                    const video = document.createElement('video'); video.muted = true;
                    window.hardwareVideoStream = canvas.captureStream(30);
                    video.srcObject = hardwareVideoStream; await video.play();
                    window.hardwareAudio = new AudioContext(); await hardwareAudio.resume();
                    const destination = hardwareAudio.createMediaStreamDestination();
                    const oscillator = hardwareAudio.createOscillator(); oscillator.connect(destination); oscillator.start();
                    await hardwareRecorder.start({engine:{recordStream:()=>destination.stream}, video, overlay:canvas,
                        mirror:()=>false, label:()=>['Hardware test','','white'], audioOnly:false,
                        configuration:{source:{id:'hardware-test',type:'synthetic'},hands:{mode:'off'}}, watches:hardwareWatches});
                }''')
                await asyncio.sleep(3)
                await page.evaluate('''() => {
                    const device = [...hardwareWatches.devices.values()].find(d => d.device_id === 2);
                    hardwareWatches.disconnect(device.device.id);
                }''')
                await asyncio.sleep(.7)
                await page.evaluate('''async () => {
                    const device = [...hardwareWatches.devices.values()].find(d => d.device_id === 2);
                    await hardwareWatches.reconnect(device.device.id);
                }''')
                await asyncio.sleep(3)
                result = await page.evaluate('''async () => {
                    const saved = await hardwareRecorder.stop();
                    const bytes = await (await fetch(saved.url)).blob();
                    const encoded = await new Promise(resolve => {
                        const reader = new FileReader(); reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(bytes);
                    });
                    return {zip:encoded, report:[...hardwareWatches.devices.values()].map(device => {
                        const samples=hardwareSamples.filter(s=>s.device_id===device.device_id);
                        return {name:device.name, device_id:device.device_id, role:device.role, status:hardwareWatches.status(device),
                            error:device.error, rate_hz:hardwareWatches.rate(device), sample_count:samples.length, battery:device.battery,
                            sync_success:device.sync.every(s=>s.success),
                            mean_acceleration_g:samples.reduce((n,s)=>n+Math.hypot(s.ax,s.ay,s.az),0)/samples.length,
                            gyro_max:Math.max(...samples.flatMap(s=>[Math.abs(s.gx),Math.abs(s.gy),Math.abs(s.gz)]))};
                    })};
                }''')
                assert len(result['report']) == 4
                assert all(device['sample_count'] > 100 and device['sync_success'] and not device['error']
                           for device in result['report']), result['report']
                recording = base64.b64decode(result['zip'])
                with zipfile.ZipFile(io.BytesIO(recording)) as archive:
                    sensors = json.loads(archive.read('manifest.json'))['watches']
                    metadata = json.loads(archive.read('metadata.json'))
                    assert sensors['sensor_kit'] == metadata['sensor_kit'] == args.kit
                    devices = {d['device_id']: d for d in sensors['devices']}
                    assert all(devices[i]['sample_count'] > 0 for i in range(4))
                    assert len(devices[2]['connection_intervals']) == 2
                    assert len(devices[2]['time_sync']) == 2
                    rows = list(csv.DictReader(io.StringIO(archive.read('imu_data.csv').decode())))
                    assert len(rows) == sensors['sample_count']
                    for slot, device in devices.items():
                        samples = [r for r in rows if int(r['device_id']) == slot]
                        assert len(samples) == device['sample_count']
                        assert all(int(r['role']) == slot % 2 for r in samples)
                        has_gyro = any(
                            float(r[axis]) for r in samples for axis in ('gx', 'gy', 'gz')
                        )
                        assert has_gyro == (args.kit == 'm5sticks3'), (device['name'], has_gyro)
                args.output.mkdir(parents=True, exist_ok=True)
                (args.output / 'hardware.zip').write_bytes(recording)
                (args.output / 'report.json').write_text(json.dumps(result['report'], indent=2) + '\n')
                print(json.dumps(result['report'], indent=2), flush=True)
                await page.evaluate('''async () => {
                    for (const id of hardwareWatches.devices.keys()) hardwareWatches.disconnect(id);
                    clearInterval(hardwarePainter); hardwareVideoStream.getTracks().forEach(t=>t.stop());
                    await hardwareAudio.close();
                }''')
                assert await page.evaluate(
                    '[...hardwareWatches.devices.values()].every(d => !d.device.gatt.connected)'
                )
                print(f'PASS four physical {args.kit} devices, {len(rows)} CSV samples, '
                      'time sync, gyro and explicit reconnect. All released.', flush=True)
            finally:
                await browser.close()
    finally:
        server.shutdown()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--kit', choices=('watches', 'm5sticks3'), default='watches',
                        help='Power only this kit before running the test.')
    parser.add_argument('--output', type=Path, required=True, help='Directory for the hardware report and recording ZIP')
    asyncio.run(run(parser.parse_args()))
