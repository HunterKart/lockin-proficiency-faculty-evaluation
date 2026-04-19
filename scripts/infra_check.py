#!/usr/bin/env python3
from __future__ import annotations

import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KEY_RE = re.compile(r'^([A-Z0-9_]+)=', re.M)
VAR_RE = re.compile(r'\$\{([A-Z0-9_]+)(?::[^}]*)?\}')
SERVICE_REF_RE = re.compile(r'^([A-Z0-9_]+)=\$\{\{(project|environment)\.([A-Z0-9_]+)\}\}$')
MALFORMED_SERVICE_REF_RE = re.compile(r'(?<!\$)\{\{(project|environment)\.([A-Z0-9_]+)\}\}')


def env_keys(path: Path) -> set[str]:
    return set(KEY_RE.findall(path.read_text()))


def compose_vars(path: Path) -> set[str]:
    return set(VAR_RE.findall(path.read_text()))


def service_var_mappings(path: Path) -> tuple[dict[str, tuple[str, str]], list[str]]:
    mappings: dict[str, tuple[str, str]] = {}
    errors: list[str] = []

    for line_no, raw_line in enumerate(path.read_text().splitlines(), start=1):
        line = raw_line.strip()
        if not line or line.startswith('#'):
            continue
        if MALFORMED_SERVICE_REF_RE.search(line):
            errors.append(
                f'{path.relative_to(ROOT)}:{line_no} contains a malformed Dokploy reference: {line}'
            )
            continue

        match = SERVICE_REF_RE.fullmatch(line)
        if match is None:
            errors.append(
                f'{path.relative_to(ROOT)}:{line_no} must use KEY=${{{{project.KEY}}}} '
                f'or KEY=${{{{environment.KEY}}}} syntax: {line}'
            )
            continue

        lhs, scope, ref_key = match.groups()
        if lhs in mappings:
            errors.append(f'{path.relative_to(ROOT)}:{line_no} redefines {lhs}')
            continue
        mappings[lhs] = (scope, ref_key)

    return mappings, errors


def merge_env_files(*paths: Path) -> str:
    chunks: list[str] = []
    for path in paths:
        text = path.read_text().rstrip()
        if text:
            chunks.append(text)
    return '\n\n'.join(chunks) + '\n'


def run_compose_config(label: str, *args: str) -> list[str]:
    command = ['docker', 'compose', *args, 'config']
    result = subprocess.run(
        command,
        cwd=ROOT,
        text=True,
        capture_output=True,
        check=False,
    )
    if result.returncode == 0:
        return []
    message = result.stderr.strip() or result.stdout.strip() or f'{label} failed'
    return [f'{label}: {message}']


def render_compose_config(label: str, *args: str) -> tuple[str | None, list[str]]:
    command = ['docker', 'compose', *args, 'config']
    result = subprocess.run(
        command,
        cwd=ROOT,
        text=True,
        capture_output=True,
        check=False,
    )
    if result.returncode == 0:
        return result.stdout, []
    message = result.stderr.strip() or result.stdout.strip() or f'{label} failed'
    return None, [f'{label}: {message}']


def service_block(compose_output: str, service_name: str) -> str | None:
    lines = compose_output.splitlines(keepends=True)
    header = f'  {service_name}:\n'

    for index, line in enumerate(lines):
        if line != header:
            continue

        body_lines: list[str] = []
        for body_line in lines[index + 1 :]:
            if body_line.startswith('  ') and not body_line.startswith('    '):
                break
            if body_line.strip() == '':
                body_lines.append(body_line)
                continue
            if not body_line.startswith('    '):
                break
            body_lines.append(body_line)

        return ''.join(body_lines)

    return None


def image_for_service(compose_output: str, service_name: str) -> str | None:
    body = service_block(compose_output, service_name)
    if body is None:
        return None

    match = re.search(r'^    image: (.+)$', body, re.M)
    if match is None:
        return None
    return match.group(1).strip()


def validate_worker_topology(label: str, compose_output: str) -> list[str]:
    expected_service_patterns = {
        'worker': (r'run_rq_worker\.py.*--with-scheduler.*email default',),
        'import-worker': (r'run_rq_worker\.py.*--with-scheduler.*\bimports\b',),
        'analysis-worker': (r'run_rq_worker\.py.*--with-scheduler.*\banalysis\b',),
        'analysis-ml-worker': (
            r'run_rq_worker\.py.*--with-scheduler.*--verify-analysis-ml-assets.*analysis-ml',
        ),
    }

    errors: list[str] = []
    for service_name, patterns in expected_service_patterns.items():
        body = service_block(compose_output, service_name)
        if body is None:
            errors.append(f'{label}: missing required service `{service_name}` in rendered compose')
            continue
        for pattern in patterns:
            if re.search(pattern, body, re.S) is None:
                errors.append(
                    f'{label}: service `{service_name}` does not match expected topology pattern `{pattern}`'
                )
    return errors


