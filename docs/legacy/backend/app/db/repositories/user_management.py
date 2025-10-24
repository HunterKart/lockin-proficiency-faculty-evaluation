"""Repository for user management operations by superadmin."""
from typing import List, Optional, Dict, Any
import csv
import io
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import or_, and_, not_, func, delete, text
from sqlalchemy.orm import joinedload

from app.db.models.user import User, UserRole
from app.db.models.university import University
from app.schemas.superadmin import UserCreateBulk, UserCreate


async def get_users_by_university(
    db: AsyncSession,
    university_id: int,
    filters: Dict[str, Any] = None,
    offset: int = 0,
    limit: int = 100
) -> List[Dict[str, Any]]:
    """
    Get all users from a specific university with filters and pagination.
    
    Args:
        db: Database session
        university_id: ID of the university
        filters: Dictionary of filters to apply (role, status, search_term)
        offset: Number of records to skip
        limit: Maximum number of records to return
        
    Returns:
        List of dictionaries containing user data
    """
    query = select(User).where(User.university_id == university_id)
    
    if filters:
        if filters.get("status"):
            query = query.where(User.status == filters["status"])
            
        if filters.get("search_term"):
            search = f"%{filters['search_term']}%"
            query = query.where(
                or_(
                    User.last_name.ilike(search),
                    User.first_name.ilike(search),
                    User.email.ilike(search),
                    User.school_id.ilike(search)
                )
            )
            
        if filters.get("role"):
            # Join with UserRole to filter by role
            query = (
                select(User)
                .join(UserRole, User.user_id == UserRole.user_id)
                .where(
                    and_(
                        User.university_id == university_id,
                        UserRole.role == filters["role"],
                        UserRole.is_active == True
                    )
                )
            )
    
    # Apply pagination
    query = query.order_by(User.last_name, User.first_name)
    query = query.offset(offset).limit(limit)
    
    # Include user roles in the result
    query = query.options(joinedload(User.roles))
    
    result = await db.execute(query)
    users = result.unique().scalars().all()
    
    # Convert ORM objects to dictionaries
    user_dicts = []
    for user in users:
        user_dict = {
            "user_id": user.user_id,
            "university_id": user.university_id,
            "school_id": user.school_id,
            "username": user.username,
            "email": user.email,
            "last_name": user.last_name,
            "first_name": user.first_name,
            "middle_name": user.middle_name,
            "status": user.status,
            "roles": [{"role": role.role, "is_active": role.is_active} for role in user.roles]
        }
        user_dicts.append(user_dict)
    
    return user_dicts


async def count_users_by_university(
    db: AsyncSession,
    university_id: int,
    filters: Dict[str, Any] = None
) -> int:
    """
    Count total users in a university with filters.
    
    Args:
        db: Database session
        university_id: ID of the university
        filters: Dictionary of filters to apply (role, status, search_term)
        
    Returns:
        Count of users
    """
    query = select(func.count()).select_from(User).where(User.university_id == university_id)
    
    if filters:
        if filters.get("status"):
            query = query.where(User.status == filters["status"])
            
        if filters.get("search_term"):
            search = f"%{filters['search_term']}%"
            query = query.where(
                or_(
                    User.last_name.ilike(search),
                    User.first_name.ilike(search),
                    User.email.ilike(search),
                    User.school_id.ilike(search)
                )
            )
            
        if filters.get("role"):
            # Join with UserRole to filter by role
            query = (
                select(func.count(User.user_id))
                .join(UserRole, User.user_id == UserRole.user_id)
                .where(
                    and_(
                        User.university_id == university_id,
                        UserRole.role == filters["role"],
                        UserRole.is_active == True
                    )
                )
            )
    
    result = await db.execute(query)
    return result.scalar()


