from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import require_auth
from app.database import get_db
from app.models import job_model
from app.services.ai_service import ai_career_service

# ===================================================================
# Second External Service Controller: AI Career Assistant (/api/ai)
# Follows Controller -> Service -> Provider architecture.
# ===================================================================

router = APIRouter(
    prefix="/api/ai",
    tags=["External Service - AI Career Assistant (ApiAiController)"]
)


@router.get("/status", summary="Check active AI Career Assistant provider")
async def get_ai_status():
    """Returns active provider metadata (gemini-api or local-career-advisor)."""
    return ai_career_service.get_status()


@router.get("/career-advice", summary="Get personalized AI career advice for logged-in user")
async def get_career_advice(
    current_user: dict = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """Uses AiCareerService -> AiProvider to generate tailored advice & job matches."""
    jobs = job_model.get_all(db=db)
    return ai_career_service.get_career_advice(current_user, jobs)


@router.get("/jobs/{job_id}/summary", summary="Get AI summary and interview tips for a job posting")
async def get_job_ai_summary(job_id: int, db: Session = Depends(get_db)):
    """Generates a concise summary and interview prep topics for a specific job posting."""
    job = job_model.get_by_id(job_id, db=db)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job posting not found")
    return ai_career_service.summarize_job(job)
