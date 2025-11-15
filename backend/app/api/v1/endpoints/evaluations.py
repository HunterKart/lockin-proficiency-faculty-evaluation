from __future__ import annotations

from fastapi import APIRouter

from app.api.v1.endpoints import evaluations_templates

router = APIRouter(prefix='/evaluations', tags=['Evaluations'])
router.include_router(evaluations_templates.router)


__all__ = ['router']
