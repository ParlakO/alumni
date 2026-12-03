"""
Outbound Services & Layered Architecture (Controller -> Service -> Provider) Test Suite
Verifies:
1. MailService welcome email sent automatically on POST /api/register
2. Password reset flow: POST /api/forgot-password -> email sent -> POST /api/reset-password -> login with new password
3. Admin Panel Mail Test: POST /api/admin/mail-test (401 guest, 403 graduate, 200 admin) + GET /admin renders Mail Test card
4. Second external service (AI Career Assistant): /api/ai/status, /api/ai/career-advice, /api/ai/jobs/:id/summary
"""

from starlette.testclient import TestClient
from app.auth import create_password_reset_token
from app.main import app
from app.services.mail_service import mail_service

client = TestClient(app, raise_server_exceptions=False)


def _login(email: str, password: str) -> str:
    res = client.post("/api/login", json={"email": email, "password": password})
    assert res.status_code == 200, f"Login failed for {email}: {res.status_code} {res.text}"
    return res.json()["token"]


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def test_register_sends_welcome_email():
    print("\n--- 1. Testing Welcome Email on Register ---")
    admin_token = _login("osman@iu.edu.tr", "admin123")
    guest_client = TestClient(app, raise_server_exceptions=False)

    email = "mail.welcome.test@iu.edu.tr"
    res = guest_client.post(
        "/api/register",
        json={"name": "Mail Tester", "email": email, "department": "MIS", "password": "secret123"},
    )
    assert res.status_code == 201, res.text
    uid = res.json()["user"]["id"]

    logs = mail_service.get_recent_logs()
    assert any(l["event"] == "register_welcome" and l["to"] == email for l in logs), "Welcome email not logged"
    print("PASS: Welcome email dispatched via MailService -> MailProvider on register")

    # Clean up test user
    del_res = client.delete(f"/api/users/{uid}", headers=_auth(admin_token))
    assert del_res.status_code == 204


def test_password_reset_flow():
    print("\n--- 2. Testing Password Reset Flow (Forgot + Email + Reset) ---")
    admin_token = _login("osman@iu.edu.tr", "admin123")
    guest_client = TestClient(app, raise_server_exceptions=False)

    email = "reset.flow.test@iu.edu.tr"
    reg = guest_client.post(
        "/api/register",
        json={"name": "Reset Tester", "email": email, "department": "Computer Engineering", "password": "oldpassword"},
    )
    assert reg.status_code == 201
    user = reg.json()["user"]

    # Request password reset email
    forgot_res = guest_client.post("/api/forgot-password", json={"email": email})
    assert forgot_res.status_code == 200
    logs = mail_service.get_recent_logs()
    assert any(l["event"] == "password_reset" and l["to"] == email for l in logs), "Reset email not sent"

    # Reset password using signed reset token
    reset_token = create_password_reset_token(user)
    reset_res = guest_client.post(
        "/api/reset-password",
        json={"token": reset_token, "new_password": "newpassword123"},
    )
    assert reset_res.status_code == 200

    # Old password must fail, new password must succeed
    assert guest_client.post("/api/login", json={"email": email, "password": "oldpassword"}).status_code == 401
    assert guest_client.post("/api/login", json={"email": email, "password": "newpassword123"}).status_code == 200
    print("PASS: Password reset email sent and password updated securely")

    # Clean up
    client.delete(f"/api/users/{user['id']}", headers=_auth(admin_token))


def test_admin_mail_test():
    print("\n--- 3. Testing Admin Panel Mail Test (API & HTML View) ---")
    ada_token = _login("ada@iu.edu.tr", "secret123")
    admin_token = _login("osman@iu.edu.tr", "admin123")

    payload = {"to_email": "demo@mailtrap.io", "subject": "Admin Test", "message": "Hello from Admin!"}

    # Guest -> 401
    guest = TestClient(app, raise_server_exceptions=False)
    assert guest.post("/api/admin/mail-test", json=payload).status_code == 401

    # Graduate -> 403
    assert client.post("/api/admin/mail-test", json=payload, headers=_auth(ada_token)).status_code == 403

    # Admin -> 200
    res = client.post("/api/admin/mail-test", json=payload, headers=_auth(admin_token))
    assert res.status_code == 200
    assert res.json()["status"] == "ok"
    assert res.json()["delivery"]["to"] == "demo@mailtrap.io"

    # Admin HTML dashboard renders Mail Test section
    admin_client = TestClient(app, raise_server_exceptions=False)
    admin_client.cookies.set("access_token", admin_token)
    dash = admin_client.get("/admin")
    assert dash.status_code == 200
    assert "Mail Test (Mailtrap.io Integration)" in dash.text
    print("PASS: Admin Panel Mail Test API & HTML UI verified")


def test_second_external_service_ai():
    print("\n--- 4. Testing Second External Service: AI Career Assistant ---")
    ada_token = _login("ada@iu.edu.tr", "secret123")

    st = client.get("/api/ai/status")
    assert st.status_code == 200
    assert st.json()["service"] == "ai-career-assistant"

    advice = client.get("/api/ai/career-advice", headers=_auth(ada_token))
    assert advice.status_code == 200
    assert "advice" in advice.json() and "recommended_jobs" in advice.json()

    jobs = client.get("/api/jobs").json()
    assert len(jobs) >= 1
    summary = client.get(f"/api/ai/jobs/{jobs[0]['id']}/summary")
    assert summary.status_code == 200
    assert "summary" in summary.json()
    print("PASS: AI Career Assistant Service (Controller -> Service -> Provider) verified")


if __name__ == "__main__":
    print("=============================================================")
    print("  RUNNING TESTS: MAILTRAP, PASSWORD RESET & AI SERVICE")
    print("=============================================================")
    test_register_sends_welcome_email()
    test_password_reset_flow()
    test_admin_mail_test()
    test_second_external_service_ai()
    print("\n=============================================================")
    print("  ALL SERVICE & PROVIDER INTEGRATION TESTS PASSED!")
    print("=============================================================")
