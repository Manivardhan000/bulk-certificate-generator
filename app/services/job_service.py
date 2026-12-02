import logging
from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models import GenerationJob, JobStatus, Recipient, RecipientStatus
from app.schemas.job import GenerationJobCreate

logger = logging.getLogger(__name__)


def _unique_recipients(recipients):
    seen: set[str] = set()
    unique = []
    for recipient in recipients:
        key = str(recipient.email).strip().lower()
        if key in seen:
            logger.warning("Skipping duplicate recipient email: %s", key)
            continue
        seen.add(key)
        unique.append(recipient)
    return unique


def create_job(db: Session, payload: GenerationJobCreate) -> GenerationJob:
    recipients = _unique_recipients(payload.recipients)
    job = GenerationJob(
        event_name=payload.event_name,
        certificate_title=payload.certificate_title,
        total_count=len(recipients),
        status=JobStatus.PENDING,
    )
    job.recipients = [Recipient(name=r.name, email=str(r.email)) for r in recipients]
    db.add(job)
    db.commit()
    db.refresh(job)
    return job


def get_job(db: Session, job_id: str) -> GenerationJob | None:
    return db.scalar(select(GenerationJob).where(GenerationJob.id == job_id))


def recover_stale_jobs(db: Session) -> list[str]:
    """Reset jobs left PENDING/PROCESSING by a previous process so they can resume."""
    jobs = db.scalars(
        select(GenerationJob).where(
            GenerationJob.status.in_([JobStatus.PENDING, JobStatus.PROCESSING])
        )
    ).all()
    job_ids = []
    for job in jobs:
        job.status = JobStatus.PENDING
        for recipient in job.recipients:
            if recipient.status == RecipientStatus.PROCESSING:
                recipient.status = RecipientStatus.PENDING
        job_ids.append(job.id)
    if job_ids:
        db.commit()
        logger.info("Recovered %d unfinished job(s) from a previous run", len(job_ids))
    return job_ids


def calculate_progress(job: GenerationJob) -> float:
    if job.total_count == 0:
        return 100.0
    return round(((job.completed_count + job.failed_count) / job.total_count) * 100, 2)


def start_job(db: Session, job_id: str) -> None:
    job = get_job(db, job_id)
    if not job or job.status != JobStatus.PENDING:
        return
    job.status = JobStatus.PROCESSING
    db.commit()


def mark_success(db: Session, recipient: Recipient, path: str) -> None:
    recipient.status = RecipientStatus.SUCCESS
    recipient.certificate_path = path
    recipient.error_message = None
    job = recipient.job
    job.completed_count += 1
    db.commit()


def mark_failure(db: Session, recipient: Recipient, error: str) -> None:
    recipient.status = RecipientStatus.FAILED
    recipient.error_message = error[:2000]
    job = recipient.job
    job.failed_count += 1
    db.commit()


def finish_job(db: Session, job_id: str) -> None:
    job = get_job(db, job_id)
    if not job:
        return
    if job.failed_count == 0 and job.completed_count == job.total_count:
        job.status = JobStatus.COMPLETED
    elif job.completed_count + job.failed_count == job.total_count:
        job.status = JobStatus.COMPLETED_WITH_ERRORS
    else:
        job.status = JobStatus.FAILED
    job.completed_at = datetime.now(timezone.utc)
    db.commit()
