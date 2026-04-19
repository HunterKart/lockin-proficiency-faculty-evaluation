#!/usr/bin/env python3
from __future__ import annotations

import secrets
from pathlib import Path
from urllib.parse import quote, urlsplit, urlunsplit

ROOT = Path(__file__).resolve().parents[1]

BACKEND_ENV_EXAMPLE = ROOT / "apps/backend/.env.example"
FRONTEND_ENV_EXAMPLE = ROOT / "apps/frontend/.env.example"
INFRA_ENV_EXAMPLE = ROOT / "infra/.env.example"

BACKEND_ENV = ROOT / "apps/backend/.env"
BACKEND_ENV_DOCKER = ROOT / "apps/backend/.env.docker"
FRONTEND_ENV = ROOT / "apps/frontend/.env"
FRONTEND_ENV_DOCKER = ROOT / "apps/frontend/.env.docker"
INFRA_ENV = ROOT / "infra/.env"
DEFAULT_MYSQL_DATABASE = "proficiency_database"
DEFAULT_MYSQL_USER = "proficiency"
DEFAULT_REDIS_DB = "0"


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def write_text(path: Path, content: str) -> None:
    path.write_text(content, encoding="utf-8")


def create_from_template(dest: Path, source: Path) -> bool:
    if dest.exists():
        print(f"{dest.relative_to(ROOT)} exists; skipping")
        return False
    write_text(dest, read_text(source))
    print(f"Created {dest.relative_to(ROOT)} from {source.relative_to(ROOT)}")
    return True


def create_from_copy(dest: Path, source: Path) -> bool:
    if dest.exists():
        print(f"{dest.relative_to(ROOT)} exists; skipping")
        return False
    write_text(dest, read_text(source))
    print(f"Created {dest.relative_to(ROOT)} from {source.relative_to(ROOT)}")
    return True


def line_key(line: str) -> str | None:
    stripped = line.strip()
    if not stripped or stripped.startswith("#") or "=" not in line:
        return None
    key, _value = line.split("=", 1)
    return key


def upsert_env_keys(content: str, updates: dict[str, str]) -> str:
    lines = content.splitlines()
    seen: set[str] = set()
    updated_lines: list[str] = []

    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in line:
            updated_lines.append(line)
            continue

        key, _value = line.split("=", 1)
        if key in updates:
            updated_lines.append(f"{key}={updates[key]}")
            seen.add(key)
        else:
            updated_lines.append(line)

    for key, value in updates.items():
        if key not in seen:
            updated_lines.append(f"{key}={value}")

    return "\n".join(updated_lines) + ("\n" if content.endswith("\n") or updated_lines else "")


def env_map(content: str) -> dict[str, str]:
    data: dict[str, str] = {}
    for line in content.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        data[key] = value
    return data


def env_key_order(content: str) -> list[str]:
    keys: list[str] = []
    for line in content.splitlines():
        key = line_key(line)
        if key is not None:
            keys.append(key)
    return keys


def render_env_lines(lines: list[str], had_trailing_newline: bool) -> str:
    if not lines:
        return ""
    return "\n".join(lines) + ("\n" if had_trailing_newline else "")


def sync_missing_keys_in_example_order(
    target_content: str,
    example_content: str,
    values_by_key: dict[str, str],
) -> tuple[str, list[str]]:
    target_lines = target_content.splitlines()
    had_trailing_newline = target_content.endswith("\n")

    example_keys = env_key_order(example_content)
    target_values = env_map(target_content)

    missing_keys = [key for key in example_keys if key not in target_values]
    if not missing_keys:
        return target_content, []

    example_index_by_key = {key: index for index, key in enumerate(example_keys)}

    def current_positions() -> dict[str, int]:
        positions: dict[str, int] = {}
        for index, line in enumerate(target_lines):
            key = line_key(line)
            if key is not None:
                positions[key] = index
        return positions

    for missing_key in missing_keys:
        positions = current_positions()
        example_index = example_index_by_key[missing_key]

        insert_at: int | None = None

        for candidate_key in reversed(example_keys[:example_index]):
            candidate_pos = positions.get(candidate_key)
            if candidate_pos is not None:
                insert_at = candidate_pos + 1
                break

        if insert_at is None:
            for candidate_key in example_keys[example_index + 1 :]:
                candidate_pos = positions.get(candidate_key)
                if candidate_pos is not None:
                    insert_at = candidate_pos
                    break

        if insert_at is None:
            insert_at = len(target_lines)

        value = values_by_key.get(missing_key, "")
        target_lines.insert(insert_at, f"{missing_key}={value}")

    return render_env_lines(target_lines, had_trailing_newline), missing_keys


