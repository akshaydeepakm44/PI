"""Background worker process for document extraction and AI analysis jobs."""
import os
import tempfile
import time
import signal
import logging
import datetime
from app.database import SessionLocal
from app import models

HEARTBEAT_PATH = os.path.join(tempfile.gettempdir(), "worker_heartbeat")

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [worker] %(message)s")
logger = logging.getLogger(__name__)

_running = True


def _handle_signal(signum, frame):
    global _running
    logger.info("Worker received shutdown signal (%s)", signum)
    _running = False


signal.signal(signal.SIGINT, _handle_signal)
signal.signal(signal.SIGTERM, _handle_signal)


def process_pending_once() -> int:
    """Process one batch of queued analysis_jobs or pending documents. Returns count processed."""
    db = SessionLocal()
    processed = 0
    try:
        now = datetime.datetime.utcnow()
        q = (
            db.query(models.AnalysisJob)
            .filter(
                models.AnalysisJob.status == "queued",
                models.AnalysisJob.next_run_at <= now,
            )
            .order_by(models.AnalysisJob.created_at.asc())
        )
        # Use FOR UPDATE SKIP LOCKED on PostgreSQL so multiple workers never claim the same job
        if db.bind and db.bind.dialect.name == "postgresql":
            q = q.with_for_update(skip_locked=True)
        job = q.first()
        if job:
            from app.services.job_queue import run_analysis_job
            run_analysis_job(db, job)
            processed += 1
    except Exception as exc:
        logger.exception("Worker loop error: %s", exc)
    finally:
        db.close()
    return processed


def _touch_heartbeat() -> None:
    try:
        with open(HEARTBEAT_PATH, "w", encoding="utf-8") as f:
            f.write(str(time.time()))
    except Exception:
        pass


def main():
    logger.info("Worker started and polling PostgreSQL job queue...")
    while _running:
        _touch_heartbeat()
        did_work = process_pending_once()
        if not did_work:
            time.sleep(2.0)


if __name__ == "__main__":
    main()
