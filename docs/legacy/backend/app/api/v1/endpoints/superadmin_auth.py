"""API endpoints for superadmin authentication."""
from datetime import timedelta
from typing import Dict, Any

from fastapi import APIRouter, Depends, HTTPException, status, Response, Body
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import create_access_token, verify_password
from app.db.repositories.super_admins import get_super_admin_by_username, update_super_admin_last_login
from app.db.repositories.activity_logs import log_super_admin_activity
from app.db.session import get_db
from app.db.models.user import SuperAdmin
from app.schemas.superadmin import SuperAdminToken
from app.schemas.superadmin import SuperAdminCreate


router = APIRouter()


@router.post("/login", response_model=SuperAdminToken)
async def superadmin_login(
    response: Response,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: AsyncSession = Depends(get_db)
) -> Dict[str, str]:
    """
    Authenticate a superadmin.
    
    Args:
        response: FastAPI Response object
        form_data: OAuth2 form data
        db: Database session
        
    Returns:
        Dict with access token and token type
        
    Raises:
        HTTPException: If authentication fails
    """
    # Get superadmin from database
    super_admin = await get_super_admin_by_username(db, form_data.username)
    
    if not super_admin or not verify_password(form_data.password, super_admin.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    # Check if superadmin account is active
    if super_admin.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Superadmin account is inactive",
        )
    
    # Create access token
    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(
        subject=super_admin.username, 
        expires_delta=access_token_expires,
        role_type="super_admin",
        user_data={
            "super_admin_id": super_admin.super_admin_id,
            "name": f"{super_admin.first_name} {super_admin.last_name}"
        }
    )
    
    # Update last login time
    await update_super_admin_last_login(db, super_admin.super_admin_id)
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "login",
        f"Super admin {super_admin.username} logged in"
    )
    
    return {"access_token": access_token, "token_type": "bearer"}


@router.post("/verify-pin", response_model=Dict[str, bool])
async def verify_superadmin_pin(
    pin_data: Dict[str, str] = Body(...),
    db: AsyncSession = Depends(get_db)
) -> Dict[str, bool]:
    """
    Verify a superadmin's PIN code.
    
    Args:
        pin_data: Dict with username and pin_code
        db: Database session
        
    Returns:
        Dict with verification result
        
    Raises:
        HTTPException: If verification fails
    """
    username = pin_data.get("username")
    pin_code = pin_data.get("pin_code")
    
    if not username or not pin_code:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username and PIN code are required",
        )
    
    # Get superadmin from database
    super_admin = await get_super_admin_by_username(db, username)
    
    if not super_admin:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Superadmin not found",
        )
    
    # Verify PIN code
    is_valid = (super_admin.super_admin_pin_code == pin_code)
    
    # Log the attempt
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "pin_verification",
        f"PIN verification for {super_admin.username}: {'successful' if is_valid else 'failed'}"
    )
    
    return {"valid": is_valid}