def existing_non_placeholder_secret() -> str | None:
    for path in (BACKEND_ENV, BACKEND_ENV_DOCKER):
        if not path.exists():
            continue
        secret_value = env_map(read_text(path)).get("SECRET_KEY", "").strip()
        if secret_value and not secret_value.lower().startswith("change-me"):
            return secret_value
    return None


def generated_stack_credentials() -> dict[str, str]:
    return {
        "MYSQL_ROOT_PASSWORD": secrets.token_urlsafe(24),
        "MYSQL_DATABASE": DEFAULT_MYSQL_DATABASE,
        "MYSQL_USER": DEFAULT_MYSQL_USER,
        "MYSQL_PASSWORD": secrets.token_urlsafe(24),
        "REDIS_PASSWORD": secrets.token_urlsafe(24),
        "REDIS_DB": DEFAULT_REDIS_DB,
    }


def resolve_stack_credentials() -> dict[str, str]:
    values = env_map(read_text(INFRA_ENV))
    return {
        "MYSQL_ROOT_PASSWORD": values.get("MYSQL_ROOT_PASSWORD", ""),
        "MYSQL_DATABASE": values.get("MYSQL_DATABASE", DEFAULT_MYSQL_DATABASE),
        "MYSQL_USER": values.get("MYSQL_USER", DEFAULT_MYSQL_USER),
        "MYSQL_PASSWORD": values.get("MYSQL_PASSWORD", ""),
        "REDIS_PASSWORD": values.get("REDIS_PASSWORD", ""),
        "REDIS_DB": values.get("REDIS_DB", DEFAULT_REDIS_DB),
    }


def build_sqlalchemy_url(
    url: str,
    host: str,
    *,
    username: str | None = None,
    password: str | None = None,
    database: str | None = None,
) -> str:
    parsed = urlsplit(url)
    if not parsed.scheme or not parsed.netloc:
        return url

    userinfo = ""
    resolved_username = parsed.username if username is None else username
    resolved_password = parsed.password if password is None else password
    if resolved_username is not None:
        userinfo = quote(resolved_username, safe="")
        if resolved_password is not None:
            userinfo += f":{quote(resolved_password, safe='')}"
        userinfo += "@"

    port = f":{parsed.port}" if parsed.port else ""
    new_netloc = f"{userinfo}{host}{port}"
    path = parsed.path
    if database:
        path = f"/{database}"
    return urlunsplit((parsed.scheme, new_netloc, path, parsed.query, parsed.fragment))


def build_redis_url(url: str, host: str, password: str, db_index: str) -> str:
    parsed = urlsplit(url)
    scheme = parsed.scheme or "redis"
    port = parsed.port or 6379
    path = f"/{db_index}"
    query = parsed.query
    fragment = parsed.fragment

    userinfo = ""
    if parsed.username:
        userinfo = quote(parsed.username, safe="")
        userinfo += f":{quote(password, safe='')}"
        userinfo += "@"
    else:
        userinfo = f":{quote(password, safe='')}@"

    netloc = f"{userinfo}{host}:{port}"
    return urlunsplit((scheme, netloc, path, query, fragment))


def backend_updates_from_content(
    content: str,
    db_host: str,
    redis_host: str,
    secret_key: str,
    stack_credentials: dict[str, str],
) -> dict[str, str]:
    values = env_map(content)

    database_url = values.get("DATABASE_URL", "")
    alembic_database_url = values.get("ALEMBIC_DATABASE_URL", "")
    redis_url = values.get("REDIS_URL", "redis://:change-me@redis:6379/0")

    return {
        "DATABASE_URL": (
            build_sqlalchemy_url(
                database_url,
                db_host,
                username=stack_credentials["MYSQL_USER"],
                password=stack_credentials["MYSQL_PASSWORD"],
                database=stack_credentials["MYSQL_DATABASE"],
            )
            if database_url
            else database_url
        ),
        "ALEMBIC_DATABASE_URL": build_sqlalchemy_url(
            alembic_database_url,
            db_host,
            username=stack_credentials["MYSQL_USER"],
            password=stack_credentials["MYSQL_PASSWORD"],
            database=stack_credentials["MYSQL_DATABASE"],
        )
        if alembic_database_url
        else alembic_database_url,
        "REDIS_HOST": redis_host,
        "REDIS_PASSWORD": stack_credentials["REDIS_PASSWORD"],
        "REDIS_DB": stack_credentials["REDIS_DB"],
        "REDIS_URL": build_redis_url(
            redis_url,
            redis_host,
            stack_credentials["REDIS_PASSWORD"],
            stack_credentials["REDIS_DB"],
        ),
        "SECRET_KEY": secret_key,
    }