async def create_user(
    db: AsyncSession,
    user_data: UserCreate,
    password_hash: str
) -> Dict[str, Any]:
    """
    Create a new user.
    
    Args:
        db: Database session
        user_data: UserCreate object with user details
        password_hash: Hashed password
        
    Returns:
        Dictionary containing user data
        
    Raises:
        ValueError: If a user with the same email or username already exists
    """
    try:
        # Check if user with same email already exists
        query = select(User).where(User.email == user_data.email)
        result = await db.execute(query)
        existing_user = result.scalars().first()
        if existing_user:
            raise ValueError(f"A user with email '{user_data.email}' already exists")
        
        # Check if user with same username already exists
        query = select(User).where(User.username == user_data.username)
        result = await db.execute(query)
        existing_user = result.scalars().first()
        if existing_user:
            raise ValueError(f"A user with username '{user_data.username}' already exists")
        
        # Create new user
        db_user = User(
            university_id=user_data.university_id,
            school_id=user_data.school_id,
            username=user_data.username,
            email=user_data.email,
            password_hash=password_hash,
            last_name=user_data.last_name,
            first_name=user_data.first_name,
            middle_name=user_data.middle_name,
            profile_photo_path=user_data.profile_photo_path,
            status=user_data.status,
            email_verified=user_data.email_verified,
            is_active=True
        )
        
        db.add(db_user)
        await db.commit()
        await db.refresh(db_user)
        
        # Create user roles
        user_roles = []
        for role in user_data.roles:
            db_role = UserRole(
                user_id=db_user.user_id,
                role=role,
                is_active=True
            )
            db.add(db_role)
            # Keep track of roles we're adding
            user_roles.append({
                "role": role,
                "assigned_at": datetime.utcnow(),
                "is_active": True
            })
        
        await db.commit()
        
        # Convert user object to dictionary without accessing the roles relationship
        user_dict = {
            "user_id": db_user.user_id,
            "university_id": db_user.university_id,
            "school_id": db_user.school_id,
            "username": db_user.username,
            "email": db_user.email,
            "last_name": db_user.last_name,
            "first_name": db_user.first_name,
            "middle_name": db_user.middle_name,
            "profile_photo_path": db_user.profile_photo_path,
            "status": db_user.status,
            "email_verified": db_user.email_verified,
            "last_login_at": db_user.last_login_at,
            "created_at": db_user.created_at,
            "updated_at": db_user.updated_at,
            "roles": user_roles  # Use our manually tracked roles instead of accessing db_user.roles
        }
        
        return user_dict
    except ValueError as e:
        # Re-raise ValueError for handling in the endpoint
        raise
    except Exception as e:
        # Rollback transaction on error
        await db.rollback()
        # Check for integrity errors (duplicate keys)
        if "Duplicate entry" in str(e) and "for key 'email'" in str(e):
            raise ValueError(f"A user with email '{user_data.email}' already exists")
        elif "Duplicate entry" in str(e) and "for key 'username'" in str(e):
            raise ValueError(f"A user with username '{user_data.username}' already exists")
        elif "Duplicate entry" in str(e) and "for key 'school_id'" in str(e):
            raise ValueError(f"A user with school ID '{user_data.school_id}' already exists")
        else:
            # Re-raise other exceptions
            raise


