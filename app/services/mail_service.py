from typing import Dict, List, Optional
from app.providers.mail_provider import BaseMailProvider, get_mail_provider


class MailService:
    """
    Service layer for all outbound email use cases (Controller -> Service -> Provider).
    Handles:
      - Welcome email on user registration
      - Password reset email with signed reset token/link
      - Admin Panel mail test
    """

    def __init__(self, provider: Optional[BaseMailProvider] = None):
        self._provider = provider
        self._recent_logs: List[Dict] = []

    @property
    def provider(self) -> BaseMailProvider:
        if self._provider is None:
            self._provider = get_mail_provider()
        return self._provider

    def _record(self, event_type: str, result: Dict) -> Dict:
        entry = {"event": event_type, **result}
        self._recent_logs.insert(0, entry)
        if len(self._recent_logs) > 25:
            self._recent_logs.pop()
        return entry

    def get_status(self) -> Dict:
        p = self.provider
        return {
            "provider": p.provider_name,
            "configured_for_mailtrap": p.provider_name == "mailtrap-smtp",
            "recent_sent_count": len(self._recent_logs),
        }

    def get_recent_logs(self) -> List[Dict]:
        return list(self._recent_logs)

    def send_welcome_email(self, user: dict) -> Dict:
        subject = f"AlumniTrack'e Hoş Geldiniz, {user['name']}!"
        text_body = (
            f"Merhaba {user['name']},\n\n"
            f"İstanbul Üniversitesi Mezun Takip Sistemi (AlumniTrack) hesabınız başarıyla oluşturuldu.\n"
            f"Bölüm: {user.get('department', '-')}\n"
            f"Rol: {user.get('role', 'graduate')}\n\n"
            f"Açık iş ilanlarını inceleyebilir ve profilinizi güncelleyebilirsiniz.\n"
            f"— AlumniTrack Ekibi"
        )
        html_body = (
            f"<h2>Hoş Geldiniz, {user['name']}!</h2>"
            f"<p><strong>AlumniTrack</strong> hesabınız başarıyla oluşturuldu.</p>"
            f"<ul><li><b>E-posta:</b> {user['email']}</li>"
            f"<li><b>Bölüm:</b> {user.get('department', '-')}</li>"
            f"<li><b>Rol:</b> {user.get('role', 'graduate')}</li></ul>"
        )
        result = self.provider.send(user["email"], subject, text_body, html_body)
        return self._record("register_welcome", result)

    def send_password_reset_email(self, user: dict, reset_token: str, reset_url: str) -> Dict:
        subject = "AlumniTrack Parola Sıfırlama Talebi"
        text_body = (
            f"Merhaba {user['name']},\n\n"
            f"Parolanızı sıfırlamak için aşağıdaki bağlantıyı kullanabilirsiniz (15 dakika geçerlidir):\n"
            f"{reset_url}\n\n"
            f"Token: {reset_token}\n\n"
            f"Bu talebi siz oluşturmadıysanız bu e-postayı yok sayabilirsiniz."
        )
        html_body = (
            f"<h2>Parola Sıfırlama Talebi</h2>"
            f"<p>Merhaba <b>{user['name']}</b>,</p>"
            f"<p>Parolanızı sıfırlamak için aşağıdaki bağlantıya tıklayın (15 dakika geçerlidir):</p>"
            f"<p><a href='{reset_url}'>{reset_url}</a></p>"
        )
        result = self.provider.send(user["email"], subject, text_body, html_body)
        return self._record("password_reset", result)

    def send_admin_test_email(
        self,
        to_email: str,
        subject: str,
        message: str,
        triggered_by: str = "admin",
    ) -> Dict:
        text_body = f"{message}\n\n---\nGönderen: AlumniTrack Admin Panel ({triggered_by})"
        html_body = (
            f"<h3>AlumniTrack Admin Mail Test</h3>"
            f"<p>{message}</p>"
            f"<hr><small>Gönderen: {triggered_by}</small>"
        )
        result = self.provider.send(to_email, subject, text_body, html_body)
        return self._record("admin_mail_test", result)


mail_service = MailService()
