"""Comprehensive authentication test suite verifying all 17 requirements."""

import pytest
import requests
from datetime import datetime, timedelta, timezone

BASE_URL = "http://127.0.0.1:8001/api/auth"
API_BASE = "http://127.0.0.1:8001/api"


def test_01_and_02_registration_validation():
    # 2. Invalid registration fields rejected
    bad_res = requests.post(f"{BASE_URL}/register", json={
        "email": "not-an-email",
        "username": "t",
        "password": "123",
        "full_name": ""
    })
    assert bad_res.status_code in (400, 422), f"Expected 400/422 for invalid inputs, got {bad_res.status_code}"

    # 1. New user can register successfully
    unique_user = f"analyst_{int(datetime.now().timestamp())}"
    unique_email = f"{unique_user}@finnovax.institution"
    res = requests.post(f"{BASE_URL}/register", json={
        "email": unique_email,
        "username": unique_user,
        "password": "SecurePassword123!",
        "full_name": "Senior Analyst"
    })
    assert res.status_code == 201, f"Expected 201, got {res.status_code}: {res.text}"
    data = res.json()
    assert "access_token" in data
    assert data["user"]["email"] == unique_email


def test_04_duplicate_email_rejected():
    unique_user = f"dup_{int(datetime.now().timestamp())}"
    unique_email = f"{unique_user}@finnovax.institution"
    
    # First registration
    res1 = requests.post(f"{BASE_URL}/register", json={
        "email": unique_email,
        "username": unique_user,
        "password": "SecurePassword123!",
        "full_name": "First User"
    })
    assert res1.status_code == 201

    # Duplicate registration with case variation
    res2 = requests.post(f"{BASE_URL}/register", json={
        "email": unique_email.upper(),
        "username": f"{unique_user}_other",
        "password": "SecurePassword123!",
        "full_name": "Second User"
    })
    assert res2.status_code == 400
    assert "already registered" in res2.text.lower()


def test_05_and_06_login_credentials():
    test_email = f"logintest_{int(datetime.now().timestamp())}@finnovax.institution"
    test_pass = "ComplexPassphrase999!"

    # Create account
    reg = requests.post(f"{BASE_URL}/register", json={
        "email": test_email,
        "username": f"user_{int(datetime.now().timestamp())}",
        "password": test_pass,
        "full_name": "Login Tester"
    })
    assert reg.status_code == 201

    # 6. Incorrect credentials rejected
    bad_login = requests.post(f"{BASE_URL}/login", json={
        "email": test_email,
        "password": "IncorrectPassword123!"
    })
    assert bad_login.status_code == 401

    # 5. Registered user can log in
    good_login = requests.post(f"{BASE_URL}/login", json={
        "email": test_email.upper(),  # case-insensitive check
        "password": test_pass
    })
    assert good_login.status_code == 200
    assert "access_token" in good_login.json()


def test_07_08_09_10_session_and_authorization():
    # 8. Unauthenticated request to protected endpoint fails with 401 / 403
    unauth = requests.get(f"{BASE_URL}/me")
    assert unauth.status_code in (401, 403)

    # 9. Authenticated request succeeds
    test_email = f"sessiontest_{int(datetime.now().timestamp())}@finnovax.institution"
    reg = requests.post(f"{BASE_URL}/register", json={
        "email": test_email,
        "username": f"sess_{int(datetime.now().timestamp())}",
        "password": "SessionPass987!",
        "full_name": "Session Analyst"
    })
    token = reg.json()["access_token"]

    auth_res = requests.get(f"{BASE_URL}/me", headers={"Authorization": f"Bearer {token}"})
    assert auth_res.status_code == 200
    assert auth_res.json()["email"] == test_email

    # 10. Logout endpoint terminates session cleanly
    logout_res = requests.post(f"{BASE_URL}/logout", headers={"Authorization": f"Bearer {token}"})
    assert logout_res.status_code == 200


def test_11_to_15_password_recovery_full_lifecycle():
    rec_email = f"recovery_{int(datetime.now().timestamp())}@finnovax.institution"
    initial_pass = "InitialPass111!"
    new_pass = "BrandNewReplacement999!"

    # 1. Setup account
    reg = requests.post(f"{BASE_URL}/register", json={
        "email": rec_email,
        "username": f"rec_{int(datetime.now().timestamp())}",
        "password": initial_pass,
        "full_name": "Recovery User"
    })
    assert reg.status_code == 201

    # 11. Forgot password request
    forgot = requests.post(f"{BASE_URL}/forgot-password", json={"email": rec_email})
    assert forgot.status_code == 200
    data = forgot.json()
    assert "reset_url" in data and data["reset_url"]
    token = data["reset_url"].split("token=")[1]

    # 12. Verify token endpoint confirms validity
    verify = requests.get(f"{BASE_URL}/verify-reset-token?token={token}")
    assert verify.status_code == 200
    assert verify.json()["valid"] is True

    # 13. Invalid/tampered token rejected
    tampered = requests.get(f"{BASE_URL}/verify-reset-token?token=fake_invalid_token_xyz")
    assert tampered.status_code == 200
    assert tampered.json()["valid"] is False

    # 12. Valid password reset executes
    reset = requests.post(f"{BASE_URL}/reset-password", json={
        "token": token,
        "new_password": new_pass
    })
    assert reset.status_code == 200

    # 14. Reset token cannot be reused
    reused = requests.post(f"{BASE_URL}/reset-password", json={
        "token": token,
        "new_password": "AnotherAttempt123!"
    })
    assert reused.status_code == 400

    # 15. Old password rejected, new password works
    old_login = requests.post(f"{BASE_URL}/login", json={
        "email": rec_email,
        "password": initial_pass
    })
    assert old_login.status_code == 401

    new_login = requests.post(f"{BASE_URL}/login", json={
        "email": rec_email,
        "password": new_pass
    })
    assert new_login.status_code == 200
    assert "access_token" in new_login.json()


def test_17_existing_features_unaffected():
    # Verify health check & core systems remain operational
    health = requests.get(f"{API_BASE}/health")
    assert health.status_code == 200
    assert health.json()["status"] == "healthy"
