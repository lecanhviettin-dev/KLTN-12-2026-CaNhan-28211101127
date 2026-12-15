import asyncio
from sqlalchemy import text
from app.core.database import AsyncSessionLocal

async def init_behavior_table():
    async with AsyncSessionLocal() as db:
        print("⏳ Đang khởi tạo bảng dữ liệu hành vi & đề xuất cá nhân hóa...")
        try:
            await db.execute(text("""
                CREATE TABLE IF NOT EXISTS user_behavior_logs (
                    id UUID PRIMARY KEY,
                    user_identifier VARCHAR(150) NOT NULL,
                    action_type VARCHAR(50) NOT NULL,
                    product_id UUID NULL,
                    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
                    style_tag VARCHAR(50) NULL,
                    keyword VARCHAR(255) NULL,
                    weight FLOAT DEFAULT 1.0,
                    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
                );
            """))

            await db.execute(text("""
                CREATE INDEX IF NOT EXISTS idx_behavior_user 
                ON user_behavior_logs (user_identifier, created_at DESC);
            """))

            await db.commit()
            print("✅ Đã tạo bảng user_behavior_logs thành công!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi khởi tạo bảng hành vi: {e}")

if __name__ == "__main__":
    asyncio.run(init_behavior_table())