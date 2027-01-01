"""Authentication API endpoints — register, login, forgot-password, reset-password, current user, logout."""

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, func
from fastapi.security import HTTPAuthorizationCredentials

from app.database.connection import get_db
from app.core.config import settings
from app.models.user import User
from app.models.password_reset import PasswordResetToken
from app.models.revoked_token import RevokedToken
from app.schemas.auth import (
    UserRegister,
    UserLogin,
    UserResponse,
    TokenResponse,
    ForgotPasswordRequest,
    ResetPasswordRequest,
    VerifyResetTokenResponse,
    MessageResponse,
)
from app.core.security import (
    hash_password,
    verify_password,
    create_access_token,
    decode_access_token,
    get_current_user,
    security_scheme,
    validate_password_policy,
    generate_reset_token,
    hash_token,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _mask_email(email: str) -> str:
    """Mask email for safe client-side display, e.g. a***t@domain.com."""
    if "@" not in email:
        return email
    local, domain = email.split("@", 1)
    if len(local) <= 2:
        masked_local = local[0] + "*"
    else:
        masked_local = local[0] + "*" * (len(local) - 2) + local[-1]
    return f"{masked_local}@{domain}"


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register(data: UserRegister, db: AsyncSession = Depends(get_db)):
    """Register a new user account with normalized fields and strict policy enforcement."""
    clean_email = data.email.strip().lower()
    clean_username = data.username.strip()

    # Enforce password policy
    valid_pwd, reason = validate_password_policy(data.password)
    if not valid_pwd:
        raise HTTPException(status_code=400, detail=reason)

    # Check if email already exists (case-insensitive)
    existing_email = await db.execute(
        select(User).where(func.lower(User.email) == clean_email)
    )
    if existing_email.scalar_one_or_none():
        raise HTTPException(
            status_code=400,
            detail="Corporate email is already registered in the system"
        )

    # Check if username already exists (case-insensitive)
    existing_user = await db.execute(
        select(User).where(func.lower(User.username) == clean_username.lower())
    )
    if existing_user.scalar_one_or_none():
        raise HTTPException(
            status_code=400,
            detail="Analyst ID is already assigned to another account"
        )

    hashed_pw = await asyncio.to_thread(hash_password, data.password)
    user = User(
        email=clean_email,
        username=clean_username,
        hashed_password=hashed_pw,
        full_name=data.full_name.strip() if data.full_name else None,
        is_active=True,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    token = create_access_token(user.id, user.email)

    logger.info(f"New user registered: {clean_email} ({user.id})")

    return TokenResponse(
        access_token=token,
        user=UserResponse.model_validate(user),
    )


@router.post("/login", response_model=TokenResponse)
async def login(data: UserLogin, db: AsyncSession = Depends(get_db)):
    """Log in with email and passphrase."""
    clean_email = data.email.strip().lower()

    result = await db.execute(
        select(User).where(func.lower(User.email) == clean_email)
    )
    user = result.scalar_one_or_none()

    # Prevent timing enumeration by verifying password even if user is missing
    dummy_hash = "$2b$12$1234567890123456789012345678901234567890123456789012"
    user_hash = user.hashed_password if user else dummy_hash
    pwd_matches = await asyncio.to_thread(verify_password, data.password, user_hash)

    if not user or not pwd_matches:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid corporate email or passphrase"
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated. Please contact your compliance administrator."
        )

    token = create_access_token(user.id, user.email)

    logger.info(f"User login successful: {clean_email} ({user.id})")

    return TokenResponse(
        access_token=token,
        user=UserResponse.model_validate(user),
    )


@router.post("/forgot-password", response_model=MessageResponse)
async def forgot_password(data: ForgotPasswordRequest, db: AsyncSession = Depends(get_db)):
    """Initiate password recovery. Always returns a generic response to prevent account enumeration."""
    clean_email = data.email.strip().lower()

    result = await db.execute(
        select(User).where(func.lower(User.email) == clean_email)
    )
    user = result.scalar_one_or_none()

    dev_reset_url = None

    if user and user.is_active:
        # Invalidate any existing unused reset tokens for this user
        now = datetime.now(timezone.utc)
        await db.execute(
            update(PasswordResetToken)
            .where(
                PasswordResetToken.user_id == user.id,
                PasswordResetToken.used_at.is_(None)
            )
            .values(used_at=now)
        )

        # Generate cryptographically secure single-use token
        raw_token, token_hash = generate_reset_token()
        expires_at = now + timedelta(minutes=15)

        reset_token_record = PasswordResetToken(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=expires_at,
        )
        db.add(reset_token_record)
        await db.commit()

        dev_reset_url = f"http://localhost:5173/reset-password?token={raw_token}"
        logger.info(f"Password reset token generated for user: {clean_email}")
        logger.info(f"[SECURE AUDIT] Reset link created for {clean_email}")

    return MessageResponse(
        message="If an institutional account matches that email, password reset instructions have been issued.",
        detail="Please inspect your corporate inbox for the recovery link.",
        reset_url=dev_reset_url if getattr(settings, 'debug', True) else None
    )


@router.get("/verify-reset-token", response_model=VerifyResetTokenResponse)
async def verify_reset_token(token: str = Query(...), db: AsyncSession = Depends(get_db)):
    """Verify that a password reset token is genuine, unused, and within the 15-minute validity window."""
    clean_token = token.strip()
    if not clean_token:
        return VerifyResetTokenResponse(
            valid=False,
            detail="Reset token was not provided."
        )

    t_hash = hash_token(clean_token)
    now = datetime.now(timezone.utc)

    result = await db.execute(
        select(PasswordResetToken, User)
        .join(User, PasswordResetToken.user_id == User.id)
        .where(
            PasswordResetToken.token_hash == t_hash,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.expires_at > now
        )
    )
    row = result.first()

    if not row:
        return VerifyResetTokenResponse(
            valid=False,
            detail="Password reset token is invalid, expired, or has already been used."
        )

    _, user = row
    return VerifyResetTokenResponse(
        valid=True,
        email=_mask_email(user.email),
        detail="Token is valid. You may now choose a new passphrase."
    )


@router.post("/reset-password", response_model=MessageResponse)
async def reset_password(data: ResetPasswordRequest, db: AsyncSession = Depends(get_db)):
    """Execute password reset using a valid, single-use token."""
    clean_token = data.token.strip()
    if not clean_token:
        raise HTTPException(status_code=400, detail="Token is required")

    # Enforce password policy
    valid_pwd, reason = validate_password_policy(data.new_password)
    if not valid_pwd:
        raise HTTPException(status_code=400, detail=reason)

    t_hash = hash_token(clean_token)
    now = datetime.now(timezone.utc)

    result = await db.execute(
        select(PasswordResetToken, User)
        .join(User, PasswordResetToken.user_id == User.id)
        .where(
            PasswordResetToken.token_hash == t_hash,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.expires_at > now
        )
    )
    row = result.first()

    if not row:
        raise HTTPException(
            status_code=400,
            detail="Password reset token is invalid, expired, or has already been used. Please request a new link."
        )

    token_record, user = row

    # Update password and invalidate token
    user.hashed_password = hash_password(data.new_password)
    token_record.used_at = now

    # Also invalidate any other open tokens for this user
    await db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.id != token_record.id,
            PasswordResetToken.used_at.is_(None)
        )
        .values(used_at=now)
    )

    await db.commit()
    logger.info(f"Password reset successfully completed for user: {user.email}")

    return MessageResponse(
        message="Passphrase updated successfully. You may now log in with your new credentials."
    )


@router.post("/logout", response_model=MessageResponse)
async def logout(
    credentials: HTTPAuthorizationCredentials = Depends(security_scheme),
    db: AsyncSession = Depends(get_db),
):
    """Terminate the current user session and revoke the JWT server-side."""
    payload = decode_access_token(credentials.credentials)
    user_id = payload.get("sub")
    jti = payload.get("jti")
    exp = payload.get("exp")

    if jti and user_id:
        existing = await db.execute(
            select(RevokedToken.id).where(RevokedToken.jti == jti)
        )
        if existing.scalar_one_or_none() is None:
            expires_dt = (
                datetime.fromtimestamp(exp, tz=timezone.utc)
                if isinstance(exp, (int, float))
                else None
            )
            db.add(RevokedToken(jti=jti, user_id=user_id, expires_at=expires_dt))
            await db.commit()

    logger.info(f"User session terminated: {user_id}")
    return MessageResponse(message="Session successfully terminated.")


@router.get("/me", response_model=UserResponse)
async def get_current_user_profile(
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get the current authenticated user's profile."""
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()

    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    return UserResponse.model_validate(user)