async def process_bulk_import(
    db: AsyncSession,
    university_id: int,
    csv_content: str,
    hash_password_func
) -> Dict[str, Any]:
    """
    Process bulk user import from CSV.
    
    Args:
        db: Database session
        university_id: ID of the university to associate users with
        csv_content: CSV content as string
        hash_password_func: Function to hash passwords
        
    Returns:
        Dictionary with success and error counts and details
    """
    results = {
        "success_count": 0,
        "error_count": 0,
        "errors": [],
        "created_users": []
    }
    
    csv_file = io.StringIO(csv_content)
    reader = csv.DictReader(csv_file)
    
    expected_fields = {
        "school_id", "username", "email", "password", "last_name", "first_name", 
        "middle_name", "roles", "status"
    }
    
    # Validate header
    if not all(field in reader.fieldnames for field in expected_fields):
        missing = expected_fields - set(reader.fieldnames)
        results["errors"].append(f"Missing required fields in CSV: {', '.join(missing)}")
        results["error_count"] += 1
        return results
    
    row_number = 2  # Start at 2 because row 1 is header
    for row in reader:
        try:
            # Basic validation
            if not row["school_id"] or not row["username"] or not row["email"] or not row["last_name"] or not row["first_name"]:
                results["errors"].append(f"Row {row_number}: Missing required fields")
                results["error_count"] += 1
                row_number += 1
                continue
            
            # Check for duplicate school_id in university
            query = select(User).where(
                and_(
                    User.university_id == university_id,
                    User.school_id == row["school_id"]
                )
            )
            result = await db.execute(query)
            if result.scalars().first():
                results["errors"].append(f"Row {row_number}: School ID {row['school_id']} already exists")
                results["error_count"] += 1
                row_number += 1
                continue
                
            # Check for duplicate email
            query = select(User).where(User.email == row["email"])
            result = await db.execute(query)
            if result.scalars().first():
                results["errors"].append(f"Row {row_number}: Email {row['email']} already exists")
                results["error_count"] += 1
                row_number += 1
                continue
            
            # Check for duplicate username
            query = select(User).where(User.username == row["username"])
            result = await db.execute(query)
            if result.scalars().first():
                results["errors"].append(f"Row {row_number}: Username {row['username']} already exists")
                results["error_count"] += 1
                row_number += 1
                continue
            
            # Process roles
            roles = [role.strip() for role in row["roles"].split(",") if role.strip()]
            valid_roles = {"student", "faculty", "admin", "department_head"}
            if not all(role in valid_roles for role in roles):
                invalid_roles = [role for role in roles if role not in valid_roles]
                results["errors"].append(f"Row {row_number}: Invalid roles: {', '.join(invalid_roles)}")
                results["error_count"] += 1
                row_number += 1
                continue
            
            # Process status
            status = row["status"].strip() if row["status"] else "active"
            valid_statuses = {"active", "inactive", "archived", "locked", "suspended"}
            if status not in valid_statuses:
                results["errors"].append(f"Row {row_number}: Invalid status: {status}")
                results["error_count"] += 1
                row_number += 1
                continue
            
            # Create user
            user_data = UserCreate(
                university_id=university_id,
                school_id=row["school_id"],
                username=row["username"],
                email=row["email"],
                last_name=row["last_name"],
                first_name=row["first_name"],
                middle_name=row.get("middle_name", ""),
                profile_photo_path=None,
                status=status,
                email_verified=False,
                roles=roles
            )
            
            # Hash password
            password_hash = hash_password_func(row["password"])
            
            # Create user in DB
            user = await create_user(db, user_data, password_hash)
            
            results["success_count"] += 1
            results["created_users"].append({
                "user_id": user.user_id,
                "school_id": user.school_id,
                "name": f"{user.first_name} {user.last_name}"
            })
            
        except Exception as e:
            results["errors"].append(f"Row {row_number}: Error processing user - {str(e)}")
            results["error_count"] += 1
        
        row_number += 1
    
    return results


async def get_user_dict(db: AsyncSession, user: User) -> Dict[str, Any]:
    """
    Helper function to convert a User ORM object to a dictionary with roles.
    
    Args:
        db: Database session
        user: User ORM object
        
    Returns:
        Dictionary representation of the user
    """
    # Get user roles separately to avoid lazy loading issues
    roles_query = select(UserRole).where(UserRole.user_id == user.user_id)
    roles_result = await db.execute(roles_query)
    roles = roles_result.scalars().all()
    
    # Manually create role dictionaries
    user_roles = []
    for role in roles:
        user_roles.append({
            "role": role.role,
            "assigned_at": role.assigned_at,
            "is_active": role.is_active
        })
    
    # Convert user object to dictionary
    user_dict = {
        "user_id": user.user_id,
        "university_id": user.university_id,
        "school_id": user.school_id,
        "username": user.username,
        "email": user.email,
        "last_name": user.last_name,
        "first_name": user.first_name,
        "middle_name": user.middle_name,
        "profile_photo_path": user.profile_photo_path,
        "status": user.status,
        "email_verified": user.email_verified,
        "last_login_at": user.last_login_at,
        "created_at": user.created_at,
        "updated_at": user.updated_at,
        "roles": user_roles
    }
    
    return user_dict

