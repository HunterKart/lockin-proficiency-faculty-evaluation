"""Seed a deterministic manual-QA evaluator execution slice."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.db.seeds import seed_evaluator_execution_qa
from app.db.session import async_session_factory, engine


def _print_summary(summary) -> None:
    print('Evaluator execution QA seed is ready.')
    print(f'  University: {summary.university_acronym} (id={summary.university_id})')
    print(f'  Department id: {summary.department_id}')
    print(f'  Active period id: {summary.period_id}')
    print('')
    print('Pending evaluations:')
    print(
        '  Student pending',
        f'evaluation_id={summary.student_pending_evaluation_id}',
        f'edp_code={summary.student_pending_edp_code}',
    )
    print(
        '  Department head pending',
        f'evaluation_id={summary.department_head_pending_evaluation_id}',
        f'faculty={summary.department_head_pending_faculty}',
    )
    print('')
    print('History rows:')
    print(
        '  Student history',
        f'submission_id={summary.student_history_submission_id}',
        f'edp_code={summary.student_history_edp_code}',
    )
    print(
        '  Department head history',
        f'submission_id={summary.department_head_history_submission_id}',
        f'faculty={summary.department_head_history_faculty}',
    )
    print('')
    print('Accounts:')
    for account in summary.accounts:
        pin_suffix = f' pin={account.pin}' if account.pin else ''
        print(
            f'  {account.role}: {account.display_name} '
            f'username={account.username} password={account.password}{pin_suffix}'
        )


async def _run() -> int:
    try:
        async with async_session_factory() as session:
            summary = await seed_evaluator_execution_qa(session)
        _print_summary(summary)
        return 0
    finally:
        await engine.dispose()


def main() -> int:
    return asyncio.run(_run())


if __name__ == '__main__':
    raise SystemExit(main())
