from __future__ import annotations

from fastapi import APIRouter

router = APIRouter(prefix='/evaluations', tags=['Evaluations'])
# Router placeholder for evaluation lifecycle APIs.
# Actual endpoints (templates, periods, evaluator flows) will be registered here based on
# the contracts defined under `specs/006-faculty-evaluation-flow/contracts`.


__all__ = ['router']
