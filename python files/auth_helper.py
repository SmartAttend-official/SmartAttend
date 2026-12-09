"""Shared JWT authentication helper for SmartAttend Python vision scripts."""
import getpass
import json
import os
import urllib.request

_cached_token = os.environ.get("SMARTATTEND_TOKEN", "").strip()


def _post_json(url, payload):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data, {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def get_auth_token(server_url):
    """Return a cached or freshly-authenticated JWT bearer token for professor/admin API calls."""
    global _cached_token
    if _cached_token:
        return _cached_token

    email = os.environ.get("SMARTATTEND_EMAIL", "").strip()
    password = os.environ.get("SMARTATTEND_PASSWORD", "").strip()

    if not email:
        print("\nAuthentication required for biometric API endpoints.")
        email = input("Professor/Admin Email: ").strip()
    if not password:
        password = getpass.getpass("Password: ").strip()

    if not email or not password:
        raise RuntimeError("Missing SmartAttend credentials (set SMARTATTEND_TOKEN or SMARTATTEND_EMAIL/SMARTATTEND_PASSWORD).")

    result = _post_json(server_url, {
        "action": "login",
        "role": "professor",
        "email": email,
        "password": password,
    })

    if result.get("requires2FA"):
        otp = input("Enter 6-digit 2FA OTP sent to your email: ").strip()
        result = _post_json(server_url, {
            "action": "verify_login_otp",
            "role": "professor",
            "email": email,
            "otp": otp,
        })

    if result.get("status") != "success" or not result.get("token"):
        raise RuntimeError(result.get("message") or "Authentication failed.")

    _cached_token = result["token"]
    return _cached_token


def get_auth_headers(server_url):
    """Build JSON + Bearer Authorization headers for authenticated requests."""
    token = get_auth_token(server_url)
    return {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {token}",
    }
