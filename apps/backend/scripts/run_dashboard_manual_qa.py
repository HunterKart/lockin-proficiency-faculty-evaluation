"""Seed and execute an end-to-end dashboard manual-QA flow."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from dataclasses import asdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db.session import async_session_factory, engine
from app.services.evaluations.dashboard_manual_qa import (
    DashboardManualQaConfig,
    run_dashboard_manual_qa,
)


def _config_for_profile(profile: str) -> DashboardManualQaConfig:
    if profile == 'smoke':
        return DashboardManualQaConfig(
            department_count=2,
            faculty_per_department=2,
            students_per_department=6,
            subjects_per_faculty=2,
            offerings_per_student=2,
        )
    return DashboardManualQaConfig()


def _print_summary(summary) -> None:
    print('Dashboard manual-QA dataset is ready.')
    print(f'  Alembic head: {summary.alembic_head_revision}')
    print(f'  University: {summary.university_name} ({summary.university_acronym})')
    print(f'  University id: {summary.university_id}')
    print(
        '  Seeded population:',
        f'departments={summary.department_count}',
        f'faculty={summary.faculty_count}',
        f'department_heads={summary.department_head_count}',
        f'students={summary.student_count}',
        f'offerings={summary.offering_count}',
    )
    print(
        '  Evaluatee coverage:',
        f'faculty={summary.evaluatee_coverage.faculty_evaluatee_count}',
        f'department_heads={summary.evaluatee_coverage.department_head_evaluatee_count}',
    )
    print(
        '  Scope verification:',
        f'faculty_self={summary.scope_verification.faculty_self}',
        f'department_head_self={summary.scope_verification.department_head_self}',
        f'department_head_department={summary.scope_verification.department_head_department}',
        f'university_admin_university={summary.scope_verification.university_admin_university}',
        f'university_admin_department={summary.scope_verification.university_admin_department}',
    )
    print(
        '  Surface verification:',
        f'dashboard={summary.surface_verification.dashboard}',
        f'evaluation_results={summary.surface_verification.evaluation_results}',
    )
    print('')
    print('Periods:')
    for period in summary.periods:
        print(
            f'  {period.slug}:',
            f'{period.school_year_label}',
            f'{period.semester}',
            f'{period.assessment_period_label}',
            f'period_id={period.period_id}',
            f'run_id={period.run_id}',
            f'status={period.run_status}',
            f'submissions={period.submissions_created}',
            f'pending_after_end={period.pending_tasks_after_end}',
            f'warning={period.has_incomplete_results_warning}',
            (
                'response_sentiments='
                f'positive:{period.response_sentiments.positive},'
                f'neutral:{period.response_sentiments.neutral},'
                f'negative:{period.response_sentiments.negative}'
            ),
            (
                'fallback_counts='
                f'response_gemini:{period.response_gemini_count},'
                f'response_primary_fallback:{period.response_primary_fallback_count},'
                f'keyphrase_gemini:{period.keyphrase_gemini_count},'
                f'keyphrase_primary_fallback:{period.keyphrase_primary_fallback_count},'
                f'total:{period.total_fallback_count}'
            ),
        )
    print('')
    print('University admin:')
    pin_suffix = f' pin={summary.admin_account.pin}' if summary.admin_account.pin else ''
    print(
        f'  {summary.admin_account.display_name}',
        f'username={summary.admin_account.username}',
        f'password={summary.admin_account.password}{pin_suffix}',
    )
    print('')
    print('Department heads:')
    for account in summary.department_head_accounts:
        print(
            f'  {account.department_name}:',
            f'{account.display_name}',
            f'username={account.username}',
            f'password={account.password}',
        )
    print('')
    print('Faculty:')
    for account in summary.faculty_accounts:
        print(
            f'  {account.department_name}:',
            f'{account.display_name}',
            f'username={account.username}',
            f'password={account.password}',
        )


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description='Seed and execute the end-to-end dashboard manual-QA flow.',
    )
    parser.add_argument(
        '--profile',
        choices=('realistic', 'smoke'),
        default='realistic',
        help='Use the default realistic dataset or a smaller smoke-test variant.',
    )
    parser.add_argument(
        '--report-json',
        action='store_true',
        help='Print the seeded QA summary as JSON instead of the human-readable report.',
    )
    return parser.parse_args()


async def _run(*, profile: str, report_json: bool) -> int:
    try:
        async with async_session_factory() as session:
            summary = await run_dashboard_manual_qa(
                session,
                config=_config_for_profile(profile),
            )
        if report_json:
            print(json.dumps(asdict(summary), indent=2))
        else:
            _print_summary(summary)
        return 0
    finally:
        await engine.dispose()


def main() -> int:
    args = _parse_args()
    return asyncio.run(_run(profile=args.profile, report_json=args.report_json))


if __name__ == '__main__':
    raise SystemExit(main())