async def update_user(
    db: AsyncSession,
    user_id: int,
    user_data: Dict[str, Any]
) -> Optional[Dict[str, Any]]:
    """
    Update user information.
    
    Args:
        db: Database session
        user_id: ID of the user to update
        user_data: Dictionary containing user fields to update
        
    Returns:
        Dictionary with updated user data if found, None otherwise
    """
    # Get the user
    query = select(User).where(User.user_id == user_id)
    result = await db.execute(query)
    user = result.scalars().first()
    
    if not user:
        return None
    
    # Update user fields
    if 'school_id' in user_data and user_data['school_id'] is not None:
        user.school_id = user_data['school_id']
    
    if 'username' in user_data and user_data['username'] is not None:
        user.username = user_data['username']
    
    if 'last_name' in user_data and user_data['last_name'] is not None:
        user.last_name = user_data['last_name']
    
    if 'first_name' in user_data and user_data['first_name'] is not None:
        user.first_name = user_data['first_name']
    
    if 'middle_name' in user_data and user_data['middle_name'] is not None:
        user.middle_name = user_data['middle_name']
    
    if 'status' in user_data and user_data['status'] is not None:
        user.status = user_data['status']
        
        # Update is_active flag based on status
        if user_data['status'] == "active":
            user.is_active = True
        elif user_data['status'] in ["inactive", "archived", "locked", "suspended"]:
            user.is_active = False
    
    # Update roles if provided
    if 'roles' in user_data and user_data['roles'] is not None:
        # Get existing roles
        roles_query = select(UserRole).where(UserRole.user_id == user_id)
        roles_result = await db.execute(roles_query)
        existing_roles = {role.role: role for role in roles_result.scalars().all()}
        
        # Process each role in the request
        for role_name in user_data['roles']:
            if role_name not in existing_roles:
                # Add new role
                new_role = UserRole(
                    user_id=user_id,
                    role=role_name,
                    is_active=True
                )
                db.add(new_role)
            elif not existing_roles[role_name].is_active:
                # Reactivate existing but inactive role
                existing_roles[role_name].is_active = True
        
        # Deactivate roles not in the request
        for role_name, role in existing_roles.items():
            if role_name not in user_data['roles'] and role.is_active:
                role.is_active = False
    
    # Save changes to the database
    await db.commit()
    await db.refresh(user)
    
    # Convert to dictionary and return
    return await get_user_dict(db, user)

async def delete_user(
    db: AsyncSession,
    user_id: int
) -> bool:
    """
    Permanently delete a user from the database.
    
    Args:
        db: Database session
        user_id: ID of the user to delete
        
    Returns:
        True if user was successfully deleted, False otherwise
    """
    # Get the user first
    query = select(User).where(User.user_id == user_id)
    result = await db.execute(query)
    user = result.scalars().first()
    
    if not user:
        return False
    
    try:
        # First, delete related user roles
        await db.execute(
            delete(UserRole).where(UserRole.user_id == user_id)
        )
        
        # Then delete user from user_department_assignments if exists
        try:
            await db.execute(
                text("DELETE FROM user_department_assignments WHERE user_id = :user_id")
                .bindparams(user_id=user_id)
            )
        except Exception as dept_error:
            pass
        
        # Finally delete the user
        await db.execute(
            delete(User).where(User.user_id == user_id)
        )
        
        await db.commit()
        return True
    except Exception as e:
        await db.rollback()
        return False

async def update_user_status(
    db: AsyncSession,
    user_id: int,
    status: str
) -> Optional[Dict[str, Any]]:
    """
    Update a user's status.
    
    Args:
        db: Database session
        user_id: ID of the user to update
        status: New status
        
    Returns:
        Dictionary with updated user data if found, None otherwise
    """
    query = select(User).where(User.user_id == user_id)
    result = await db.execute(query)
    user = result.scalars().first()
    
    if not user:
        return None
    
    user.status = status
    
    # Update is_active flag based on status
    if status == "active":
        user.is_active = True
    elif status in ["inactive", "archived", "locked", "suspended"]:
        user.is_active = False
        
    await db.commit()
    await db.refresh(user)
    
    # Convert to dictionary and return
    return await get_user_dict(db, user)
