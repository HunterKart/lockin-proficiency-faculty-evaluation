from __future__ import annotations

import json
from datetime import datetime, time
from functools import lru_cache
from typing import Annotated, Any

from pydantic import AliasChoices, Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file='.env',
        env_file_encoding='utf-8',
        extra='ignore',
        frozen=True,
        env_ignore_empty=True,
    )

    app_name: str = 'Proficiency API'
    api_v1_prefix: str = '/api/v1'
    cors_origins: Annotated[list[str], NoDecode()] = Field(
        default_factory=lambda: ['http://localhost:5173']
    )

    database_url: str = (
        'mysql+aiomysql://user:pass@localhost:3306/proficiency_database?charset=utf8mb4'
    )
    alembic_database_url: str = (
        'mysql+pymysql://user:pass@localhost:3306/proficiency_database?charset=utf8mb4'
    )
    db_pool_pre_ping: bool = True
    db_pool_recycle_seconds: int = Field(default=3600, ge=1)
    db_pool_size: int = Field(default=10, ge=1)
    db_pool_max_overflow: int = Field(default=20, ge=0)
    db_pool_timeout_seconds: int = Field(default=30, ge=1)

    redis_host: str = 'localhost'
    redis_port: int = 6379
    redis_password: str | None = None
    redis_db: int = 0
    redis_url: str | None = 'redis://localhost:6379/0'
    rq_worker_redis_url: str | None = None
    rq_worker_socket_timeout_seconds: int = Field(default=900, ge=1)
    rq_worker_health_check_interval_seconds: int = Field(default=60, ge=1)
    rq_worker_socket_keepalive: bool = True
    secret_key: str = 'change-me'
    access_token_expire_minutes: int = 60
    rate_limit: str = '100/minute'
    public_contact_rate_limit: str = '5/minute'
    geo_reference_rate_limit: str = '300/minute'
    registration_public_submission_rate_limit: str = '5/hour'
    auth_login_rate_limit: str = '10/minute'
    auth_forgot_password_rate_limit: str = '5/minute'
    auth_pin_verify_rate_limit: str = '10/minute'
    ai_suggestions_generate_rate_limit: str = '5/minute'
    manual_signup_ticket_ttl_seconds: int = 15 * 60
    manual_signup_pending_cookie_ttl_seconds: int = 60 * 60
    manual_signup_otp_ttl_seconds: int = 5 * 60
    access_code_preview_ttl_seconds: int = 10 * 60
    manual_signup_resend_cooldown_schedule_seconds: list[int] = Field(
        default_factory=lambda: [30, 60, 90, 120]
    )
    manual_signup_resend_lock_attempts: int = 5
    manual_signup_resend_lock_seconds: int = 5 * 60
    manual_signup_email_change_limit: int = 3
    manual_signup_email_change_lock_seconds: int = 5 * 60
    manual_signup_wrong_otp_free_attempts: int = 3
    manual_signup_wrong_otp_lock_schedule_seconds: list[int] = Field(
        default_factory=lambda: [30, 60, 5 * 60, 15 * 60, 60 * 60]
    )
    manual_signup_pending_reclaim_seconds: int = 60 * 60
    manual_signup_access_code_verify_rate_limit: str = '10/minute'
    manual_signup_programs_rate_limit: str = '30/minute'
    manual_signup_details_confirm_rate_limit: str = '10/minute'
    manual_signup_create_account_rate_limit: str = '5/minute'
    manual_signup_pending_status_rate_limit: str = '30/minute'
    manual_signup_pending_resume_rate_limit: str = '5/minute'
    manual_signup_pending_password_reset_rate_limit: str = '3/minute'
    manual_signup_otp_verify_rate_limit: str = '10/minute'
    manual_signup_otp_resend_rate_limit: str = '10/minute'
    manual_signup_email_change_rate_limit: str = '10/minute'
    manual_signup_password_reset_confirm_rate_limit: str = '5/minute'
    auth_forgot_policy_enabled: bool = True
    auth_forgot_daily_limit: int = 5
    auth_forgot_cooldown_seconds: int = 15 * 60
    auth_forgot_verification_start_index: int = 3
    auth_forgot_verification_end_index: int = 5
    auth_forgot_ip_window_seconds: int = 120
    auth_forgot_ip_friction_threshold: int = 20
    auth_forgot_ip_defer_threshold: int = 50
    auth_forgot_ip_defer_seconds: int = 60
    auth_forgot_ip_allowlist: list[str] = Field(default_factory=list)
    auth_email_change_policy_enabled: bool = True
    auth_email_change_daily_limit: int = 5
    auth_email_change_cooldown_seconds: int = 15 * 60
    auth_email_change_verification_start_index: int = 3
    auth_email_change_verification_end_index: int = 5
    auth_email_change_ip_window_seconds: int = 120
    auth_email_change_ip_friction_threshold: int = 20
    auth_email_change_ip_defer_threshold: int = 50
    auth_email_change_ip_defer_seconds: int = 60
    auth_email_change_ip_allowlist: list[str] = Field(default_factory=list)
    auth_email_change_rate_limit: str = '20/minute'
    auth_password_change_policy_enabled: bool = True
    auth_password_change_daily_limit: int = 5
    auth_password_change_cooldown_seconds: int = 15 * 60
    auth_password_change_verification_start_index: int = 3
    auth_password_change_verification_end_index: int = 5
    auth_password_change_ip_window_seconds: int = 120
    auth_password_change_ip_friction_threshold: int = 20
    auth_password_change_ip_defer_threshold: int = 50
    auth_password_change_ip_defer_seconds: int = 60
    auth_password_change_ip_allowlist: list[str] = Field(default_factory=list)
    auth_password_change_rate_limit: str = '20/minute'
    auth_pin_change_policy_enabled: bool = True
    auth_pin_change_daily_limit: int = 5
    auth_pin_change_cooldown_seconds: int = 15 * 60
    auth_pin_change_verification_start_index: int = 3
    auth_pin_change_verification_end_index: int = 5
    auth_pin_change_ip_window_seconds: int = 120
    auth_pin_change_ip_friction_threshold: int = 20
    auth_pin_change_ip_defer_threshold: int = 50
    auth_pin_change_ip_defer_seconds: int = 60
    auth_pin_change_ip_allowlist: list[str] = Field(default_factory=list)
    auth_pin_change_rate_limit: str = '20/minute'
    # PIN verify throttling (legacy)
    auth_pin_verify_window_seconds: int = 60 * 60
    auth_pin_verify_storage_ttl_seconds: int = 24 * 60 * 60
    auth_pin_verify_ladder_seconds: list[int] = Field(default_factory=list)
    auth_login_username_window_seconds: int = 300
    auth_login_username_threshold: int = 5
    auth_login_ip_window_seconds: int = 300
    auth_login_ip_threshold: int = 20
    auth_login_delay_base_seconds: int = 15
    auth_login_delay_cap_seconds: int = 900
    auth_login_lock_threshold: int = 15
    auth_login_lock_duration_seconds: int = 24 * 60 * 60
    auth_login_lockout_schedule_seconds: list[int] = Field(
        default_factory=lambda: [30, 60, 24 * 60 * 60]
    )
    auth_login_lockout_payload_enabled: bool = True
    auth_access_session_ttl_seconds: int = 600
    auth_session_refresh_ttl_seconds: int = 24 * 60 * 60
    auth_persistent_session_ttl_seconds: int = 30 * 24 * 60 * 60
    auth_legacy_cookie_grace_seconds: int = 7 * 24 * 60 * 60

    frontend_base_url: str | None = 'http://localhost:5173'
    auth_cookie_secure: bool = True
    auth_cookie_domain: str | None = None
    auth_email_logo_url: str | None = None

    mail_server: str | None = None
    mail_port: int | None = None
    mail_username: str | None = None
    mail_password: str | None = None
    mail_from: str | None = None
    mail_from_name: str | None = None
    mail_tls: bool | None = True
    mail_timeout: int = 30
    mail_local_hostname: str | None = None
    use_credentials: bool = True
    validate_certs: bool = True

    email_queue_name: str = 'email'
    email_queue_job_timeout_seconds: int = 120
    email_queue_result_ttl_seconds: int = 60 * 60
    email_queue_failure_ttl_seconds: int = 7 * 24 * 60 * 60
    email_queue_retry_max: int = 3
    email_queue_retry_intervals_seconds: list[int] = Field(default_factory=lambda: [10, 30, 60])
    university_setup_import_queue_name: str = 'imports'
    university_setup_import_job_timeout_seconds: int = Field(default=30 * 60, ge=60)
    university_setup_import_result_ttl_seconds: int = Field(default=60 * 60, ge=60)
    university_setup_import_failure_ttl_seconds: int = Field(default=7 * 24 * 60 * 60, ge=60)
    university_setup_import_staging_ttl_seconds: int = Field(default=24 * 60 * 60, ge=60)
    university_setup_import_batch_size: int = Field(default=500, ge=50, le=2000)
    university_setup_import_staging_dir: str = 'var/university_setup_imports'
    university_setup_readiness_cache_ttl_seconds: int = Field(default=30, ge=5, le=300)

    evaluation_max_template_overlap: int = 3
    evaluation_template_lock_min_evaluators: int = 5
    evaluation_history_min_aggregation_count: int = 5
    analysis_pipeline_enabled: bool = False
    analysis_pipeline_queue_name: str = 'analysis'
    analysis_pipeline_ml_queue_name: str = 'analysis-ml'
    analysis_pipeline_batch_size: int = Field(default=100, ge=10, le=500)
    analysis_pipeline_retry_limit: int = Field(default=3, ge=0)
    analysis_pipeline_job_timeout_seconds: int = Field(default=1800, ge=120)
    analysis_pipeline_ml_job_timeout_seconds: int = Field(default=600, ge=120, le=1800)
    # This threshold is analysis-pipeline-specific and must remain distinct from the
    # existing evaluation_low_confidence_threshold submission heuristic.
    analysis_pipeline_primary_confidence_threshold: float = Field(default=0.55, ge=0.0, le=1.0)
    analysis_pipeline_model_release_name: str = (
        'hunterkart-proficiency-xlm-roberta-sentiment-analysis'
    )
    analysis_pipeline_model_root: str = 'models/sentiment/releases'
    analysis_pipeline_gemini_enabled: bool = False
    analysis_pipeline_gemini_model: str = 'gemini-2.5-flash-lite'
    # Keyphrase runtime assets are bootstrap-cached locally. Runtime code must reuse the
    # local Hugging Face cache and fail fast when KeyBERT or spaCy assets are unavailable.
    analysis_pipeline_keybert_model_name: str = (
        'sentence-transformers/paraphrase-xlm-r-multilingual-v1'
    )
    analysis_pipeline_keyphrase_top_k: int = Field(default=5, ge=1)
    analysis_pipeline_spacy_model_name: str = 'en_core_web_sm'
    analysis_pipeline_reconciliation_enabled: bool = False
    analysis_pipeline_reconciliation_cutover_at: datetime | None = None
    # Existing evaluator low-confidence detection is unrelated to analysis fallback routing.
    evaluation_low_confidence_threshold: float = 0.0
    evaluation_low_variance_threshold: float = 0.0
    evaluation_reused_text_min_similarity: float = 0.85
    evaluation_validation_min_completion_seconds: int = Field(default=30, ge=1, le=300)
    evaluation_validation_max_completion_seconds: int = Field(default=30, ge=1, le=300)
    evaluation_validation_uniformity_threshold_short: float = Field(
        default=0.9,
        ge=0.0,
        le=1.0,
    )
    evaluation_validation_uniformity_threshold_medium: float = Field(
        default=0.85,
        ge=0.0,
        le=1.0,
    )
    evaluation_validation_uniformity_threshold_long: float = Field(
        default=0.8,
        ge=0.0,
        le=1.0,
    )
    evaluation_validation_word_ratio_threshold: float = Field(default=0.35, ge=0.0, le=1.0)
    evaluation_validation_symbol_ratio_threshold: float = Field(default=0.6, ge=0.0, le=1.0)
    evaluation_validation_similarity_threshold: float = Field(default=0.92, ge=0.0, le=1.0)
    evaluation_validation_mild_profanity_terms: tuple[str, ...] = (
        'annoying',
        'dumb',
        'idiot',
        'stupid',
        'trash',
    )
    evaluation_validation_severe_profanity_terms: tuple[str, ...] = (
        'asshole',
        'bitch',
        'fuck',
        'shit',
        'whore',
    )
    evaluation_validation_low_information_phrases: tuple[str, ...] = (
        'good',
        'great',
        'n/a',
        'na',
        'nice',
        'no comment',
        'ok',
        'ok ok ok',
    )
    evaluation_min_window_days: int = 3
    evaluation_max_window_days: int = 365
    evaluation_allowed_assessment_periods: tuple[str, ...] = ('midterm', 'final')
    evaluation_min_start_lead_hours: int = Field(default=2, ge=0)
    evaluation_assignment_action_lock_minutes: int = Field(default=30, ge=0)
    evaluation_default_start_time: str = '06:00'
    evaluation_default_end_time: str = '23:59'
    evaluation_min_end_offset_days: int = Field(default=3, ge=1)
    evaluation_default_notification_enabled: bool = True
    evaluation_assignment_confirmation_phrase: str = 'SCHEDULE'
    evaluation_assignment_reminder_lead_days: int = 3
    template_import_max_file_mb: int = 5
    template_import_max_rows: int = 1000

    registration_public_status_url: str = 'http://localhost:5173/signup/register-university'
    registration_activation_url_template: str = (
        'http://localhost:5173/signup/university-activation/{token}'
    )
    university_admin_invitation_url_template: str = (
        'http://localhost:5173/signup/university-admin-activation/{token}'
    )
    registration_dashboard_poll_interval_seconds: int = 15
    registration_notifications_poll_interval_seconds: int = 15
    registration_workbench_poll_interval_seconds: int = 30
    registration_claim_heartbeat_interval_seconds: int = 60
    registration_claim_expiry_minutes: int = 15
    registration_confirmation_subject: str = 'We Received your University Registration Request'
    registration_approval_subject: str = 'Your University Registration was Approved!'
    registration_rejection_subject: str = 'Update on your University Registration'
    registration_activation_subject: str = 'Activate your Proficiency University Admin Account'
    university_admin_invitation_subject: str = (
        'You have been invited! Activate your University Admin Account.'
    )

    gemini_api_key: str | None = Field(
        default=None,
        validation_alias=AliasChoices('GEMINI_API_KEY', 'GOOGLE_GENAI_API_KEY'),
    )
    gemini_api_keys_sentiment: Annotated[list[str], NoDecode()] = Field(default_factory=list)
    gemini_api_keys_ai_suggestions: Annotated[list[str], NoDecode()] = Field(default_factory=list)
    gemini_default_model: str | None = 'gemini-2.5-flash-lite'
    environment: str = 'development'
    turnstile_enabled: bool = False
    turnstile_secret_key: str | None = None
    # Storage
    registration_upload_dir: str | None = None

    @model_validator(mode='after')
    def validate_secret_key(self) -> Settings:
        environment = self.environment.strip().lower()
        production_like = environment not in {'', 'development', 'dev', 'local', 'test', 'testing'}
        weak_secret = self.secret_key.strip().lower() in {'change-me', 'change-me-locally'}
        if production_like and weak_secret:
            raise ValueError('SECRET_KEY must be changed in non-local environments.')
        return self

    @field_validator('cors_origins', mode='before')
    @classmethod
    def parse_cors_origins(cls, value: Any) -> list[str]:
        if isinstance(value, str):
            candidate = value.strip()
            if not candidate:
                return []
            if candidate.startswith('['):
                try:
                    parsed = json.loads(candidate)
                    if isinstance(parsed, list):
                        return [str(origin) for origin in parsed]
                except json.JSONDecodeError:
                    pass
            return [
                origin.strip().strip('"').strip("'")
                for origin in candidate.split(',')
                if origin.strip()
            ]
        if isinstance(value, (list, tuple, set)):
            return [str(origin) for origin in value]
        return []

    @field_validator(
        'auth_forgot_ip_allowlist',
        'auth_email_change_ip_allowlist',
        'auth_password_change_ip_allowlist',
        'auth_pin_change_ip_allowlist',
        mode='before',
    )
    @classmethod
    def parse_ip_allowlist(cls, value: Any) -> list[str]:
        if value is None:
            return []
        if isinstance(value, (list, tuple, set)):
            return [str(entry).strip() for entry in value if str(entry).strip()]
        if isinstance(value, str):
            candidate = value.strip()
            if not candidate:
                return []
            if candidate.startswith('['):
                try:
                    parsed = json.loads(candidate)
                    if isinstance(parsed, list):
                        return [str(entry).strip() for entry in parsed if str(entry).strip()]
                except json.JSONDecodeError:
                    return []
            return [entry.strip() for entry in candidate.split(',') if entry.strip()]
        raise TypeError('auth_forgot_ip_allowlist must be string or list-like')

    @field_validator(
        'gemini_api_keys_sentiment',
        'gemini_api_keys_ai_suggestions',
        mode='before',
    )
    @classmethod
    def parse_gemini_api_key_pool(cls, value: Any) -> list[str]:
        if value is None:
            return []
        if isinstance(value, (list, tuple, set)):
            return [str(entry).strip() for entry in value if str(entry).strip()]
        if isinstance(value, str):
            candidate = value.strip()
            if not candidate:
                return []
            if candidate.startswith('['):
                try:
                    parsed = json.loads(candidate)
                except json.JSONDecodeError as exc:
                    raise ValueError('Gemini API key pools must be valid JSON arrays.') from exc
                if not isinstance(parsed, list):
                    raise TypeError('Gemini API key pools must be JSON arrays or comma-delimited.')
                return [str(entry).strip() for entry in parsed if str(entry).strip()]
            return [entry.strip() for entry in candidate.split(',') if entry.strip()]
        raise TypeError('Gemini API key pools must be string or list-like.')

    @field_validator('evaluation_default_start_time', 'evaluation_default_end_time')
    @classmethod
    def normalize_evaluation_clock_time(cls, value: str) -> str:
        candidate = value.strip()
        try:
            parsed = time.fromisoformat(candidate)
        except ValueError as exc:
            raise ValueError('evaluation schedule times must use HH:MM or HH:MM:SS format') from exc
        if parsed.second != 0 or parsed.microsecond != 0:
            raise ValueError('evaluation schedule times must not include seconds')
        return parsed.strftime('%H:%M')

    @field_validator(
        'analysis_pipeline_queue_name',
        'analysis_pipeline_ml_queue_name',
        'analysis_pipeline_model_release_name',
        'analysis_pipeline_model_root',
        'analysis_pipeline_gemini_model',
        'analysis_pipeline_keybert_model_name',
        'analysis_pipeline_spacy_model_name',
        'university_setup_import_queue_name',
        'university_setup_import_staging_dir',
    )
    @classmethod
    def validate_non_empty_analysis_strings(cls, value: str) -> str:
        candidate = value.strip()
        if not candidate:
            raise ValueError('analysis pipeline string settings must not be blank')
        return candidate

    @field_validator('rq_worker_redis_url')
    @classmethod
    def validate_rq_worker_redis_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        candidate = value.strip()
        if not candidate:
            raise ValueError('rq_worker_redis_url must not be blank')
        return candidate

    @field_validator('analysis_pipeline_reconciliation_cutover_at', mode='before')
    @classmethod
    def parse_analysis_pipeline_reconciliation_cutover_at(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator('analysis_pipeline_reconciliation_cutover_at')
    @classmethod
    def validate_analysis_pipeline_reconciliation_cutover_at(
        cls, value: datetime | None
    ) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError(
                'analysis_pipeline_reconciliation_cutover_at must include a timezone offset'
            )
        return value

    @field_validator(
        'auth_pin_verify_ladder_seconds',
        'email_queue_retry_intervals_seconds',
        mode='before',
    )
    @classmethod
    def parse_int_list(cls, value: Any) -> list[int]:
        if value is None:
            return []
        if isinstance(value, (list, tuple, set)):
            result: list[int] = []
            for item in value:
                try:
                    result.append(int(item))
                except (TypeError, ValueError):
                    continue
            return result
        if isinstance(value, str):
            candidate = value.strip()
            if not candidate:
                return []
            if candidate.startswith('['):
                try:
                    parsed = json.loads(candidate)
                    if isinstance(parsed, list):
                        result: list[int] = []
                        for item in parsed:
                            try:
                                result.append(int(item))
                            except (TypeError, ValueError):
                                continue
                        return result
                except json.JSONDecodeError:
                    return []
            parts = [p.strip() for p in candidate.split(',') if p.strip()]
            result: list[int] = []
            for p in parts:
                try:
                    result.append(int(p))
                except (TypeError, ValueError):
                    continue
            return result
        raise TypeError('value must be string or list-like')

    @property
    def redis_dsn(self) -> str:
        if self.redis_url:
            return self.redis_url
        password_part = f':{self.redis_password}@' if self.redis_password else ''
        return f'redis://{password_part}{self.redis_host}:{self.redis_port}/{self.redis_db}'

    @property
    def rq_worker_redis_dsn(self) -> str:
        if self.rq_worker_redis_url:
            return self.rq_worker_redis_url
        return self.redis_dsn


@lru_cache(1)
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
