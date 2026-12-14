"""Reference codec for portable Dance2Music Live settings, independent of browser storage."""

import json
import re
from collections.abc import Mapping
from pathlib import Path
from typing import TypedDict
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

PUBLIC_LIVE_URL = "https://musicintelligencelab.com/dance2music/live/"


class SettingRule(TypedDict, total=False):
    store: str
    values: list[str] | dict[str, str | bool]
    range: list[float]


SCHEMA: dict[str, SettingRule] = json.loads(
    Path(__file__).with_name("live").joinpath("settings-link.json").read_text(encoding="utf-8")
)


def _slider_tokens(rule: SettingRule) -> set[str]:
    low, high, step = rule["range"]
    return {f"{low + i * step:g}" for i in range(round((high - low) / step) + 1)}


SLIDER_TOKENS = {key: _slider_tokens(rule) for key, rule in SCHEMA.items() if "range" in rule}


def _token(key: str, value: str) -> str | None:
    rule = SCHEMA.get(key)
    if rule is None:
        return None
    if "values" in rule:
        return value if value in rule["values"] else None
    if not re.fullmatch(r"-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?", value):
        return None
    if "." in value:
        value = value.rstrip("0").rstrip(".")
    if value == "-0":
        value = "0"
    return value if value in SLIDER_TOKENS[key] else None


def parse_settings(url: str) -> dict[str, str]:
    """Return valid wire values only. A later valid duplicate supersedes an earlier value."""
    result = {}
    for key, value in parse_qsl(urlsplit(url).query):
        token = _token(key, value)
        if token is not None:
            result[key] = token
    return result


def settings_url(page_url: str, settings: Mapping[str, str], *, public: bool = False) -> str:
    """Replace settings in an address. A public copy retains the phone layout when enabled."""
    page = urlsplit(PUBLIC_LIVE_URL if public else page_url)
    existing = parse_qsl(urlsplit(page_url).query, keep_blank_values=True)
    if public:
        query = [("phone", "1")] if any(key == "phone" for key, _ in existing) else []
    else:
        query = [(k, v) for k, v in existing if k not in SCHEMA]
    for key in SCHEMA:
        if key in settings and (token := _token(key, settings[key])) is not None:
            query.append((key, token))
    return urlunsplit(page._replace(query=urlencode(query)))
