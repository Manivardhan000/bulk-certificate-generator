import logging
import threading
from sqlalchemy.orm import Session
from app.db.session import SessionLocal
from app.models import GenerationJob, JobStatus, Recipient, RecipientStatus
from app.services.certificate_service import CertificateService
from app.services.job_service import (
    finish_job,
    mark_failure,
    mark_success,
    recover_stale_jobs,
    start_job,
)

logger = logging.getLogger(__name__)

_active_jobs: set[str] = set()
_active_jobs_lock = threading.Lock()


def _claim(job_id: str) -> bool:
    with _active_jobs_lock:
        if job_id in _active_jobs:
            logger.info("Generation job %s is already running in this process", job_id)
            return False
        _active_jobs.add(job_id)
        return True


def _release(job_id: str) -> None:
    with _active_jobs_lock:
        _active_jobs.discard(job_id)


def process_generation_job(job_id: str) -> None:
    if not _claim(job_id):
        return
    try:
        _process_generation_job(job_id)
    finally:
        _release(job_id)


def _process_generation_job(job_id: str) -> None:
    db: Session = SessionLocal()
    try:
        job = db.get(GenerationJob, job_id)
        if not job:
            logger.error("Generation job %s not found", job_id)
            return
        start_job(db, job_id)
        service = CertificateService()

        recipients = list(db.query(Recipient).filter(Recipient.job_id == job_id).all())
        logger.info("Processing job %s with %d recipient(s)", job_id, len(recipients))
        for recipient in recipients:
            if recipient.status != RecipientStatus.PENDING:
                continue
            try:
                recipient.status = RecipientStatus.PROCESSING
                db.commit()
                path = service.generate(
                    certificate_id=recipient.id,
                    recipient_name=recipient.name,
                    event_name=job.event_name,
                    certificate_title=job.certificate_title,
                )
                mark_success(db, recipient, path)
            except Exception as exc:  # isolate a single recipient failure
                db.rollback()
                failed = db.get(Recipient, recipient.id)
                if failed:
                    mark_failure(db, failed, str(exc))
                logger.exception("Certificate generation failed for recipient %s", recipient.id)
        finish_job(db, job_id)
        finished = db.get(GenerationJob, job_id)
        if finished:
            logger.info(
                "Job %s finished with status %s (%d ok, %d failed)",
                job_id,
                finished.status.value,
                finished.completed_count,
                finished.failed_count,
            )
    except Exception:
        db.rollback()
        logger.exception("Unexpected generation job failure: %s", job_id)
        job = db.get(GenerationJob, job_id)
        if job and job.status not in (JobStatus.COMPLETED, JobStatus.COMPLETED_WITH_ERRORS):
            job.status = JobStatus.FAILED
            db.commit()
    finally:
        db.close()


def requeue_stale_jobs() -> int:
    """Resume jobs interrupted by a restart (e.g. a crash mid-batch)."""
    db: Session = SessionLocal()
    try:
        job_ids = recover_stale_jobs(db)
    except Exception:
        logger.exception("Could not recover stale generation jobs")
        return 0
    finally:
        db.close()

    for job_id in job_ids:
        threading.Thread(
            target=process_generation_job,
            args=(job_id,),
            name=f"certificate-job-{job_id[:8]}",
            daemon=True,
        ).start()
    return len(job_ids)
