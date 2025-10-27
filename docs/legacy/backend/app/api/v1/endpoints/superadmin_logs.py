"""API endpoints for superadmin activity logs and audit."""
from typing import List, Dict, Any, Optional
from datetime import date, timedelta
from fastapi import APIRouter, Depends, HTTPException, status, Query, Path

from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps_superadmin import get_current_super_admin
from app.db.repositories.activity_logs import get_activity_logs, log_super_admin_activity
from app.db.session import get_db
from app.db.models.user import SuperAdmin
from app.schemas.superadmin import ActivityLogOut, ActivityLogFilter


router = APIRouter()


@router.get("/activity-logs", response_model=Dict[str, Any])
async def get_activity_logs_endpoint(
    user_id: Optional[int] = Query(None, description="Filter by user ID"),
    super_admin_id: Optional[int] = Query(None, description="Filter by super admin ID"),
    activity_type: Optional[str] = Query(None, description="Filter by activity type"),
    date_from: Optional[date] = Query(None, description="Filter by date from"),
    date_to: Optional[date] = Query(None, description="Filter by date to"),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(10, ge=1, le=100, description="Items per page"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get activity logs with filtering and pagination.
    """
    # Calculate offset
    offset = (page - 1) * page_size
    
    # Build filters
    filters = {}
    if user_id:
        filters["user_id"] = user_id
    if super_admin_id:
        filters["super_admin_id"] = super_admin_id
    if activity_type:
        filters["activity_type"] = activity_type
    
    # Get logs
    logs = await get_activity_logs(
        db,
        filters=filters,
        date_from=date_from,
        date_to=date_to,
        offset=offset,
        limit=page_size
    )
    
    # For simplicity, we'll fetch all logs and count them
    # In a real-world scenario, you'd use a COUNT query
    all_logs = await get_activity_logs(
        db, 
        filters=filters,
        date_from=date_from,
        date_to=date_to
    )
    total = len(all_logs)
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "activity_log_view",
        f"Super admin {super_admin.username} viewed activity logs"
    )
    
    return {
        "items": logs,
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": (total + page_size - 1) // page_size  # Ceiling division
    }


@router.get("/recent-activity", response_model=List[ActivityLogOut])
async def get_recent_activity(
    limit: int = Query(10, ge=1, le=50, description="Number of recent activities to fetch"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> List[ActivityLogOut]:
    """
    Get the most recent activity logs.
    """
    # Get logs for the past 7 days (as a reasonable default)
    date_from = date.today() - timedelta(days=7)
    
    logs = await get_activity_logs(
        db,
        date_from=date_from,
        limit=limit
    )
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "recent_activity_view",
        f"Super admin {super_admin.username} viewed recent activity"
    )
    
    return logs


@router.get("/activity-logs/super-admins", response_model=List[ActivityLogOut])
async def get_super_admin_activities(
    super_admin_id: Optional[int] = Query(None, description="Filter by super admin ID"),
    date_from: Optional[date] = Query(None, description="Filter by date from"),
    date_to: Optional[date] = Query(None, description="Filter by date to"),
    limit: int = Query(100, ge=1, le=1000, description="Maximum number of logs to retrieve"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> List[ActivityLogOut]:
    """
    Get all super admin activity logs.
    """
    # Build filters
    filters = {"super_admin_id": super_admin_id} if super_admin_id else {}
    
    # If no date filters provided, get logs from the past month
    if not date_from:
        date_from = date.today() - timedelta(days=30)
    
    logs = await get_activity_logs(
        db,
        filters=filters,
        date_from=date_from,
        date_to=date_to,
        limit=limit
    )
    
    # Filter for logs that have a super_admin_id
    super_admin_logs = [log for log in logs if log.super_admin_id is not None]
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "super_admin_activity_view",
        f"Super admin {super_admin.username} viewed super admin activities"
    )
    
    return super_admin_logs


@router.get("/activity-logs/users", response_model=List[ActivityLogOut])
async def get_user_activities(
    user_id: Optional[int] = Query(None, description="Filter by user ID"),
    date_from: Optional[date] = Query(None, description="Filter by date from"),
    date_to: Optional[date] = Query(None, description="Filter by date to"),
    limit: int = Query(100, ge=1, le=1000, description="Maximum number of logs to retrieve"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> List[ActivityLogOut]:
    """
    Get user activity logs.
    """
    # Build filters
    filters = {"user_id": user_id} if user_id else {}
    
    # If no date filters provided, get logs from the past month
    if not date_from:
        date_from = date.today() - timedelta(days=30)
    
    logs = await get_activity_logs(
        db,
        filters=filters,
        date_from=date_from,
        date_to=date_to,
        limit=limit
    )
    
    # Filter for logs that have a user_id
    user_logs = [log for log in logs if log.user_id is not None]
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "user_activity_view",
        f"Super admin {super_admin.username} viewed user activities"
    )
    
    return user_logs
