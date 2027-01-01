"""Security utilities for password hashing and JWT token management."""

from datetime import datetime, timedelta, timezone
import hashlib
import secrets
import re
import uuid

from jose import JWTError, jwt
import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.core.config import settings

security_scheme = HTTPBearer()


def hash_password(password: str) -> str:
    """Hash a password using bcrypt (10 rounds balances security and free-tier CPU latency)."""
    pwd_bytes = password.encode("utf-8")
    salt = bcrypt.gensalt(rounds=10)
    return bcrypt.hashpw(pwd_bytes, salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plain password against a bcrypt hash."""
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            hashed_password.encode("utf-8"),
        )
    except Exception:
        return False


def create_access_token(user_id: str, email: str) -> str:
    """Create a JWT access token with user ID, email, issued-at, and unique JTI claims."""
    now = datetime.now(timezone.utc)
    expire = now + timedelta(
        minutes=settings.jwt_access_token_expire_minutes
    )
    payload = {
        "sub": user_id,
        "email": email,
        "jti": str(uuid.uuid4()),
        "iat": now,
        "exp": expire,
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> dict:
    """Decode and validate a JWT access token. Raises HTTPException on failure."""
    try:
        payload = jwt.decode(
            token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm]
        )
        return payload
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )


from app.database.connection import get_db


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security_scheme),
    db: AsyncSession = Depends(get_db),
):
    """FastAPI dependency that validates JWT, token revocation, and active user status."""
    from app.models.user import User
    from app.models.revoked_token import RevokedToken

    payload = decode_access_token(credentials.credentials)
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload",
        )

    jti = payload.get("jti")
    if jti:
        revoked_res = await db.execute(
            select(RevokedToken.id).where(RevokedToken.jti == jti)
        )
        if revoked_res.scalar_one_or_none() is not None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session has been logged out. Please sign in again.",
            )

    user_res = await db.execute(
        select(User.is_active).where(User.id == user_id)
    )
    row = user_res.first()
    if row is None or not row[0]:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is inactive or not found",
        )

    return user_id


def validate_password_policy(password: str) -> tuple[bool, str]:
    """Validate password according to security policy:
    - Minimum 8 characters
    - Maximum 128 characters
    - Must contain at least one letter and at least one number
    """
    if len(password) < 8:
        return False, "Password must be at least 8 characters long"
    if len(password) > 128:
        return False, "Password must not exceed 128 characters"
    if not re.search(r"[A-Za-z]", password):
        return False, "Password must contain at least one letter"
    if not re.search(r"\d", password):
        return False, "Password must contain at least one number"
    return True, ""


def hash_token(raw_token: str) -> str:
    """Return SHA-256 hexadecimal digest of token for secure DB storage."""
    return hashlib.sha256(raw_token.strip().encode("utf-8")).hexdigest()


def generate_reset_token() -> tuple[str, str]:
    """Generate cryptographically secure 256-bit token.
    Returns (raw_token, token_hash)
    """
    raw_token = secrets.token_urlsafe(32)
    token_hash = hash_token(raw_token)
    return raw_token, token_hash

