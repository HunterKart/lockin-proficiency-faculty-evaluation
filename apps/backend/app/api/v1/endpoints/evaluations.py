from __future__ import annotations

from fastapi import APIRouter

from app.api.v1.endpoints import (
    evaluations_ai_suggestions,
    evaluations_periods,
    evaluations_templates,
)

router = APIRouter(prefix='/evaluations', tags=['Evaluations'])
router.include_router(evaluations_templates.router)
router.include_router(evaluations_periods.router)
router.include_router(evaluations_ai_suggestions.router)


__all__ = ['router']
