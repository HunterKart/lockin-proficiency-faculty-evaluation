from typing import Optional, List
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.db.models.user import User, UserRole
from app.core.security import get_password_hash


class UserRepository:
    @staticmethod
    async def get_by_username(db: AsyncSession, username: str) -> Optional[User]:
        """
        Get a user by username.
        
        Args:
            db: The database session
            username: The username to search for
            
        Returns:
            The user if found, None otherwise
        """
        result = await db.execute(select(User).where(User.username == username))
        return result.scalars().first()
    
    @staticmethod
    async def get_by_email(db: AsyncSession, email: str) -> Optional[User]:
        """
        Get a user by email.
        
        Args:
            db: The database session
            email: The email to search for
            
        Returns:
            The user if found, None otherwise
        """
        result = await db.execute(select(User).where(User.email == email))
        return result.scalars().first()

    @staticmethod
    async def get_user_roles(db: AsyncSession, user_id: int) -> List[str]:
        """
        Get all roles for a user.
        
        Args:
            db: The database session
            user_id: The ID of the user
            
        Returns:
            List of role names
        """
        result = await db.execute(
            select(UserRole.role).where(
                UserRole.user_id == user_id,
                UserRole.is_active == True
            )
        )
        roles = result.scalars().all()
        return [role for role in roles]

    @staticmethod
    async def check_user_role(db: AsyncSession, user_id: int, role: str) -> bool:
        """
        Check if a user has a specific role.
        
        Args:
            db: The database session
            user_id: The ID of the user
            role: The role to check for
            
        Returns:
            True if the user has the role, False otherwise
        """
        roles = await UserRepository.get_user_roles(db, user_id)
        return role in roles

    @staticmethod
    async def create(db: AsyncSession, user_data: dict) -> User:
        """
        Create a new user.
        
        Args:
            db: The database session
            user_data: Dictionary with user data
            
        Returns:
            The created user
        """
        hashed_password = get_password_hash(user_data["password"])
        db_user = User(
            university_id=user_data["university_id"],
            school_id=user_data["school_id"],
            username=user_data["username"],
            email=user_data["email"],
            password_hash=hashed_password,
            last_name=user_data["last_name"],
            first_name=user_data["first_name"],
            middle_name=user_data.get("middle_name"),
            status="active",
            email_verified=False,
            is_active=True
        )
        db.add(db_user)
        await db.commit()
        await db.refresh(db_user)
        return db_user

    @staticmethod
    async def get_by_school_id(db: AsyncSession, university_id: int, school_id: str) -> Optional[User]:
        """
        Get a user by school ID within a specific university.
        
        Args:
            db: The database session
            university_id: The university ID
            school_id: The school ID to search for
            
        Returns:
            The user if found, None otherwise
        """
        result = await db.execute(
            select(User).where(
                User.university_id == university_id,
                User.school_id == school_id
            )
        )
        return result.scalars().first()
    
    @staticmethod
    async def get_by_username_and_university(db: AsyncSession, university_id: int, username: str) -> Optional[User]:
        """
        Get a user by username within a specific university.
        
        Args:
            db: The database session
            university_id: The university ID
            username: The username to search for
            
        Returns:
            The user if found, None otherwise
        """
        result = await db.execute(
            select(User).where(
                User.university_id == university_id,
                User.username == username
            )
        )
        return result.scalars().first()


async def get_user_by_id(db: AsyncSession, user_id: int) -> Optional[User]:
    """
    Get a user by ID.
    
    Args:
        db: The database session
        user_id: The user ID to search for
        
    Returns:
        The user if found, None otherwise
    """
    result = await db.execute(select(User).where(User.user_id == user_id))
    return result.scalars().first() 