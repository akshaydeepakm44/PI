"""
StorageBackend abstraction supporting LocalStorage (default) and S3Storage (MinIO/S3).
All reads and downloads are streamed through backend endpoints; buckets remain private
and presigned public URLs are never generated for private documents or unpublished photos.
"""
from abc import ABC, abstractmethod
from contextlib import contextmanager
import mimetypes
import os
import tempfile
from typing import Iterator, Optional

from fastapi.responses import FileResponse, Response

from app.config import settings


def validate_storage_key(key: str) -> str:
    """Reject path traversal, backslashes, null bytes, and empty keys."""
    if not key or "\x00" in key or "\\" in key:
        raise ValueError("Invalid storage key")
    norm = key.lstrip("/")
    parts = [p for p in norm.split("/") if p]
    if not parts or any(p in (".", "..") for p in parts):
        raise ValueError("Path traversal rejected in storage key")
    return "/".join(parts)


class StorageBackend(ABC):
    @abstractmethod
    def save_bytes(self, key: str, data: bytes, content_type: Optional[str] = None) -> str:
        """Persist bytes under `key` and return the canonical key/path."""

    @abstractmethod
    def read_bytes(self, key: str) -> bytes:
        """Read bytes for `key`; raise FileNotFoundError if missing."""

    @abstractmethod
    def exists(self, key: str) -> bool:
        """Return True if `key` exists in storage."""

    @abstractmethod
    def delete(self, key: str) -> bool:
        """Delete `key` if it exists; return True if deleted."""

    @abstractmethod
    def size(self, key: str) -> int:
        """Return size in bytes for `key`; raise FileNotFoundError if missing."""

    @contextmanager
    @abstractmethod
    def local_path_for_read(self, key: str) -> Iterator[str]:
        """Yield a readable local filesystem path (temp file on remote backends)."""

    @abstractmethod
    def serve_response(
        self,
        key: str,
        media_type: Optional[str] = None,
        filename: Optional[str] = None,
    ) -> Response:
        """Return a FastAPI Response streaming/serving the object through the backend."""


class LocalStorage(StorageBackend):
    def __init__(self, base_dir: Optional[str] = None):
        self._explicit_base_dir = base_dir

    @property
    def base_dir(self) -> str:
        return os.path.realpath(self._explicit_base_dir or settings.UPLOAD_DIR)

    def resolve_path(self, key: str) -> str:
        # Support legacy full paths stored in Document.storage_path if they lie inside base_dir
        if os.path.isabs(key):
            real_target = os.path.realpath(key)
            if not (real_target == self.base_dir or real_target.startswith(self.base_dir + os.sep)):
                raise ValueError("Path outside storage root")
            return real_target

        clean_key = validate_storage_key(key)
        real_target = os.path.realpath(os.path.join(self.base_dir, *clean_key.split("/")))
        if not (real_target == self.base_dir or real_target.startswith(self.base_dir + os.sep)):
            raise ValueError("Path outside storage root")
        return real_target

    def save_bytes(self, key: str, data: bytes, content_type: Optional[str] = None) -> str:
        path = self.resolve_path(key)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
        return path

    def read_bytes(self, key: str) -> bytes:
        path = self.resolve_path(key)
        if not os.path.exists(path):
            raise FileNotFoundError(key)
        with open(path, "rb") as f:
            return f.read()

    def exists(self, key: str) -> bool:
        try:
            return os.path.exists(self.resolve_path(key))
        except ValueError:
            return False

    def delete(self, key: str) -> bool:
        path = self.resolve_path(key)
        if os.path.exists(path):
            os.remove(path)
            return True
        return False

    def size(self, key: str) -> int:
        path = self.resolve_path(key)
        if not os.path.exists(path):
            raise FileNotFoundError(key)
        return os.path.getsize(path)

    @contextmanager
    def local_path_for_read(self, key: str) -> Iterator[str]:
        path = self.resolve_path(key)
        if not os.path.exists(path):
            raise FileNotFoundError(key)
        yield path

    def serve_response(
        self,
        key: str,
        media_type: Optional[str] = None,
        filename: Optional[str] = None,
    ) -> Response:
        path = self.resolve_path(key)
        if not os.path.exists(path):
            raise FileNotFoundError(key)
        kwargs = {}
        if media_type:
            kwargs["media_type"] = media_type
        if filename:
            kwargs["filename"] = filename
        return FileResponse(path, **kwargs)