def validate_dokploy_backend_image_reuse(label: str, compose_output: str) -> list[str]:
    shared_services = (
        'backend',
        'worker',
        'import-worker',
        'analysis-worker',
        'analysis-ml-worker',
    )

    errors: list[str] = []
    images: dict[str, str] = {}

    for service_name in shared_services:
        body = service_block(compose_output, service_name)
        if body is None:
            errors.append(f'{label}: missing required service `{service_name}` in rendered compose')
            continue

        image = image_for_service(compose_output, service_name)
        if image is None:
            errors.append(f'{label}: service `{service_name}` must render a shared backend image')
        else:
            images[service_name] = image

    backend_body = service_block(compose_output, 'backend')
    if backend_body is not None:
        if re.search(r'^    build:\n', backend_body, re.M) is None:
            errors.append(f'{label}: service `backend` must remain the single backend build owner')
        if re.search(r'^    pull_policy: build$', backend_body, re.M) is None:
            errors.append(
                f'{label}: service `backend` must force local builds with `pull_policy: build`'
            )

    for service_name in shared_services[1:]:
        body = service_block(compose_output, service_name)
        if body is not None and re.search(r'^    build:\n', body, re.M) is not None:
            errors.append(
                f'{label}: service `{service_name}` must not render its own backend build block'
            )

    if len(images) == len(shared_services):
        shared_image = images['backend']
        mismatched = sorted(
            service_name for service_name, image in images.items() if image != shared_image
        )
        if mismatched:
            errors.append(
                f'{label}: backend and workers must reuse one shared backend image, mismatched services: '
                + ', '.join(mismatched)
            )

    import_worker_body = service_block(compose_output, 'import-worker')
    if import_worker_body is not None and (
        '/app/var/university_setup_imports' not in import_worker_body
    ):
        errors.append(
            f'{label}: service `import-worker` must keep the shared import staging volume mount'
        )

    backend_body = service_block(compose_output, 'backend')
    if backend_body is not None:
        for required_mount in (
            '/app/app/static/uploads',
            '/app/var/university_setup_imports',
        ):
            if required_mount not in backend_body:
                errors.append(
                    f'{label}: service `backend` must keep required volume mount `{required_mount}`'
                )

    return errors


