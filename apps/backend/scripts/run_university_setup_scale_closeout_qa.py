"""Seed temporary University Setup closeout QA data and optionally clean it up."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from dataclasses import asdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db.session import async_session_factory, engine
from app.services.university_setup_scale_closeout_qa import (
    cleanup_university_setup_scale_closeout_qa,
    config_for_profile,
    seed_university_setup_scale_closeout_qa,
)


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description='Seed temporary University Setup closeout QA data.',
    )
    parser.add_argument(
        '--profile',
        choices=('realistic', 'smoke'),
        default='realistic',
        help='Use realistic or smaller smoke dataset.',
    )
    parser.add_argument(
        '--report-json',
        action='store_true',
        help='Print machine-readable JSON summary.',
    )
    parser.add_argument(
        '--cleanup',
        action='store_true',
        help='Delete temporary closeout QA tenant and staged artifacts.',
    )
    return parser.parse_args()


def _print_cleanup_summary(cleaned: int) -> None:
    if cleaned:
        print('University Setup closeout QA data removed.')
        return
    print('University Setup closeout QA data already absent.')


def _print_summary(summary) -> None:
    print('University Setup closeout QA dataset is ready.')
    print(f'  University: {summary.university_name} ({summary.university_acronym})')
    print(f'  University id: {summary.university_id}')
    print(
        '  Enrollments:',
        f'closed_term={summary.closed_enrollment_count}',
        f'current_term={summary.current_enrollment_count}',
    )
    print(
        '  Historical archive:',
        f'archive_id={summary.archive_id}',
        f'rows={summary.archive_row_count}',
    )
    print(
        '  Retained import sessions:',
        f'completed={summary.completed_session_id}',
        f'failed={summary.failed_session_id}',
    )
    print(
        '  Terms:',
        f'closed={summary.closed_term_label}',
        f'current={summary.current_term_label}',
    )
    print('')
    print('University admin:')
    pin_suffix = f' pin={summary.admin_account.pin}' if summary.admin_account.pin else ''
    print(
        f'  {summary.admin_account.display_name}',
        f'username={summary.admin_account.username}',
        f'password={summary.admin_account.password}{pin_suffix}',
    )


async def _run(*, profile: str, report_json: bool, cleanup: bool) -> int:
    try:
        async with async_session_factory() as session:
            if cleanup:
                cleaned = await cleanup_university_setup_scale_closeout_qa(session)
                if report_json:
                    print(json.dumps({'cleaned': bool(cleaned)}, indent=2))
                else:
                    _print_cleanup_summary(cleaned)
                return 0

            summary = await seed_university_setup_scale_closeout_qa(
                session,
                config=config_for_profile(profile),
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
    return asyncio.run(
        _run(
            profile=args.profile,
            report_json=args.report_json,
            cleanup=args.cleanup,
        )
    )


if __name__ == '__main__':
    raise SystemExit(main())
