import os
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.auth import (
    create_access_token,
    create_password_reset_token,
    decode_password_reset_token,
    get_current_user_optional,
    require_admin,
    require_auth,
)
from app.database import get_db
from app.models import (
    AdminMailTestRequest,
    AuthMeResponse,
    AuthTokenResponse,
    ForgotPasswordRequest,
    ResetPasswordRequest,
    User,
    UserCreate,
    UserLogin,
    UserRegister,
    UserRoleUpdate,
    application_model,
    job_model,
    user_model,
)
from app.services.mail_service import mail_service

# ===================================================================
# Authentication & Admin API Controller (/api/register, /api/login,
# /api/logout, /api/me, /api/admin/*)
# ===================================================================

router = APIRouter(
    prefix="/api",
    tags=["Authentication & Admin (ApiAuthController)"]
)


@router.post(
    "/register",
    response_model=AuthTokenResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new graduate account"
)
async def api_register(
    payload: UserRegister,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """
    Registers a new user with role='graduate' and bcrypt-hashed password.
    Permission matrix: guest=yes, graduate=no (403), admin=yes.
    """
    current_user = get_current_user_optional(request)
    if current_user and current_user.get("role") != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="not allowed")

    try:
        created_user = user_model.create(
            UserCreate(
                name=payload.name,
                email=payload.email,
                department=payload.department,
                password=payload.password,
                role="graduate",
            ),
            db=db,
        )
    except ValueError as e:
        code = status.HTTP_409_CONFLICT if "Email" in str(e) else status.HTTP_400_BAD_REQUEST
        raise HTTPException(status_code=code, detail=str(e))

    token = create_access_token(created_user)
    # Outbound Service: send welcome email via Controller -> MailService -> MailProvider
    try:
        mail_service.send_welcome_email(created_user)
    except Exception:
        pass

    if not current_user:
        response.set_cookie(
            key="access_token",
            value=token,
            httponly=True,
            samesite="lax",
            max_age=60 * 60 * 24,
        )
    return {"token": token, "user": created_user}


@router.post(
    "/login",
    response_model=AuthTokenResponse,
    summary="Log in with email and password to receive a JWT"
)
async def api_login(
    payload: UserLogin,
    response: Response,
    db: Session = Depends(get_db),
):
    """
    Verifies email + password against stored bcrypt hash.
    Returns 401 {"error": "invalid email or password"} for both unknown email and wrong password.
    """
    user = user_model.authenticate(payload.email, payload.password, db=db)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="invalid email or password",
        )

    token = create_access_token(user)
    response.set_cookie(
        key="access_token",
        value=token,
        httponly=True,
        samesite="lax",
        max_age=60 * 60 * 24,
    )
    return {"token": token, "user": user}


@router.post("/logout", summary="Log out and clear session cookie")
async def api_logout(response: Response):
    """Clears the access_token cookie."""
    response.delete_cookie("access_token")
    return {"message": "logged out"}


@router.get("/me", response_model=AuthMeResponse, summary="Get current authenticated user")
async def api_me(current_user: dict = Depends(require_auth)):
    """Returns { id, name, email, department, role } for the currently logged-in user."""
    return current_user


@router.get("/admin/stats", summary="[Admin] Get system overview statistics")
async def api_admin_stats(
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Returns counts of users, admins, graduates, job postings, and applications."""
    users = user_model.get_all(db=db)
    jobs = job_model.get_all(db=db)
    apps = application_model.get_all(db=db)
    return {
        "total_users": len(users),
        "admin_count": sum(1 for u in users if u.get("role") == "admin"),
        "graduate_count": sum(1 for u in users if u.get("role") != "admin"),
        "total_jobs": len(jobs),
        "total_applications": len(apps),
    }


@router.patch(
    "/admin/users/{user_id}/role",
    response_model=User,
    summary="[Admin] Assign or change a user's role"
)
async def api_admin_update_role(
    user_id: int,
    role_in: UserRoleUpdate,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Changes a user's role between 'graduate' and 'admin'."""
    try:
        updated = user_model.update_role(user_id, role_in.role, db=db)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return updated


# ===================================================================
# Password Reset & Admin Mail Test (Controller -> Service -> Provider)
# ===================================================================

@router.post("/forgot-password", summary="Request a password reset email")
async def api_forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """
    Generates a 15-minute signed password reset token and sends it via MailService (Mailtrap).
    Always returns 200 to avoid leaking whether an email address is registered.
    """
    user = user_model.get_by_email(payload.email, db=db)
    mail_result = None
    if user:
        reset_token = create_password_reset_token(user)
        base_url = os.environ.get("APP_BASE_URL", str(request.base_url).rstrip("/"))
        reset_url = f"{base_url}/reset-password?token={reset_token}"
        mail_result = mail_service.send_password_reset_email(user, reset_token, reset_url)
    return {
        "message": "If this email is registered, a password reset link has been sent.",
        "mail_status": mail_result["status"] if mail_result else "no_account",
        "provider": mail_service.provider.provider_name,
    }


@router.post("/reset-password", summary="Reset password using signed reset token")
async def api_reset_password(
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
):
    """Validates the password reset token and updates the user's bcrypt password hash."""
    claims = decode_password_reset_token(payload.token)
    if not claims:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token",
        )
    updated = user_model.update_password(claims["id"], payload.new_password, db=db)
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return {"message": "Password has been reset successfully"}


@router.post("/admin/mail-test", summary="[Admin] Send a test email via Mailtrap / MailService")
async def api_admin_mail_test(
    payload: AdminMailTestRequest,
    current_user: dict = Depends(require_admin),
):
    """Admin-only endpoint to verify Mailtrap SMTP / MailService integration."""
    try:
        result = mail_service.send_admin_test_email(
            to_email=payload.to_email,
            subject=payload.subject,
            message=payload.message,
            triggered_by=current_user["email"],
        )
        return {"status": "ok", "delivery": result}
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Mail delivery failed: {str(exc)}",
        )


@router.get("/admin/mail-logs", summary="[Admin] Inspect MailService status and recent outbound logs")
async def api_admin_mail_logs(current_user: dict = Depends(require_admin)):
    """Returns current MailProvider status and recent sent email log."""
    return {
        "service": mail_service.get_status(),
        "logs": mail_service.get_recent_logs(),
    }
