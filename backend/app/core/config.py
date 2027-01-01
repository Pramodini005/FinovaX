"""Application configuration using Pydantic Settings.

All environment variables are loaded from .env (or .env.example if .env missing).
The settings object is imported throughout the codebase.
"""

import os
from pathlib import Path
from typing import List

from pydantic import PostgresDsn, Field, validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Basic app info
    app_name: str = "FinovaX"
    app_version: str = "0.1.0"
    log_level: str = "INFO"

    # Database configuration (PostgreSQL / SQLite fallback)
    database_url_env: str | None = Field(default=None, alias="DATABASE_URL")
    use_sqlite: bool = Field(default=False, alias="USE_SQLITE")
    postgres_user: str = Field(default="test_user", alias="POSTGRES_USER")
    postgres_password: str = Field(default="test_pass", alias="POSTGRES_PASSWORD")
    postgres_host: str = Field(default="localhost", alias="POSTGRES_HOST")
    postgres_port: int = Field(default=5432, alias="POSTGRES_PORT")
    postgres_db: str = Field(default="test_db", alias="POSTGRES_DB")

    @property
    def database_url(self) -> str:
        return (
            f"postgresql+asyncpg://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    @property
    def sqlite_url(self) -> str:
        return "sqlite+aiosqlite:///./finnovax.db"

    def effective_database_config(self) -> tuple[str, dict]:
        """Resolve the runtime SQLAlchemy async URL and connect_args.

        Uses configured PostgreSQL (`DATABASE_URL` or non-local `POSTGRES_HOST`)
        with `asyncpg`-compatible scheme/SSL normalization, and falls back to
        local SQLite when `USE_SQLITE=true`, no Postgres URL is configured, or
        a `localhost` Postgres target is not reachable locally.
        """
        import socket
        from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

        sqlite_args = {"check_same_thread": False, "timeout": 60}
        if self.use_sqlite:
            return self.sqlite_url, sqlite_args

        raw_url = (self.database_url_env or "").strip()
        if not raw_url:
            if self.postgres_host not in {"", "localhost", "127.0.0.1", "::1"}:
                raw_url = self.database_url
            else:
                return self.sqlite_url, sqlite_args

        if raw_url.startswith("sqlite"):
            return raw_url, sqlite_args

        if raw_url.startswith("postgres://"):
            raw_url = "postgresql+asyncpg://" + raw_url[len("postgres://") :]
        elif raw_url.startswith("postgresql://"):
            raw_url = "postgresql+asyncpg://" + raw_url[len("postgresql://") :]

        parsed = urlparse(raw_url)
        host = (parsed.hostname or "").lower()
        port = parsed.port or 5432

        # When local .env points to localhost Postgres without Postgres running,
        # keep local dev/tests working seamlessly on SQLite.
        if host in {"localhost", "127.0.0.1", "::1"}:
            try:
                with socket.create_connection((host, port), timeout=0.4):
                    pass
            except OSError:
                return self.sqlite_url, sqlite_args

        query_pairs = parse_qsl(parsed.query, keep_blank_values=True)
        query_map = {k.lower(): v for k, v in query_pairs}
        sslmode = query_map.get("sslmode", "").lower()
        ssl_param = query_map.get("ssl", "").lower()

        # asyncpg does not accept libpq query params like sslmode/channel_binding in the DSN
        stripped_keys = {"sslmode", "ssl", "channel_binding", "target_session_attrs"}
        filtered_query = [(k, v) for k, v in query_pairs if k.lower() not in stripped_keys]
        normalized_url = urlunparse(parsed._replace(query=urlencode(filtered_query)))

        connect_args: dict = {}
        is_cloud_pg = host.endswith(
            (".render.com", ".neon.tech", ".supabase.co", ".supabase.com", ".aws.neon.tech")
        )
        if sslmode in {"require", "verify-ca", "verify-full", "prefer"} or ssl_param == "true" or (
            is_cloud_pg and sslmode != "disable"
        ):
            connect_args["ssl"] = "require"

        return normalized_url, connect_args

    # ChromaDB configuration
    chromadb_host: str = Field(default="localhost", alias="CHROMADB_HOST")
    chromadb_port: int = Field(default=8000, alias="CHROMADB_PORT")
    chromadb_collection: str = Field(default="finnovax_documents", alias="CHROMADB_COLLECTION")

    # Embedding model
    embedding_model: str = Field(default="sentence-transformers/all-MiniLM-L6-v2", alias="EMBEDDING_MODEL")

    # LLM configuration
    llm_provider: str = Field(default="google", alias="LLM_PROVIDER")
    llm_model: str = Field(default="gemini-2.5-flash", alias="LLM_MODEL")
    google_api_key: str = Field(default="test_key", alias="GOOGLE_API_KEY")

    # RAG parameters
    rag_top_k: int = Field(default=8, alias="RAG_TOP_K")
    rag_similarity_threshold: float = Field(default=0.25, alias="RAG_SIMILARITY_THRESHOLD")
    chunk_size: int = Field(default=800, alias="CHUNK_SIZE")  # characters
    chunk_overlap: int = Field(default=200, alias="CHUNK_OVERLAP")

    # File upload limits
    max_upload_size_mb: int = Field(default=30, alias="MAX_UPLOAD_SIZE_MB")
    allowed_extensions: str = Field(default="pdf,docx,xlsx,csv,txt", alias="ALLOWED_EXTENSIONS")

    # CORS settings (comma‑separated origins)
    cors_origins: str = Field(default="*", alias="CORS_ORIGINS")

    # Debug mode
    debug: bool = Field(default=False, alias="DEBUG")

    # JWT Authentication (7-day default session so users are not logged out frequently)
    jwt_secret_key: str = Field(default="test_jwt_secret", alias="JWT_SECRET_KEY")
    jwt_algorithm: str = Field(default="HS256", alias="JWT_ALGORITHM")
    jwt_access_token_expire_minutes: int = Field(default=10080, alias="JWT_ACCESS_TOKEN_EXPIRE_MINUTES")

    # Derived fields
    @property
    def max_upload_size_bytes(self) -> int:
        return self.max_upload_size_mb * 1024 * 1024

    @property
    def allowed_extensions_list(self) -> List[str]:
        return [ext.strip().lower() for ext in self.allowed_extensions.split(",") if ext.strip()]

    @property
    def cors_origins_list(self) -> List[str]:
        # Split and strip, allow '*' as wildcard
        origins = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        return origins if origins else ["*"]

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore"
    )

# Export a singleton settings instance for convenience
settings = Settings()