class S3Storage(StorageBackend):
    """S3-compatible object storage backend (works with MinIO)."""

    def __init__(
        self,
        bucket: Optional[str] = None,
        endpoint_url: Optional[str] = None,
        access_key: Optional[str] = None,
        secret_key: Optional[str] = None,
        region: Optional[str] = None,
        client=None,
    ):
        self.bucket = bucket or settings.S3_BUCKET
        if client is not None:
            self._client = client
        else:
            ak = access_key or settings.S3_ACCESS_KEY
            sk = secret_key or settings.S3_SECRET_KEY
            if not ak or not sk:
                raise ValueError("S3Storage requires S3_ACCESS_KEY and S3_SECRET_KEY.")
            import boto3
            self._client = boto3.client(
                "s3",
                endpoint_url=endpoint_url or settings.S3_ENDPOINT_URL or None,
                aws_access_key_id=ak,
                aws_secret_access_key=sk,
                region_name=region or settings.S3_REGION or "us-east-1",
            )

    def _key(self, key: str) -> str:
        # Normalize legacy local paths like "<UPLOAD_DIR>/documents/foo.pdf" to "documents/foo.pdf"
        if os.path.isabs(key):
            base = os.path.realpath(settings.UPLOAD_DIR)
            real = os.path.realpath(key)
            if real.startswith(base + os.sep):
                key = os.path.relpath(real, base).replace("\\", "/")
            else:
                raise ValueError("Invalid absolute key outside UPLOAD_DIR")
        return validate_storage_key(key)

    def save_bytes(self, key: str, data: bytes, content_type: Optional[str] = None) -> str:
        clean_key = self._key(key)
        extra = {}
        if content_type:
            extra["ContentType"] = content_type
        self._client.put_object(Bucket=self.bucket, Key=clean_key, Body=data, **extra)
        return clean_key

    def read_bytes(self, key: str) -> bytes:
        clean_key = self._key(key)
        try:
            resp = self._client.get_object(Bucket=self.bucket, Key=clean_key)
        except Exception as exc:
            err_code = getattr(exc, "response", {}).get("Error", {}).get("Code", "")
            if err_code in ("NoSuchKey", "404") or isinstance(exc, FileNotFoundError):
                raise FileNotFoundError(clean_key) from exc
            raise
        body = resp["Body"]
        return body.read() if hasattr(body, "read") else bytes(body)

    def exists(self, key: str) -> bool:
        clean_key = self._key(key)
        try:
            self._client.head_object(Bucket=self.bucket, Key=clean_key)
            return True
        except Exception:
            return False

    def delete(self, key: str) -> bool:
        clean_key = self._key(key)
        existed = self.exists(clean_key)
        if existed:
            self._client.delete_object(Bucket=self.bucket, Key=clean_key)
        return existed

    def size(self, key: str) -> int:
        clean_key = self._key(key)
        try:
            meta = self._client.head_object(Bucket=self.bucket, Key=clean_key)
        except Exception as exc:
            raise FileNotFoundError(clean_key) from exc
        return int(meta.get("ContentLength", 0))

    @contextmanager
    def local_path_for_read(self, key: str) -> Iterator[str]:
        clean_key = self._key(key)
        data = self.read_bytes(clean_key)
        _, ext = os.path.splitext(clean_key)
        fd, tmp_path = tempfile.mkstemp(suffix=ext or ".bin")
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(data)
            yield tmp_path
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)

    def serve_response(
        self,
        key: str,
        media_type: Optional[str] = None,
        filename: Optional[str] = None,
    ) -> Response:
        clean_key = self._key(key)
        data = self.read_bytes(clean_key)
        guessed = media_type or mimetypes.guess_type(filename or clean_key)[0] or "application/octet-stream"
        headers = {}
        if filename:
            headers["Content-Disposition"] = f'inline; filename="{os.path.basename(filename)}"'
        return Response(content=data, media_type=guessed, headers=headers)


_S3_OVERRIDE: Optional[StorageBackend] = None


def set_storage_override(backend: Optional[StorageBackend]) -> None:
    """Test helper to inject an in-memory/fake StorageBackend without mutating env."""
    global _S3_OVERRIDE
    _S3_OVERRIDE = backend


def get_storage_backend() -> StorageBackend:
    if _S3_OVERRIDE is not None:
        return _S3_OVERRIDE
    backend_kind = (getattr(settings, "STORAGE_BACKEND", "local") or "local").strip().lower()
    if backend_kind == "s3":
        return S3Storage()
    return LocalStorage()
