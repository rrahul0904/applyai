"""Prove that unrelated global jobs cannot certify an unrefreshed source."""
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import uuid4

from scripts.verify_job_supply import count_run_active_jobs, verified_source_run


NOW = datetime(2026, 10, 19, 12, tzinfo=UTC)


def fixtures():
    source_id = uuid4()
    source = SimpleNamespace(
        id=source_id,
        enabled=True,
        crawl_allowed=True,
        health_status="HEALTHY",
        source_type="GREENHOUSE",
        last_job_count=20,
        last_success_at=NOW - timedelta(hours=1),
    )
    run = SimpleNamespace(
        id=uuid4(),
        source_id=source_id,
        status="COMPLETED",
        started_at=NOW - timedelta(hours=1, minutes=1),
        completed_at=NOW - timedelta(hours=1),
        fetched=20,
        valid=20,
        failed=0,
    )
    return source, run


def check(source, run, total=500):
    return verified_source_run(
        source, run,
        source_active_jobs=total,
        now=NOW,
        minimum_jobs=1,
        maximum_source_age_hours=30,
    )


def test_one_fresh_source_run_with_persisted_external_jobs_passes():
    source, run = fixtures()
    assert check(source, run) is True


def test_no_run_never_passes_even_when_global_job_inventory_is_large():
    source, run = fixtures()
    assert check(source, None, total=2_000_000) is False


def test_different_source_run_cannot_certify_selected_source():
    source, run = fixtures()
    run.source_id = uuid4()
    assert check(source, run) is False


def test_failed_or_empty_run_cannot_pass():
    source, run = fixtures()
    run.status = "FAILED"
    assert check(source, run) is False
    run.status = "COMPLETED"
    run.valid = 0
    assert check(source, run) is False
    run.valid = 20
    run.failed = 1
    assert check(source, run) is False


def test_stale_runs_or_failing_source_cannot_pass():
    source, run = fixtures()
    run.completed_at = NOW - timedelta(hours=48)
    assert check(source, run) is False
    run.completed_at = NOW
    source.health_status = "FAILED"
    assert check(source, run) is False


def test_no_external_active_jobs_cannot_pass():
    source, run = fixtures()
    assert check(source, run, total=0) is False


def test_development_source_never_passes():
    source, run = fixtures()
    source.source_type = "DEVELOPMENT_SEED"
    assert check(source, run) is False


def test_future_run_or_impossible_timestamp_order_never_passes():
    source, run = fixtures()
    run.completed_at = NOW + timedelta(hours=1)
    assert check(source, run) is False
    source, run = fixtures()
    run.started_at = NOW
    assert check(source, run) is False
    source, run = fixtures()
    source.last_success_at = NOW + timedelta(hours=1)
    assert check(source, run) is False


def test_exact_run_count_excludes_unrelated_old_closed_and_demo_jobs(database_url):
    # Uses the existing disposable PostgreSQL test fixture, never a live database.
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session
    from app.models import Company, Job, JobSource, JobSourceLink

    source, run = fixtures()
    run.connector = "greenhouse"
    engine = create_engine(database_url)
    try:
        with Session(engine) as session:
            company = Company(canonical_name="Gate fixture", normalized_name="gate fixture")
            session.add(company)
            session.flush()

            def add_job(label, registry_id, run_id, *, status="ACTIVE",
                        origin="GREENHOUSE_PUBLIC_JOB_BOARD_API", connector="greenhouse",
                        existing=None):
                job = existing or Job(
                    company_id=company.id, title=label, normalized_title=label,
                    description="Synthetic test fixture", status=status, data_origin=origin,
                )
                session.add(job)
                session.flush()
                checkpoint = {"source_registry_id": str(registry_id)}
                if run_id is not None:
                    checkpoint["last_verified_run_id"] = str(run_id)
                posting = JobSource(
                    connector_key=connector, external_job_id=label,
                    source_url="https://example.test/" + label,
                    checkpoint=checkpoint,
                )
                session.add(posting)
                session.flush()
                session.add(JobSourceLink(job_id=job.id, job_source_id=posting.id))
                session.flush()
                return job

            add_job("unrelated", uuid4(), run.id)
            add_job("old", source.id, uuid4())
            add_job("legacy", source.id, None)
            add_job("closed", source.id, run.id, status="CLOSED")
            add_job("stale", source.id, run.id, status="STALE")
            add_job("demo", source.id, run.id, origin="DEVELOPMENT_SEED")
            add_job("demo2", source.id, run.id, origin="DEVELOPMENT_DATA")
            add_job("wrong-connector", source.id, run.id, connector="lever")
            assert count_run_active_jobs(session, source, run) == 0
            good = add_job("fresh", source.id, run.id)
            add_job("duplicate", source.id, run.id, existing=good)
            assert count_run_active_jobs(session, source, run) == 1
            assert check(source, run, total=1)
    finally:
        engine.dispose()