def patch_env_file(path: Path, updates: dict[str, str]) -> None:
    content = read_text(path)
    write_text(path, upsert_env_keys(content, updates))
    print(f"Patched {path.relative_to(ROOT)}")


def sync_missing_env_keys(
    path: Path,
    example_path: Path,
    overrides: dict[str, str] | None = None,
) -> list[str]:
    content = read_text(path)
    example_content = read_text(example_path)

    values_by_key = env_map(example_content)
    if overrides:
        values_by_key.update(overrides)

    updated_content, inserted_keys = sync_missing_keys_in_example_order(
        content,
        example_content,
        values_by_key,
    )
    if not inserted_keys:
        print(f"{path.relative_to(ROOT)} is up to date; skipping")
        return []

    write_text(path, updated_content)
    joined_keys = ", ".join(inserted_keys)
    print(f"Updated {path.relative_to(ROOT)} (inserted {len(inserted_keys)} missing key(s)):")
    print(f"  {joined_keys}")
    return inserted_keys


def ensure_infra_env() -> dict[str, str]:
    if INFRA_ENV.exists():
        sync_missing_env_keys(INFRA_ENV, INFRA_ENV_EXAMPLE)
        return resolve_stack_credentials()
    create_from_template(INFRA_ENV, INFRA_ENV_EXAMPLE)
    generated_credentials = generated_stack_credentials()
    patch_env_file(INFRA_ENV, generated_credentials)
    return generated_credentials


def ensure_frontend_envs() -> None:
    if FRONTEND_ENV.exists():
        sync_missing_env_keys(FRONTEND_ENV, FRONTEND_ENV_EXAMPLE)
    else:
        created_frontend = create_from_template(FRONTEND_ENV, FRONTEND_ENV_EXAMPLE)
        if created_frontend:
            print(f"Initialized {FRONTEND_ENV.relative_to(ROOT)}")

    if not FRONTEND_ENV.exists():
        raise FileNotFoundError("apps/frontend/.env is required to create apps/frontend/.env.docker")

    if FRONTEND_ENV_DOCKER.exists():
        sync_missing_env_keys(FRONTEND_ENV_DOCKER, FRONTEND_ENV_EXAMPLE)
    else:
        create_from_copy(FRONTEND_ENV_DOCKER, FRONTEND_ENV)


def ensure_backend_envs() -> None:
    secret_key = existing_non_placeholder_secret() or secrets.token_hex(32)
    stack_credentials = resolve_stack_credentials()
    backend_example_content = read_text(BACKEND_ENV_EXAMPLE)

    local_backend_overrides = backend_updates_from_content(
        backend_example_content,
        db_host="127.0.0.1",
        redis_host="127.0.0.1",
        secret_key=secret_key,
        stack_credentials=stack_credentials,
    )
    docker_backend_overrides = backend_updates_from_content(
        backend_example_content,
        db_host="db",
        redis_host="redis",
        secret_key=secret_key,
        stack_credentials=stack_credentials,
    )

    backend_created = False
    if not BACKEND_ENV.exists():
        backend_created = create_from_template(BACKEND_ENV, BACKEND_ENV_EXAMPLE)
        if backend_created:
            patch_env_file(
                BACKEND_ENV,
                local_backend_overrides,
            )
    else:
        sync_missing_env_keys(BACKEND_ENV, BACKEND_ENV_EXAMPLE, local_backend_overrides)

    if not BACKEND_ENV_DOCKER.exists():
        backend_docker_created = create_from_copy(BACKEND_ENV_DOCKER, BACKEND_ENV)
        if backend_docker_created:
            patch_env_file(
                BACKEND_ENV_DOCKER,
                docker_backend_overrides,
            )
    else:
        sync_missing_env_keys(BACKEND_ENV_DOCKER, BACKEND_ENV_EXAMPLE, docker_backend_overrides)


def main() -> None:
    ensure_infra_env()
    ensure_backend_envs()
    ensure_frontend_envs()


if __name__ == "__main__":
    main()
