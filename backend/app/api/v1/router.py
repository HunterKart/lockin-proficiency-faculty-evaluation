from fastapi import APIRouter

from app.api.v1.endpoints import auth, health, public_contact, users

api_router = APIRouter()

api_router.include_router(health.router)
api_router.include_router(public_contact.router)
api_router.include_router(auth.router)
api_router.include_router(users.router)
