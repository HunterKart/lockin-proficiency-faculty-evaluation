"""Dependencies for superadmin authentication and authorization."""
from typing import Optional, List, Dict, Any
from datetime import datetime

from fastapi import Depends, HTTPException, status, Security
from fastapi.security import OAuth2PasswordBearer, SecurityScopes
from sqlalchemy.ext.asyncio import AsyncSession
from jose import jwt, JWTError

from app.core.config import settings
from app.core.security import decode_token
from app.db.repositories.super_admins import get_super_admin_by_username, update_super_admin_last_login
from app.db.repositories.activity_logs import log_super_admin_activity
from app.db.session import get_db
from app.db.models.user import SuperAdmin


# Separate OAuth2 scheme for superadmin authentication
oauth2_scheme_superadmin = OAuth2PasswordBearer(
    tokenUrl="/api/v1/superadmin/login",
    scheme_name="superadmin"
)


async def get_current_super_admin(
    security_scopes: SecurityScopes = None,
    token: str = Depends(oauth2_scheme_superadmin),
    db: AsyncSession = Depends(get_db)
) -> SuperAdmin:
    """
    Validate and return the current super admin from a JWT token.
    
    Args:
        security_scopes: Security scopes for the route
        token: JWT token
        db: Database session
        
    Returns:
        SuperAdmin: The authenticated super admin
        
    Raises:
        HTTPException: If authentication fails
    """
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate superadmin credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    
    try:
        # Decode the token
        payload = decode_token(token)
        username: str = payload.get("sub")
        if username is None:
            raise credentials_exception
        
        # Verify it's a superadmin token
        role_type = payload.get("role_type")
        if role_type != "super_admin":
            raise credentials_exception
    except JWTError:
        raise credentials_exception
    
    # Get the superadmin from the database
    super_admin = await get_super_admin_by_username(db, username)
    if super_admin is None:
        raise credentials_exception
    
    # Check if superadmin account is active
    if super_admin.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Superadmin account is inactive",
        )
    
    # Update last login time (in background)
    # Note: We don't log authentication here to avoid redundant logs
    # Authentication is already logged during the login process
    await update_super_admin_last_login(db, super_admin.super_admin_id)
    
    return super_admin
