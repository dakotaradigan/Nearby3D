"""Standalone configuration. Provider keys stay on the server."""
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
import os
import secrets

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class Settings:
    environment: str = "development"
    data_dir: Path = ROOT / "data"
    google_maps_api_key: str = ""
    meshy_api_key: str = ""
    typesafe_api_key: str = ""
    typesafe_model: str = "jev-latest"
    typesafe_base_url: str = "https://api.typesafe.ai"
    clay_daily_limit: int = 0
    clay_cache_dir: str = ""
    session_hash_secret: str = field(default_factory=lambda: secrets.token_hex(32))
    trust_proxy_headers: bool = False
    client_ip_header: str = "x-forwarded-for"


@lru_cache
def get_settings() -> Settings:
    load_dotenv(ROOT / ".env")
    return Settings(
        environment=os.getenv("ENVIRONMENT", "development"),
        data_dir=Path(os.getenv("DATA_DIR", str(ROOT / "data"))),
        google_maps_api_key=os.getenv("GOOGLE_MAPS_API_KEY") or os.getenv("GOOG_MAPS", ""),
        meshy_api_key=os.getenv("MESHY_API_KEY", ""),
        typesafe_api_key=os.getenv("TYPESAFE_API_KEY", ""),
        typesafe_model=os.getenv("TYPESAFE_MODEL", "jev-latest"),
        typesafe_base_url=os.getenv("TYPESAFE_BASE_URL", "https://api.typesafe.ai"),
        clay_daily_limit=max(0, int(os.getenv("CLAY_DAILY_LIMIT", "0"))),
        clay_cache_dir=os.getenv("CLAY_CACHE_DIR", ""),
        session_hash_secret=os.getenv("SESSION_HASH_SECRET") or secrets.token_hex(32),
        trust_proxy_headers=os.getenv("TRUST_PROXY_HEADERS", "false").lower() == "true",
        client_ip_header=os.getenv("CLIENT_IP_HEADER", "x-forwarded-for").lower(),
    )
