import asyncio
from app.core.database import AsyncSessionLocal
from app.core.security import get_password_hash
from sqlalchemy import text

async def reset_admin_password():
    async with AsyncSessionLocal() as db:
        # Sinh chuỗi hash chuẩn xác từ chính thư viện passlib của dự án
        correct_hash = get_password_hash("123456")
        
        query = text("""
            UPDATE users 
            SET password_hash = :password_hash 
            WHERE email = 'admin@furniture.com';
        """)
        
        await db.execute(query, {"password_hash": correct_hash})
        await db.commit()
        print("\n[THÀNH CÔNG] Đã cập nhật mật khẩu '123456' chuẩn passlib cho admin@furniture.com!\n")

if __name__ == "__main__":
    asyncio.run(reset_admin_password())