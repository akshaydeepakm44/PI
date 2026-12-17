import os
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    PROJECT_NAME: str = "HI IN Property Directory"
    API_V1_PREFIX: str = "/api"
    APP_ENV: str = os.getenv("APP_ENV", "dev")  # dev | staging | production | test
    SECRET_KEY: str = os.getenv("SECRET_KEY", "hi_in_dev_only_secret_key_change_in_prod")
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", str(60 * 24)))

    # Database URLs
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./hi_in.db")
    TEST_DATABASE_URL: str = os.getenv("TEST_DATABASE_URL", "sqlite:///./test_hi_in.db")
    AUTO_CREATE_TABLES: bool = (
        os.getenv(
            "AUTO_CREATE_TABLES",
            "true" if os.getenv("DATABASE_URL", "sqlite:///./hi_in.db").startswith("sqlite") else "false",
        ).lower()
        in ("true", "1", "yes")
    )

    # Security, CORS, Proxy & Rate Limiting
    CORS_ALLOWED_ORIGINS: str = os.getenv("CORS_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    TRUSTED_PROXY_COUNT: int = int(os.getenv("TRUSTED_PROXY_COUNT", "0"))
    EXPOSE_API_DOCS: bool = os.getenv("EXPOSE_API_DOCS", "false").lower() in ("true", "1", "yes")
    RATE_LIMIT_DEFAULT: str = os.getenv("RATE_LIMIT_DEFAULT", "120/minute")
    RATE_LIMIT_AUTH: str = os.getenv("RATE_LIMIT_AUTH", "10/minute")
    RATE_LIMIT_UPLOADS: str = os.getenv("RATE_LIMIT_UPLOADS", "20/minute")
    RATE_LIMIT_LLM: str = os.getenv("RATE_LIMIT_LLM", "15/minute")
    RATE_LIMIT_SCRAPE: str = os.getenv("RATE_LIMIT_SCRAPE", "10/minute")
    RATE_LIMIT_GEO: str = os.getenv("RATE_LIMIT_GEO", "60/minute")
    LOGIN_FAILURE_LIMIT: int = int(os.getenv("LOGIN_FAILURE_LIMIT", "5"))
    LOGIN_FAILURE_WINDOW_SECONDS: int = int(os.getenv("LOGIN_FAILURE_WINDOW_SECONDS", "300"))
    LOGIN_ACCOUNT_FAILURE_LIMIT: int = int(os.getenv("LOGIN_ACCOUNT_FAILURE_LIMIT", "20"))
    LOGIN_ACCOUNT_FAILURE_WINDOW_SECONDS: int = int(os.getenv("LOGIN_ACCOUNT_FAILURE_WINDOW_SECONDS", "3600"))
    LLM_DAILY_BUDGET_GLOBAL: int = int(os.getenv("LLM_DAILY_BUDGET_GLOBAL", "500"))
    LLM_DAILY_PER_IP: int = int(os.getenv("LLM_DAILY_PER_IP", "20"))
    LLM_DAILY_PER_USER: int = int(os.getenv("LLM_DAILY_PER_USER", "100"))
    UPLOAD_USER_QUOTA_MB: int = int(os.getenv("UPLOAD_USER_QUOTA_MB", "100"))

    # Redis queue / cache
    REDIS_URL: str = os.getenv("REDIS_URL", "redis://localhost:6379/0")

    # Seed / Demo flag — strictly opt-in, never auto-seeded
    DEMO_MODE: bool = os.getenv("DEMO_MODE", "false").lower() in ("true", "1", "yes")

    # Upload & Backup folders
    UPLOAD_DIR: str = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "uploads")
    BACKUP_DIR: str = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "backups")

    # Object Storage Adapter (local | s3)
    STORAGE_BACKEND: str = os.getenv("STORAGE_BACKEND", "local")
    S3_ENDPOINT_URL: str = os.getenv("S3_ENDPOINT_URL", "")
    S3_BUCKET: str = os.getenv("S3_BUCKET", "hi-in-uploads")
    S3_ACCESS_KEY: str = os.getenv("S3_ACCESS_KEY", "")
    S3_SECRET_KEY: str = os.getenv("S3_SECRET_KEY", "")
    S3_REGION: str = os.getenv("S3_REGION", "us-east-1")

    # Optional Error Tracking (no-op when unset)
    SENTRY_DSN: str = os.getenv("SENTRY_DSN", "")

    # DeepSeek LLM Provider Configuration
    DEEPSEEK_API_KEY: str = os.getenv("DEEPSEEK_API_KEY", "")
    DEEPSEEK_BASE_URL: str = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com")
    DEEPSEEK_MODEL_FAST: str = os.getenv("DEEPSEEK_MODEL_FAST", "deepseek-flash")
    DEEPSEEK_MODEL_DEEP: str = os.getenv("DEEPSEEK_MODEL_DEEP", "deepseek-v4-pro")
    DEEPSEEK_TIMEOUT_SECONDS: float = float(os.getenv("DEEPSEEK_TIMEOUT_SECONDS", "30.0"))
    DEEPSEEK_MAX_RETRIES: int = int(os.getenv("DEEPSEEK_MAX_RETRIES", "3"))
    DEEPSEEK_ENABLE_THINKING_FOR_AGENT: bool = os.getenv("DEEPSEEK_ENABLE_THINKING_FOR_AGENT", "true").lower() in ("true", "1", "yes")
    DEEPSEEK_TEMPERATURE: float = float(os.getenv("DEEPSEEK_TEMPERATURE", "0.1"))
    DEEPSEEK_MAX_TOKENS: int = int(os.getenv("DEEPSEEK_MAX_TOKENS", "3500"))
    DEEPSEEK_DAILY_USER_QUOTA: int = int(os.getenv("DEEPSEEK_DAILY_USER_QUOTA", "50"))
    ENABLE_DEEPSEEK_SERVER_TOOLS: bool = os.getenv("ENABLE_DEEPSEEK_SERVER_TOOLS", "false").lower() in ("true", "1", "yes")
    PRIVATE_DOCS_TO_LLM: bool = os.getenv("PRIVATE_DOCS_TO_LLM", "false").lower() in ("true", "1", "yes")
    AI_PROMPT_VERSION: str = "v5.0.0-deepseek-agent"

    # Guardrails
    SIMILARITY_THRESHOLD: float = float(os.getenv("SIMILARITY_THRESHOLD", "0.85"))
    VIRUS_SCAN_CMD: str = os.getenv("VIRUS_SCAN_CMD", "")

    # Property Analysis (Web Search & Extraction)
    PROPERTY_ANALYSIS_MODE: str = os.getenv("PROPERTY_ANALYSIS_MODE", "live")  # live | demo | off
    SEARXNG_URL: str = os.getenv("SEARXNG_URL", "")
    GOOGLE_CLIENT_ID: str = os.getenv("GOOGLE_CLIENT_ID", "")
    RENDER_JS_PAGES: bool = os.getenv("RENDER_JS_PAGES", "false").lower() in ("true", "1", "yes")
    CRAWL4AI_URL: str = os.getenv("CRAWL4AI_URL", "")
    ALLOW_USER_PAGE_SUBMIT: bool = os.getenv("ALLOW_USER_PAGE_SUBMIT", "false").lower() in ("true", "1", "yes")
    AUTOCOMPLETE_GEOCODE_URL: str = os.getenv("AUTOCOMPLETE_GEOCODE_URL", "https://photon.komoot.io/api")
    SEARCH_MAX_QUERIES: int = int(os.getenv("SEARCH_MAX_QUERIES", "8"))
    FETCH_MAX_PAGES: int = int(os.getenv("FETCH_MAX_PAGES", "12"))
    AGENT_MAX_SEARCHES_PER_JOB: int = int(os.getenv("AGENT_MAX_SEARCHES_PER_JOB", "12"))
    AGENT_MAX_FETCHES_PER_JOB: int = int(os.getenv("AGENT_MAX_FETCHES_PER_JOB", "15"))
    RELEVANCE_FUZZY_THRESHOLD: float = float(os.getenv("RELEVANCE_FUZZY_THRESHOLD", "0.6"))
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


settings = Settings()

os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
os.makedirs(os.path.join(settings.UPLOAD_DIR, "photos"), exist_ok=True)
os.makedirs(os.path.join(settings.UPLOAD_DIR, "documents"), exist_ok=True)
os.makedirs(settings.BACKUP_DIR, exist_ok=True)
