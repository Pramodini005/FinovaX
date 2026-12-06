import asyncio
from sqlalchemy import select
from app.database.connection import async_session_factory
from app.models.user import User
from app.core.security import hash_password

async def reset():
    async with async_session_factory() as session:
        res = await session.execute(select(User).where(User.email == 'dhruvkittur2005@gmail.com'))
        user = res.scalars().first()
        if user:
            user.hashed_password = hash_password('admin123')
            await session.commit()
            print('Updated existing user password to admin123')
        else:
            new_user = User(
                email='dhruvkittur2005@gmail.com',
                username='dhruvkittur',
                hashed_password=hash_password('admin123'),
                full_name='Dhruv Kittur',
                is_active=True
            )
            session.add(new_user)
            await session.commit()
            print('Created user dhruvkittur2005@gmail.com with password admin123')

if __name__ == '__main__':
    asyncio.run(reset())
