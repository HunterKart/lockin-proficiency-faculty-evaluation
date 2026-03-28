from __future__ import annotations

from fastapi import APIRouter

from app.api.v1.endpoints import evaluations_periods, evaluations_templates

router = APIRouter(prefix='/evaluations', tags=['Evaluations'])
router.include_router(evaluations_templates.router)
router.include_router(evaluations_periods.router)


__all__ = ['router']
