import os
from abc import ABC, abstractmethod
from typing import Dict, List
import httpx


class BaseAiProvider(ABC):
    """Abstract provider interface for the external AI Career Assistant service."""

    provider_name: str = "base-ai"

    @abstractmethod
    def generate_career_advice(self, user: dict, jobs: List[dict]) -> Dict:
        raise NotImplementedError

    @abstractmethod
    def summarize_job(self, job: dict) -> Dict:
        raise NotImplementedError


class GeminiAiProvider(BaseAiProvider):
    """
    External AI Provider calling Google Gemini REST API via httpx.
    Activated when GEMINI_API_KEY is set in environment variables.
    """

    provider_name = "gemini-api"

    def __init__(self, api_key: str, model: str = "gemini-2.0-flash"):
        self.api_key = api_key
        self.model = model
        self.endpoint = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.model}:generateContent?key={self.api_key}"
        )

    def _call_gemini(self, prompt: str) -> str:
        payload = {"contents": [{"parts": [{"text": prompt}]}]}
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(self.endpoint, json=payload)
            resp.raise_for_status()
            data = resp.json()
            return data["candidates"][0]["content"]["parts"][0]["text"]

    def generate_career_advice(self, user: dict, jobs: List[dict]) -> Dict:
        job_lines = ", ".join(f"{j['title']} @ {j['company']}" for j in jobs[:8]) or "No open jobs"
        prompt = (
            f"You are an alumni career advisor. Give 3 concise career tips in Turkish for "
            f"{user['name']} (Department: {user['department']}). Open alumni jobs: {job_lines}."
        )
        text = self._call_gemini(prompt)
        return {
            "provider": self.provider_name,
            "model": self.model,
            "advice": text,
            "recommended_jobs": jobs[:3],
        }

    def summarize_job(self, job: dict) -> Dict:
        prompt = (
            f"Summarize this job posting in 2 sentences in Turkish and list 3 interview prep topics: "
            f"Title={job['title']}, Company={job['company']}, City={job.get('city') or 'Belirtilmedi'}, "
            f"Description={job.get('description') or 'Yok'}."
        )
        text = self._call_gemini(prompt)
        return {
            "provider": self.provider_name,
            "model": self.model,
            "job_id": job["id"],
            "summary": text,
        }


class LocalCareerAiProvider(BaseAiProvider):
    """
    Deterministic fallback AI provider used when GEMINI_API_KEY is not configured.
    Ensures zero-config local execution and reliable automated testing.
    """

    provider_name = "local-career-advisor"

    def generate_career_advice(self, user: dict, jobs: List[dict]) -> Dict:
        dept = user.get("department", "Genel")
        dept_lower = dept.lower()

        scored = []
        for j in jobs:
            text = f"{j.get('title', '')} {j.get('description') or ''}".lower()
            score = 1
            if any(k in dept_lower for k in ("computer", "bilgisayar", "yazılım", "software", "mis", "yönetim bilişim")):
                if any(k in text for k in ("dev", "backend", "full", "qa", "cloud", "data")):
                    score += 2
            if "data" in dept_lower and ("data" in text or "analyst" in text or "ml" in text):
                score += 2
            scored.append((score, j))
        scored.sort(key=lambda x: x[0], reverse=True)
        top_jobs = [j for _, j in scored[:3]]

        advice = (
            f"{user['name']} ({dept}) için kariyer özeti: "
            f"1) Mezun ağındaki aktif ilanlara düzenli başvurun. "
            f"2) Profilinizde teknik projelerinizi ve GitHub bağlantılarınızı güncel tutun. "
            f"3) Bölümünüzle en uyumlu {len(top_jobs)} açık pozisyon aşağıda sıralandı."
        )
        return {
            "provider": self.provider_name,
            "model": "rule-based-v1",
            "advice": advice,
            "recommended_jobs": top_jobs,
        }

    def summarize_job(self, job: dict) -> Dict:
        city = job.get("city") or "Konum belirtilmedi"
        desc = job.get("description") or "Pozisyon için temel teknik yetkinlikler ve ekip çalışması beklenmektedir."
        summary = (
            f"{job['company']} bünyesindeki {job['title']} ({city}) pozisyonu: {desc} "
            f"Mülakat hazırlığı için temel sistem tasarımı, ilgili teknoloji yığını ve geçmiş proje örneklerinize odaklanın."
        )
        return {
            "provider": self.provider_name,
            "model": "rule-based-v1",
            "job_id": job["id"],
            "summary": summary,
        }


def get_ai_provider() -> BaseAiProvider:
    """Returns GeminiAiProvider when GEMINI_API_KEY is set, else LocalCareerAiProvider."""
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if api_key and api_key != "your_gemini_api_key":
        return GeminiAiProvider(api_key=api_key)
    return LocalCareerAiProvider()