def main() -> int:
    if shutil.which('docker') is None:
        print('docker is required for infra-check', file=sys.stderr)
        return 1

    infra_example = ROOT / 'infra/.env.example'
    backend_example = ROOT / 'apps/backend/.env.example'
    frontend_example = ROOT / 'apps/frontend/.env.example'
    project_example = ROOT / 'infra/dokploy-env-strat/project.env.example'
    production_example = ROOT / 'infra/dokploy-env-strat/environment.production.env.example'
    staging_example = ROOT / 'infra/dokploy-env-strat/environment.staging.env.example'
    service_vars_example = ROOT / 'infra/dokploy-env-strat/service-vars.env.example'
    dokploy_compose = ROOT / 'infra/docker-compose.dokploy.yml'

    repo_env_keys = env_keys(infra_example) | env_keys(backend_example) | env_keys(frontend_example)
    dokploy_project_keys = env_keys(project_example)
    dokploy_production_keys = env_keys(production_example)
    dokploy_staging_keys = env_keys(staging_example)
    dokploy_keys = dokploy_project_keys | dokploy_production_keys | dokploy_staging_keys
    required_compose_keys = compose_vars(dokploy_compose)
    service_mappings, service_errors = service_var_mappings(service_vars_example)
    service_keys = set(service_mappings)
    service_project_refs = {ref_key for scope, ref_key in service_mappings.values() if scope == 'project'}
    service_environment_refs = {
        ref_key for scope, ref_key in service_mappings.values() if scope == 'environment'
    }

    errors: list[str] = list(service_errors)

    missing_from_dokploy = sorted(repo_env_keys - dokploy_keys)
    if missing_from_dokploy:
        errors.append(
            'Dokploy examples are missing keys from the tracked repo env examples: '
            + ', '.join(missing_from_dokploy)
        )

    unexpected_in_dokploy = sorted(dokploy_keys - repo_env_keys)
    if unexpected_in_dokploy:
        errors.append(
            'Dokploy examples contain keys that are not documented by the tracked repo env examples: '
            + ', '.join(unexpected_in_dokploy)
        )

    missing_from_service = sorted(repo_env_keys - service_keys)
    if missing_from_service:
        errors.append(
            'Dokploy service-variable worksheet is missing keys from the tracked repo env examples: '
            + ', '.join(missing_from_service)
        )

    unexpected_in_service = sorted(service_keys - repo_env_keys)
    if unexpected_in_service:
        errors.append(
            'Dokploy service-variable worksheet contains keys that are not documented by the tracked repo env examples: '
            + ', '.join(unexpected_in_service)
        )

    project_production_overlap = sorted(dokploy_project_keys & dokploy_production_keys)
    if project_production_overlap:
        errors.append(
            'Project and production Dokploy examples overlap on keys that should live in only one scope: '
            + ', '.join(project_production_overlap)
        )

    project_staging_overlap = sorted(dokploy_project_keys & dokploy_staging_keys)
    if project_staging_overlap:
        errors.append(
            'Project and staging Dokploy examples overlap on keys that should live in only one scope: '
            + ', '.join(project_staging_overlap)
        )

    production_staging_mismatch = sorted(dokploy_production_keys ^ dokploy_staging_keys)
    if production_staging_mismatch:
        errors.append(
            'Production and staging Dokploy examples must expose the same key surface: '
            + ', '.join(production_staging_mismatch)
        )

    missing_service_project_refs = sorted(service_project_refs - dokploy_project_keys)
    if missing_service_project_refs:
        errors.append(
            'Dokploy service-variable worksheet references project keys missing from project.env.example: '
            + ', '.join(missing_service_project_refs)
        )

    missing_service_production_refs = sorted(service_environment_refs - dokploy_production_keys)
    if missing_service_production_refs:
        errors.append(
            'Dokploy service-variable worksheet references environment keys missing from environment.production.env.example: '
            + ', '.join(missing_service_production_refs)
        )

    missing_service_staging_refs = sorted(service_environment_refs - dokploy_staging_keys)
    if missing_service_staging_refs:
        errors.append(
            'Dokploy service-variable worksheet references environment keys missing from environment.staging.env.example: '
            + ', '.join(missing_service_staging_refs)
        )

    missing_from_compose_service = sorted(required_compose_keys - service_keys)
    if missing_from_compose_service:
        errors.append(
            'Dokploy service-variable worksheet is missing variables required by infra/docker-compose.dokploy.yml: '
            + ', '.join(missing_from_compose_service)
        )

    unexpected_in_compose_service = sorted(service_keys - required_compose_keys)
    if unexpected_in_compose_service:
        errors.append(
            'Dokploy service-variable worksheet contains variables not used by infra/docker-compose.dokploy.yml: '
            + ', '.join(unexpected_in_compose_service)
        )

    missing_for_production = sorted(required_compose_keys - (dokploy_project_keys | dokploy_production_keys))
    if missing_for_production:
        errors.append(
            'Production Dokploy examples do not cover all compose variables: '
            + ', '.join(missing_for_production)
        )

    missing_for_staging = sorted(required_compose_keys - (dokploy_project_keys | dokploy_staging_keys))
    if missing_for_staging:
        errors.append(
            'Staging Dokploy examples do not cover all compose variables: '
            + ', '.join(missing_for_staging)
        )

    with tempfile.TemporaryDirectory() as temp_dir:
        temp_path = Path(temp_dir)
        production_env = temp_path / 'dokploy.production.env'
        staging_env = temp_path / 'dokploy.staging.env'
        production_env.write_text(merge_env_files(project_example, production_example))
        staging_env.write_text(merge_env_files(project_example, staging_example))

        dev_config, dev_errors = render_compose_config(
            'infra/docker-compose.dev.yml',
            '-f',
            'infra/docker-compose.dev.yml',
        )
        errors.extend(dev_errors)
        if dev_config is not None:
            errors.extend(validate_worker_topology('infra/docker-compose.dev.yml', dev_config))

        production_config, production_errors = render_compose_config(
            'infra/docker-compose.dokploy.yml (production)',
            '-f',
            'infra/docker-compose.dokploy.yml',
            '--env-file',
            str(production_env),
        )
        errors.extend(production_errors)
        if production_config is not None:
            errors.extend(
                validate_worker_topology(
                    'infra/docker-compose.dokploy.yml (production)',
                    production_config,
                )
            )
            errors.extend(
                validate_dokploy_backend_image_reuse(
                    'infra/docker-compose.dokploy.yml (production)',
                    production_config,
                )
            )

        staging_config, staging_errors = render_compose_config(
            'infra/docker-compose.dokploy.yml (staging)',
            '-f',
            'infra/docker-compose.dokploy.yml',
            '--env-file',
            str(staging_env),
        )
        errors.extend(staging_errors)
        if staging_config is not None:
            errors.extend(
                validate_worker_topology(
                    'infra/docker-compose.dokploy.yml (staging)',
                    staging_config,
                )
            )
            errors.extend(
                validate_dokploy_backend_image_reuse(
                    'infra/docker-compose.dokploy.yml (staging)',
                    staging_config,
                )
            )

    if errors:
        for error in errors:
            print(f'- {error}', file=sys.stderr)
        return 1

    print('infra-check passed')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
