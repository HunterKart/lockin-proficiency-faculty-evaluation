"""Seed a deterministic manual-QA evaluator execution slice."""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.db.seeds import seed_analysis_pipeline_qa, seed_evaluator_execution_qa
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


def _print_analysis_summary(summary) -> None:
    print('')
    print('Analysis pipeline QA seed is ready.')
    print(f'  University: {summary.university_acronym} (id={summary.university_id})')
    print(f'  Department id: {summary.department_id}')
    print(
        '  Extra analysis student:',
        f'username={summary.analysis_student_username}',
        f'password={summary.analysis_student_password}',
    )
    print('')
    print('Seeded analysis periods:')
    for period in summary.periods:
        print(
            f'  {period.seed_variant}:',
            f'period_id={period.period_id}',
            f'template_mode={period.template_mode.value}',
            f'faculty={period.faculty_display_name}',
        )


async def _run(*, include_analysis: bool) -> int:
    try:
        async with async_session_factory() as session:
            summary = await seed_evaluator_execution_qa(session)
            analysis_summary = (
                await seed_analysis_pipeline_qa(session) if include_analysis else None
            )
        _print_summary(summary)
        if analysis_summary is not None:
            _print_analysis_summary(analysis_summary)
        return 0
    finally:
        await engine.dispose()


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description='Seed deterministic manual-QA evaluator execution data.',
    )
    parser.add_argument(
        '--include-analysis',
        action='store_true',
        help='Also seed the analysis-pipeline QA slice.',
    )
    return parser.parse_args()


def main() -> int:
    args = _parse_args()
    return asyncio.run(_run(include_analysis=args.include_analysis))


if __name__ == '__main__':
    raise SystemExit(main())
