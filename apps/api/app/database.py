from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import declarative_base, sessionmaker
from app.config import settings

is_sqlite = settings.DATABASE_URL.startswith("sqlite")
connect_args = {"check_same_thread": False, "timeout": 30.0} if is_sqlite else {}

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args,
    pool_pre_ping=not is_sqlite,
    echo=False
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def ensure_property_columns(target_engine=None):
    """Idempotently add optimistic-locking & published-snapshot columns if missing on existing DBs."""
    eng = target_engine or engine
    try:
        with eng.begin() as conn:
            if str(eng.url).startswith("sqlite"):
                rows = conn.execute(text("PRAGMA table_info(properties)")).fetchall()
                if rows:
                    cols = {r[1] for r in rows}
                    if "version" not in cols:
                        conn.execute(text("ALTER TABLE properties ADD COLUMN version INTEGER NOT NULL DEFAULT 1"))
                    if "has_unpublished_changes" not in cols:
                        conn.execute(text("ALTER TABLE properties ADD COLUMN has_unpublished_changes BOOLEAN NOT NULL DEFAULT 0"))
                    if "published_snapshot" not in cols:
                        conn.execute(text("ALTER TABLE properties ADD COLUMN published_snapshot JSON"))
                    if "form_schema_version" not in cols:
                        conn.execute(text("ALTER TABLE properties ADD COLUMN form_schema_version INTEGER"))
                u_rows = conn.execute(text("PRAGMA table_info(users)")).fetchall()
                if u_rows:
                    u_cols = {r[1] for r in u_rows}
                    if "phone" not in u_cols:
                        conn.execute(text("ALTER TABLE users ADD COLUMN phone VARCHAR(50)"))
                    if "builder_status" not in u_cols:
                        conn.execute(text("ALTER TABLE users ADD COLUMN builder_status VARCHAR(50)"))
                    if "email_verified" not in u_cols:
                        conn.execute(text("ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT 1"))
                    if "must_change_password" not in u_cols:
                        conn.execute(text("ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT 0"))
                    if "auth_provider" not in u_cols:
                        conn.execute(text("ALTER TABLE users ADD COLUMN auth_provider VARCHAR(30) NOT NULL DEFAULT 'local'"))
                    if "google_sub" not in u_cols:
                        conn.execute(text("ALTER TABLE users ADD COLUMN google_sub VARCHAR(255)"))
            else:
                conn.execute(text("ALTER TABLE properties ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1"))
                conn.execute(text("ALTER TABLE properties ADD COLUMN IF NOT EXISTS has_unpublished_changes BOOLEAN NOT NULL DEFAULT FALSE"))
                conn.execute(text("ALTER TABLE properties ADD COLUMN IF NOT EXISTS published_snapshot JSONB"))
                conn.execute(text("ALTER TABLE properties ADD COLUMN IF NOT EXISTS form_schema_version INTEGER"))
                conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(50)"))
                conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS builder_status VARCHAR(50)"))
                conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT TRUE"))
                conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE"))
                conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(30) NOT NULL DEFAULT 'local'"))
                conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub VARCHAR(255)"))
    except Exception:
        pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@event.listens_for(Base.metadata, "after_create")
def _on_after_create(target, connection, **kw):
    try:
        if connection.dialect.name == "sqlite":
            rows = connection.execute(text("PRAGMA table_info(properties)")).fetchall()
            if rows:
                cols = {r[1] for r in rows}
                if "version" not in cols:
                    connection.execute(text("ALTER TABLE properties ADD COLUMN version INTEGER NOT NULL DEFAULT 1"))
                if "has_unpublished_changes" not in cols:
                    connection.execute(text("ALTER TABLE properties ADD COLUMN has_unpublished_changes BOOLEAN NOT NULL DEFAULT 0"))
                if "published_snapshot" not in cols:
                    connection.execute(text("ALTER TABLE properties ADD COLUMN published_snapshot JSON"))
                if "form_schema_version" not in cols:
                    connection.execute(text("ALTER TABLE properties ADD COLUMN form_schema_version INTEGER"))
            u_rows = connection.execute(text("PRAGMA table_info(users)")).fetchall()
            if u_rows:
                u_cols = {r[1] for r in u_rows}
                if "phone" not in u_cols:
                    connection.execute(text("ALTER TABLE users ADD COLUMN phone VARCHAR(50)"))
                if "builder_status" not in u_cols:
                    connection.execute(text("ALTER TABLE users ADD COLUMN builder_status VARCHAR(50)"))
                if "email_verified" not in u_cols:
                    connection.execute(text("ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT 1"))
                if "must_change_password" not in u_cols:
                    connection.execute(text("ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT 0"))
                if "auth_provider" not in u_cols:
                    connection.execute(text("ALTER TABLE users ADD COLUMN auth_provider VARCHAR(30) NOT NULL DEFAULT 'local'"))
                if "google_sub" not in u_cols:
                    connection.execute(text("ALTER TABLE users ADD COLUMN google_sub VARCHAR(255)"))
    except Exception:
        pass
