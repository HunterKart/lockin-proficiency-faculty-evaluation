from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import settings

app = FastAPI(title=settings.app_name, version='0.1.0')

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins or ['http://localhost:5173'],
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
)


@app.get('/', tags=['Root'], summary='API metadata')
async def read_root() -> dict[str, str]:
    return {'message': settings.app_name}


@app.get('/healthz', tags=['Health'], include_in_schema=False)
async def service_health() -> dict[str, str]:
    return {'status': 'ok'}


app.include_router(api_router, prefix=settings.api_v1_prefix)
