"""Inherit this mixin before IStrategy or merge the callback into your strategy.
Use only for live or dry-run display. No signals or orders are generated.
"""
import logging
from datetime import timedelta

import requests


class BitpontReference:
    remote_data = None

    def bot_loop_start(self, current_time, **kwargs):
        if self.config["runmode"].value not in ("live", "dry_run"):
            return
        if current_time < getattr(self, "next_fetch", current_time):
            return
        self.next_fetch = current_time + timedelta(minutes=1)
        self.remote_data = None
        try:
            url = "https://www.bitpont.com/api/v1/read/options.funding"
            response = requests.get(url, timeout=3)
            response.raise_for_status()
            payload = response.json()
        except requests.RequestException:
            logging.warning("Could not refresh the USDC reference price")
            return
        data = payload.get("data") if isinstance(payload, dict) else None
        if isinstance(data, dict) and data.get("state") == "available" and data.get("token") == "USDC":
            self.remote_data = data.get("referencePriceUSD")
