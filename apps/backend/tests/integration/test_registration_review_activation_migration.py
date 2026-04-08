from __future__ import annotations

import ast
import sys
from importlib import import_module
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


MIGRATION_MODULE = import_module('apps.backend.alembic.versions.0035_reg_review_activation')
VERSIONS_DIR = ROOT / 'apps/backend/alembic/versions'


class _FakeResult:
    def __init__(self, row: dict[str, object]) -> None:
        self._row = row

    def mappings(self) -> _FakeResult:
        return self

    def one(self) -> dict[str, object]:
        return self._row


class _FakeBind:
    def __init__(self, row: dict[str, object]) -> None:
        self._row = row

    def execute(self, *_args, **_kwargs) -> _FakeResult:
        return _FakeResult(self._row)


def _parse_assignment(module_path: Path, variable_name: str):
    module = ast.parse(module_path.read_text(), filename=str(module_path))
    for node in module.body:
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name) and target.id == variable_name:
                    return ast.literal_eval(node.value)
        if isinstance(node, ast.AnnAssign):
            if isinstance(node.target, ast.Name) and node.target.id == variable_name:
                return ast.literal_eval(node.value)
    raise AssertionError(f'{variable_name} was not found in {module_path.name}')


def test_alembic_revision_identifiers_fit_mysql_and_reference_real_parents() -> None:
    revision_to_file: dict[str, Path] = {}
    down_revisions: dict[str, tuple[str, ...]] = {}

    for module_path in sorted(VERSIONS_DIR.glob('*.py')):
        revision = _parse_assignment(module_path, 'revision')
        down_revision = _parse_assignment(module_path, 'down_revision')

        assert len(revision) <= 32, f'{module_path.name} revision exceeds 32 chars: {revision}'
        assert revision not in revision_to_file, f'duplicate revision id: {revision}'

        revision_to_file[revision] = module_path
        if down_revision is None:
            down_revisions[revision] = ()
        elif isinstance(down_revision, tuple):
            down_revisions[revision] = down_revision
        else:
            down_revisions[revision] = (down_revision,)

    known_revisions = set(revision_to_file)
    for revision, parents in down_revisions.items():
        missing = sorted(parent for parent in parents if parent not in known_revisions)
        assert not missing, f'{revision} references missing down_revision values: {missing}'


def test_mysql_status_match_helper_detects_post_upgrade_shape() -> None:
    bind = _FakeBind(
        {
            'COLUMN_TYPE': "enum('pending_review','pending_contract','approved','rejected')",
            'COLUMN_DEFAULT': 'pending_review',
            'IS_NULLABLE': 'NO',
        }
    )

    assert (
        MIGRATION_MODULE._mysql_registration_status_matches(
            bind,
            MIGRATION_MODULE.NEW_STATUS_VALUES,
            'pending_review',
        )
        is True
    )


def test_mysql_status_match_helper_rejects_pre_upgrade_shape() -> None:
    bind = _FakeBind(
        {
            'COLUMN_TYPE': "enum('submitted','in_review','approved','rejected')",
            'COLUMN_DEFAULT': 'submitted',
            'IS_NULLABLE': 'NO',
        }
    )

    assert (
        MIGRATION_MODULE._mysql_registration_status_matches(
            bind,
            MIGRATION_MODULE.NEW_STATUS_VALUES,
            'pending_review',
        )
        is False
    )
