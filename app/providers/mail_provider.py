import os
import smtplib
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Dict, List


class BaseMailProvider(ABC):
    """Abstract provider interface for outbound email delivery."""

    provider_name: str = "base"

    @abstractmethod
    def send(
        self,
        to_email: str,
        subject: str,
        text_body: str,
        html_body: str = "",
    ) -> Dict:
        raise NotImplementedError


class MailtrapSmtpProvider(BaseMailProvider):
    """
    Mailtrap.io SMTP Sandbox Provider.
    Reads MAILTRAP_HOST, MAILTRAP_PORT, MAILTRAP_USER, MAILTRAP_PASSWORD, MAIL_FROM from environment.
    """

    provider_name = "mailtrap-smtp"

    def __init__(
        self,
        host: str,
        port: int,
        username: str,
        password: str,
        mail_from: str,
    ):
        self.host = host
        self.port = port
        self.username = username
        self.password = password
        self.mail_from = mail_from

    def send(
        self,
        to_email: str,
        subject: str,
        text_body: str,
        html_body: str = "",
    ) -> Dict:
        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"] = self.mail_from
        msg["To"] = to_email
        msg.attach(MIMEText(text_body, "plain", "utf-8"))
        if html_body:
            msg.attach(MIMEText(html_body, "html", "utf-8"))

        with smtplib.SMTP(self.host, self.port, timeout=10) as server:
            server.ehlo()
            try:
                server.starttls()
                server.ehlo()
            except smtplib.SMTPException:
                pass
            server.login(self.username, self.password)
            server.sendmail(self.mail_from, [to_email], msg.as_string())

        return {
            "status": "sent",
            "provider": self.provider_name,
            "host": f"{self.host}:{self.port}",
            "to": to_email,
            "subject": subject,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }


class ConsoleMailProvider(BaseMailProvider):
    """
    Local / Test fallback provider when Mailtrap credentials are not set.
    Prints a structured summary to stdout and stores messages in memory for inspection.
    """

    provider_name = "console-sandbox"

    def __init__(self, mail_from: str = "noreply@alumnitrack.iu.edu.tr"):
        self.mail_from = mail_from
        self.outbox: List[Dict] = []

    def send(
        self,
        to_email: str,
        subject: str,
        text_body: str,
        html_body: str = "",
    ) -> Dict:
        record = {
            "status": "sent_local_sandbox",
            "provider": self.provider_name,
            "from": self.mail_from,
            "to": to_email,
            "subject": subject,
            "text_preview": text_body[:240],
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        self.outbox.append(record)
        if len(self.outbox) > 50:
            self.outbox.pop(0)
        print(f"[MAIL:{self.provider_name}] To={to_email} | Subject={subject}")
        return record


def get_mail_provider() -> BaseMailProvider:
    """
    Factory that returns MailtrapSmtpProvider when MAILTRAP_USER & MAILTRAP_PASSWORD
    are configured, otherwise returns ConsoleMailProvider so local dev & tests never fail.
    """
    host = os.environ.get("MAILTRAP_HOST", "sandbox.smtp.mailtrap.io").strip()
    port = int(os.environ.get("MAILTRAP_PORT", "2525"))
    username = os.environ.get("MAILTRAP_USER", "").strip()
    password = os.environ.get("MAILTRAP_PASSWORD", "").strip()
    mail_from = os.environ.get("MAIL_FROM", "AlumniTrack <noreply@alumnitrack.iu.edu.tr>").strip()

    placeholder_values = {"", "your_mailtrap_username", "your_mailtrap_password"}
    if username not in placeholder_values and password not in placeholder_values:
        return MailtrapSmtpProvider(
            host=host,
            port=port,
            username=username,
            password=password,
            mail_from=mail_from,
        )
    return ConsoleMailProvider(mail_from=mail_from)
