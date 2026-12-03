from typing import Dict, List, Optional
from app.providers.ai_provider import BaseAiProvider, LocalCareerAiProvider, get_ai_provider


class AiCareerService:
    """
    Service layer for the second integrated external service: AI Career Assistant.
    Follows Controller -> Service -> Provider pattern.
    Automatically falls back to LocalCareerAiProvider if external API call fails.
    """

    def __init__(self, provider: Optional[BaseAiProvider] = None):
        self._provider = provider

    @property
    def provider(self) -> BaseAiProvider:
        if self._provider is None:
            self._provider = get_ai_provider()
        return self._provider

    def get_status(self) -> Dict:
        p = self.provider
        return {
            "service": "ai-career-assistant",
            "provider": p.provider_name,
            "external_api_configured": p.provider_name == "gemini-api",
        }

    def get_career_advice(self, user: dict, jobs: List[dict]) -> Dict:
        try:
            return self.provider.generate_career_advice(user, jobs)
        except Exception:
            return LocalCareerAiProvider().generate_career_advice(user, jobs)

    def summarize_job(self, job: dict) -> Dict:
        try:
            return self.provider.summarize_job(job)
        except Exception:
            return LocalCareerAiProvider().summarize_job(job)


ai_career_service = AiCareerService()
