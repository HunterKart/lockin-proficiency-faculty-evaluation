from fastapi import APIRouter

from app.api.v1.endpoints import health, public_contact

api_router = APIRouter()

api_router.include_router(health.router)
api_router.include_router(public_contact.router)
