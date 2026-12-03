import os
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    PROJECT_NAME: str = "HI IN Property Directory"
    API_V1_PREFIX: str = "/api"
    APP_ENV: str = os.getenv("APP_ENV", "dev")  # dev | staging | production | test
    SECRET_KEY: str = os.getenv("SECRET_KEY", "hi_in_dev_only_secret_key_change_in_prod")
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7

    # Database URLs
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./hi_in.db")
    TEST_DATABASE_URL: str = os.getenv("TEST_DATABASE_URL", "sqlite:///./test_hi_in.db")

    # Redis queue / cache
    REDIS_URL: str = os.getenv("REDIS_URL", "redis://localhost:6379/0")

    # Seed / Demo flag — strictly opt-in, never auto-seeded
    DEMO_MODE: bool = os.getenv("DEMO_MODE", "false").lower() in ("true", "1", "yes")

    # Upload & Backup folders
    UPLOAD_DIR: str = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "uploads")
    BACKUP_DIR: str = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "backups")

    # AI Provider Configuration
    AI_PROVIDER: str = os.getenv("AI_PROVIDER", "openai_compatible")
    AI_BASE_URL: str = os.getenv("AI_BASE_URL", "")
    AI_MODEL: str = os.getenv("AI_MODEL", "current-model")
    AI_API_KEY: str = os.getenv("AI_API_KEY", "")
    AI_TIMEOUT_SECONDS: float = float(os.getenv("AI_TIMEOUT_SECONDS", "30.0"))
    AI_MAX_TOKENS: int = int(os.getenv("AI_MAX_TOKENS", "3500"))
    AI_PROMPT_VERSION: str = "v4.0.0-real-evidence"

    # Guardrails
    SIMILARITY_THRESHOLD: float = float(os.getenv("SIMILARITY_THRESHOLD", "0.85"))
    VIRUS_SCAN_CMD: str = os.getenv("VIRUS_SCAN_CMD", "")

    # Property Analysis (Web Search, Extraction & Vision)
    PROPERTY_ANALYSIS_MODE: str = os.getenv("PROPERTY_ANALYSIS_MODE", "live")  # live | demo | off
    SEARXNG_URL: str = os.getenv("SEARXNG_URL", "")
    LLM_TEXT_BASE_URL: str = os.getenv("LLM_TEXT_BASE_URL", os.getenv("AI_BASE_URL", ""))
    LLM_TEXT_MODEL: str = os.getenv("LLM_TEXT_MODEL", os.getenv("AI_MODEL", ""))
    LLM_TEXT_API_KEY: str = os.getenv("LLM_TEXT_API_KEY", os.getenv("AI_API_KEY", ""))
    LLM_VISION_BASE_URL: str = os.getenv("LLM_VISION_BASE_URL", "")
    LLM_VISION_MODEL: str = os.getenv("LLM_VISION_MODEL", "")
    LLM_VISION_API_KEY: str = os.getenv("LLM_VISION_API_KEY", "")
    EMBEDDING_MODEL: str = os.getenv("EMBEDDING_MODEL", "")
    RERANKER_MODEL: str = os.getenv("RERANKER_MODEL", "")
    RENDER_JS_PAGES: bool = os.getenv("RENDER_JS_PAGES", "false").lower() in ("true", "1", "yes")
    CRAWL4AI_URL: str = os.getenv("CRAWL4AI_URL", "")
    ALLOW_USER_PAGE_SUBMIT: bool = os.getenv("ALLOW_USER_PAGE_SUBMIT", "false").lower() in ("true", "1", "yes")
    AUTOCOMPLETE_GEOCODE_URL: str = os.getenv("AUTOCOMPLETE_GEOCODE_URL", "https://photon.komoot.io/api")
    SEARCH_MAX_QUERIES: int = int(os.getenv("SEARCH_MAX_QUERIES", "8"))
    FETCH_MAX_PAGES: int = int(os.getenv("FETCH_MAX_PAGES", "12"))
    FETCH_USER_AGENT: str = os.getenv("FETCH_USER_AGENT", "HI-IN-PropertyAnalysis/1.0 (+https://example.invalid/bot)")

    ROOT_ENV_PATH: str = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), ".env")
    BACKEND_ENV_PATH: str = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env")

    model_config = SettingsConfigDict(
        env_file=[
            os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), ".env"),
            os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env")
        ],
        case_sensitive=True,
        extra="ignore"
    )

    def model_post_init(self, __context) -> None:
        if not self.LLM_TEXT_BASE_URL and self.AI_BASE_URL:
            self.LLM_TEXT_BASE_URL = self.AI_BASE_URL
        if not self.LLM_TEXT_MODEL and self.AI_MODEL:
            self.LLM_TEXT_MODEL = self.AI_MODEL
        if not self.LLM_TEXT_API_KEY and self.AI_API_KEY:
            self.LLM_TEXT_API_KEY = self.AI_API_KEY


settings = Settings()

os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
os.makedirs(os.path.join(settings.UPLOAD_DIR, "photos"), exist_ok=True)
os.makedirs(os.path.join(settings.UPLOAD_DIR, "documents"), exist_ok=True)
os.makedirs(settings.BACKUP_DIR, exist_ok=True)
