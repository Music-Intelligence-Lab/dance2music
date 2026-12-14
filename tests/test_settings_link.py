import unittest
from urllib.parse import parse_qs, urlsplit

from web.settings_link import PUBLIC_LIVE_URL, SCHEMA, parse_settings, settings_url


class LiveSettingsLinkTests(unittest.TestCase):
    def test_snapshot_round_trip(self) -> None:
        settings = {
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
            "sync": "-200",
            "hands": "near",
            "energy": "0.5",
            "preset": "rhythm",
        }
        self.assertEqual(set(settings), set(SCHEMA))
        link = settings_url("http://localhost:8000/live/?phone=1", settings, public=True)
        self.assertTrue(link.startswith(PUBLIC_LIVE_URL + "?"))
        self.assertIn("drums=hits%2Bbounce", link)
        self.assertEqual(parse_settings(link), settings)
        self.assertEqual(settings_url(link, parse_settings(link)), link)

    def test_partial_and_invalid_values(self) -> None:
        self.assertEqual(parse_settings("?sphere=off"), {"sphere": "off"})
        self.assertEqual(
            parse_settings(
                "?scene=floor-piano&timbre=glass&timbre=unknown&mirror=1&sync=203"
                "&energy=.5&drums=hits+bounce&preset=my-custom&hands=far&hands=near&cam=private"
            ),
            {"scene": "floor-piano", "timbre": "glass", "hands": "near"},
        )

    def test_slider_limits_and_increments(self) -> None:
        for value in ("-205", "201", "1", "0x5", "5e1", "5.", "NaN", "", "Infinity"):
            with self.subTest(sync=value):
                self.assertEqual(parse_settings(f"?sync={value}"), {})
        for value in ("0", "12.5", "3.25", "three"):
            with self.subTest(energy=value):
                self.assertEqual(parse_settings(f"?energy={value}"), {})
        self.assertEqual(parse_settings("?sync=200&energy=12.00"), {"sync": "200", "energy": "12"})
        self.assertEqual(parse_settings("?sync=-0&energy=0.50"), {"sync": "0", "energy": "0.5"})

    def test_replacing_settings_keeps_page_context_and_forgets_stale_values(self) -> None:
        page = "http://localhost:8000/live/index.html?phone=1&tag=a&tag=b&preset=rhythm#controls"
        local = urlsplit(settings_url(page, {"sphere": "fire"}))
        self.assertEqual(local.path, "/live/index.html")
        self.assertEqual(local.fragment, "controls")
        self.assertEqual(
            parse_qs(local.query), {"phone": ["1"], "tag": ["a", "b"], "sphere": ["fire"]}
        )

    def test_public_copy_omits_device_information_and_custom_mappings(self) -> None:
        page = "http://localhost:8000/live/?file=private&cameraId=123&phone#local"
        settings = {"sphere": "light", "preset": "my saved map", "midiPort": "device"}
        self.assertEqual(
            settings_url(page, settings, public=True), PUBLIC_LIVE_URL + "?phone=1&sphere=light"
        )


if __name__ == "__main__":
    unittest.main()
