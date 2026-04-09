"""Run the seeded analysis-pipeline QA workflow and verify persisted state."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db.session import async_session_factory, engine
from app.services.evaluations.analysis_manual_qa import run_analysis_pipeline_qa


def _print_summary(summary) -> None:
    print('Analysis pipeline QA run succeeded.')
    print(f'  Alembic head: {summary.alembic_head_revision}')
    print('')
    print('Verified periods:')
    for period in summary.periods:
        print(
            f'  {period.seed_variant}:',
            f'period_id={period.period_id}',
            f'run_id={period.run_id}',
            f'lifecycle={period.lifecycle_action}',
            f'analysis={period.analysis_action}',
            f'status={period.status_after}',
        )


async def _run() -> int:
    try:
        async with async_session_factory() as session:
            summary = await run_analysis_pipeline_qa(session)
        _print_summary(summary)
        return 0
    finally:
        await engine.dispose()


def main() -> int:
    return asyncio.run(_run())


if __name__ == '__main__':
    raise SystemExit(main())
