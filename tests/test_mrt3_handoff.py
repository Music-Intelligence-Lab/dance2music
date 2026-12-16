"""The public Live snapshot and the Mac app share a narrow, canonical URL contract."""

import unittest
from urllib.parse import urlsplit

from web.settings_link import (
    LOCAL_LIVE_URL,
    MRT3_HANDOFF,
    SCHEMA,
    SLIDER_TOKENS,
    handoff_destination,
    handoff_url,
    parse_settings,
)


class HandoffTests(unittest.TestCase):
    def test_every_schema_token_round_trips(self) -> None:
        snapshot: dict[str, str] = {}
        for key, rule in SCHEMA.items():
            values = SLIDER_TOKENS[key] if "range" in rule else rule["values"]
            for value in sorted(values):
                snapshot[key] = value
                destination = handoff_destination(handoff_url(snapshot))
                self.assertEqual(parse_settings(destination), snapshot)
                self.assertEqual(destination.split("?")[0], LOCAL_LIVE_URL)
                self.assertEqual(urlsplit(destination).fragment, "mrt3")
        self.assertEqual(len(snapshot), 14)

    def test_linked_scene_survives_edits_but_can_be_replaced(self) -> None:
        settings = {"scene": "none", "sync": "-15", "drums": "hits+bounce"}
        self.assertEqual(
            handoff_url(settings, pending_magenta=True),
            MRT3_HANDOFF + "scene=magenta&drums=hits%2Bbounce&sync=-15",
        )
        for scene in ("models", "none"):
            settings["scene"] = scene
            self.assertEqual(parse_settings(handoff_url(settings)), settings)

    def test_private_values_are_excluded(self) -> None:
        private = {
            "phone": "1",
            "source": "file",
            "file": "clip.mp4",
            "cam": "device",
            "preset": "my map",
            "style": "my lyrics",
            "mrt3": "on",
            "record": "true",
            "daw": "device",
            "url": "https://example.com",
        }
        self.assertEqual(handoff_url({**private, "mirror": "on"}), MRT3_HANDOFF + "mirror=on")
        with self.assertRaises(ValueError):
            handoff_url(private)

    def test_reject_entire_link_on_any_invalid_component(self) -> None:
        valid = MRT3_HANDOFF + "scene=magenta"
        for link in [
            "",
            MRT3_HANDOFF,
            " " + valid,
            valid + "\n",
            valid + "#",
            valid + "#start",
            valid.replace("mrt3", "mrt3:5092"),
            valid.replace("mrt3", "user@mrt3"),
            valid.replace("mrt3", "other"),
            valid.replace("live/", "live/../live/"),
            valid.replace("dance2music", "https"),
            valid + "&" + "x" * 1024,
            *(
                valid + "&" + extra
                for extra in (
                    "",
                    "timbre",
                    "new=1",
                    "scene=none",
                    "timbre=",
                    "timbre=%67lass",
                    "drums=hits+bounce",
                    "drums=hits%2bbounce",
                    "sync=3",
                    "energy=0.50",
                    "mirror=off%00",
                    "hands=near%",
                    "style=🎵",
                    "preset=custom",
                    "redirect=http://example.com",
                    "start=1",
                    "phone=1",
                )
            ),
        ]:
            with self.subTest(link=link), self.assertRaises(ValueError):
                handoff_destination(link)
