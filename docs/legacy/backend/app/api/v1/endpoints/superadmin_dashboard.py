"""API endpoints for superadmin dashboard statistics."""
from typing import Dict, Any
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, and_

from app.api.v1.deps_superadmin import get_current_super_admin
from app.db.session import get_db
from app.db.models.user import SuperAdmin
from app.db.models.university import University, UniversityRegistrationRequest
from app.db.models.user import User

router = APIRouter()


@router.get("/dashboard/stats", response_model=Dict[str, Any])
async def get_dashboard_stats(
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get dashboard statistics for super admin.
    """
    # Count active universities
    active_universities_query = select(func.count(University.university_id)).where(
        and_(
            University.status == "active",
            University.is_active == True
        )
    )
    active_universities_result = await db.execute(active_universities_query)
    active_universities = active_universities_result.scalar() or 0
    
    # Count total users across all universities
    total_users_query = select(func.count(User.user_id)).where(
        and_(
            User.is_active == True,
            User.status.in_(["active", "inactive", "archived", "locked", "suspended"])
        )
    )
    total_users_result = await db.execute(total_users_query)
    total_users = total_users_result.scalar() or 0
    
    # Count pending registration requests
    pending_requests_query = select(func.count(UniversityRegistrationRequest.registration_request_id)).where(
        and_(
            UniversityRegistrationRequest.status == "submitted",
            UniversityRegistrationRequest.is_active == True
        )
    )
    pending_requests_result = await db.execute(pending_requests_query)
    pending_requests = pending_requests_result.scalar() or 0
    
    return {
        "active_universities": active_universities,
        "total_users": total_users,
        "pending_requests": pending_requests
    }


@router.get("/profile")
async def get_superadmin_profile(
    super_admin: SuperAdmin = Depends(get_current_super_admin)
):
    """Get current superadmin profile information"""
    return {
        "super_admin_id": super_admin.super_admin_id,
        "username": super_admin.username,
        "email": super_admin.email,
        "first_name": super_admin.first_name,
        "last_name": super_admin.last_name,
        "middle_name": super_admin.middle_name
    }






