from typing import Any

from dify_plugin import ToolProvider


class BitpontProvider(ToolProvider):
    def _validate_credentials(self, credentials: dict[str, Any]) -> None:
        """Public discovery uses no credentials."""
