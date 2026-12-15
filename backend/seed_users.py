import asyncio
from sqlalchemy import text
from app.core.database import AsyncSessionLocal
from app.core.security import get_password_hash

async def seed_test_accounts():
    async with AsyncSessionLocal() as db:
        print("⏳ Đang kiểm tra cấu trúc CSDL và tạo tài khoản test...")
        try:
            pwd_hash = get_password_hash("123456")
            
            # Tra cứu chính xác tên cột chứa mật khẩu trong bảng users
            col_res = await db.execute(text("""
                SELECT column_name 
                FROM information_schema.columns 
                WHERE table_name = 'users';
            """))
            columns = [row[0] for row in col_res.fetchall()]
            
            pass_col = 'password'
            if 'password_hash' in columns:
                pass_col = 'password_hash'
            elif 'hashed_password' in columns:
                pass_col = 'hashed_password'
            elif 'password' in columns:
                pass_col = 'password'
                
            print(f"  ✓ Đã phát hiện cột mật khẩu CSDL: '{pass_col}'")

            sql = text(f"""
                INSERT INTO users (id, email, {pass_col}, full_name, role)
                VALUES 
                    ('11111111-1111-1111-1111-111111111111', 'kho@gmail.com', :hash, 'NV Kho Nguyễn Văn Kho', 'LOGISTICS'),
                    ('22222222-2222-2222-2222-222222222222', 'cskh@gmail.com', :hash, 'NV CSKH Trần Thị CSKH', 'CSKH')
                ON CONFLICT (email) DO NOTHING;
            """)
            
            await db.execute(sql, {"hash": pwd_hash})
            await db.commit()
            print("✅ Đã tạo thành công tài khoản KHO (kho@gmail.com) và CSKH (cskh@gmail.com)!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi nạp tài khoản: {e}")

if __name__ == "__main__":
    asyncio.run(seed_test_accounts())