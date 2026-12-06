"""File validation for document uploads.

Checks file type, size, and basic corruption detection.
"""

import os
from pathlib import Path

from fastapi import UploadFile, HTTPException, status

from app.core.config import settings

# Magic bytes for corruption detection
FILE_SIGNATURES = {
    "pdf": [b"%PDF"],
    "docx": [b"PK\x03\x04"],  # ZIP-based format
    "xlsx": [b"PK\x03\x04"],  # ZIP-based format
    # CSV and TXT have no magic bytes
}


def validate_file_extension(filename: str) -> str:
    """Validate file extension against allowed list. Returns normalized extension."""
    ext = Path(filename).suffix.lower().lstrip(".")
    if ext not in settings.allowed_extensions_list:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type: .{ext}. Allowed: {settings.allowed_extensions_list}",
        )
    return ext


def validate_file_size(file_size: int) -> None:
    """Validate that file size is within limits and not zero."""
    if file_size == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Empty file uploaded. File must contain content.",
        )
    if file_size > settings.max_upload_size_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File too large. Maximum size: {settings.max_upload_size_mb}MB",
        )


async def validate_file_content(file: UploadFile, extension: str) -> bytes:
    """Read file content and validate magic bytes for known formats.

    Returns the file content bytes. Raises HTTPException if the file
    appears corrupted (magic bytes don't match).
    """
    content = await file.read()
    await file.seek(0)
    validate_file_content_bytes(content, extension)
    return content


def validate_file_content_bytes(content: bytes, extension: str) -> None:
    """Validate magic bytes for known formats from byte content."""
    if len(content) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Empty file uploaded.",
        )

    # Check magic bytes for formats that have them
    if extension in FILE_SIGNATURES:
        signatures = FILE_SIGNATURES[extension]
        if not any(content.startswith(sig) for sig in signatures):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"File appears corrupted or is not a valid .{extension} file.",
            )


def sanitize_filename(filename: str) -> str:
    """Sanitize filename to prevent path traversal attacks."""
    # Take only the basename, removing any directory components
    name = os.path.basename(filename)
    # Remove potentially dangerous characters
    name = name.replace("..", "").replace("/", "").replace("\\", "")
    if not name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid filename.",
        )
    return name


def validate_file_content_bytes(content: bytes, extension: str) -> None:
    """Validate magic bytes for known formats from already read bytes.

    Raises HTTPException if the file appears corrupted.
    """
    if len(content) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Empty file uploaded.",
        )

    # Check magic bytes for formats that have them
    if extension in FILE_SIGNATURES:
        signatures = FILE_SIGNATURES[extension]
        if not any(content.startswith(sig) for sig in signatures):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"File appears corrupted or is not a valid .{extension} file.",
            )
