"""Repository for user activity logs."""
from typing import List, Optional, Dict, Any, Union
from datetime import datetime, date

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import and_, or_, func, between

from app.db.models.activity import UserActivityLog
from app.schemas.superadmin import ActivityLogCreate
from app.core.logging import is_crucial_event


async def create_activity_log(
    db: AsyncSession,
    activity_log: ActivityLogCreate
) -> UserActivityLog:
    """
    Create a new activity log entry.
    
    Args:
        db: Database session
        activity_log: ActivityLogCreate object with log details
        
    Returns:
        Created UserActivityLog object
    """
    db_log = UserActivityLog(
        user_id=activity_log.user_id,
        super_admin_id=activity_log.super_admin_id,
        activity_type=activity_log.activity_type,
        activity_description=activity_log.activity_description
    )
    
    db.add(db_log)
    await db.commit()
    await db.refresh(db_log)
    return db_log


async def get_activity_logs(
    db: AsyncSession,
    filters: Dict[str, Any] = None,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    offset: int = 0,
    limit: int = 100
) -> List[UserActivityLog]:
    """
    Get activity logs with filtering and pagination.
    
    Args:
        db: Database session
        filters: Dictionary of filters to apply (user_id, super_admin_id, activity_type)
        date_from: Start date for filtering logs
        date_to: End date for filtering logs
        offset: Number of records to skip
        limit: Maximum number of records to return
        
    Returns:
        List of UserActivityLog objects
    """
    query = select(UserActivityLog)
    
    # Apply filters
    if filters:
        conditions = []
        
        if filters.get("user_id"):
            conditions.append(UserActivityLog.user_id == filters["user_id"])
        
        if filters.get("super_admin_id"):
            conditions.append(UserActivityLog.super_admin_id == filters["super_admin_id"])
        
        if filters.get("activity_type"):
            conditions.append(UserActivityLog.activity_type == filters["activity_type"])
            
        if conditions:
            query = query.where(and_(*conditions))
    
    # Apply date range filter
    if date_from and date_to:
        query = query.where(
            func.date(UserActivityLog.created_at).between(date_from, date_to)
        )
    elif date_from:
        query = query.where(func.date(UserActivityLog.created_at) >= date_from)
    elif date_to:
        query = query.where(func.date(UserActivityLog.created_at) <= date_to)
    
    # Apply pagination
    query = query.order_by(UserActivityLog.created_at.desc())
    query = query.offset(offset).limit(limit)
    
    result = await db.execute(query)
    return result.scalars().all()


async def get_activity_log_by_id(
    db: AsyncSession,
    log_id: int
) -> Optional[UserActivityLog]:
    """
    Get a specific activity log by its ID.
    
    Args:
        db: Database session
        log_id: ID of the log to retrieve
        
    Returns:
        UserActivityLog object if found, None otherwise
    """
    query = select(UserActivityLog).where(UserActivityLog.activity_log_id == log_id)
    result = await db.execute(query)
    return result.scalars().first()


async def log_user_activity(
    db: AsyncSession,
    user_id: int,
    activity_type: str,
    activity_description: str
) -> Optional[UserActivityLog]:
    """
    Convenience function to log user activity.
    Only logs events that are considered crucial.
    
    Args:
        db: Database session
        user_id: ID of the user performing the action
        activity_type: Type of activity
        activity_description: Description of the activity
        
    Returns:
        Created UserActivityLog object if logged, None if event was not crucial
    """
    # Only log crucial events
    if not is_crucial_event(activity_type):
        return None
        
    log = ActivityLogCreate(
        user_id=user_id,
        super_admin_id=None,
        activity_type=activity_type,
        activity_description=activity_description
    )
    return await create_activity_log(db, log)


async def log_super_admin_activity(
    db: AsyncSession,
    super_admin_id: int,
    activity_type: str,
    activity_description: str
) -> Optional[UserActivityLog]:
    """
    Convenience function to log super admin activity.
    Only logs events that are considered crucial.
    
    Args:
        db: Database session
        super_admin_id: ID of the super admin performing the action
        activity_type: Type of activity
        activity_description: Description of the activity
        
    Returns:
        Created UserActivityLog object if logged, None if event was not crucial
    """
    # Only log crucial events
    if not is_crucial_event(activity_type):
        return None
        
    log = ActivityLogCreate(
        user_id=None,
        super_admin_id=super_admin_id,
        activity_type=activity_type,
        activity_description=activity_description
    )
    return await create_activity_log(db, log)
