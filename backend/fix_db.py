import asyncio
from sqlalchemy import text
from app.core.database import AsyncSessionLocal

async def upgrade_database_schema():
    async with AsyncSessionLocal() as db:
        print("⏳ Đang khởi tạo bảng Đánh giá sản phẩm & Live Chat CSKH...")
        try:
            # 1. Bảng đánh giá & vote sao
            await db.execute(text("""
                CREATE TABLE IF NOT EXISTS product_reviews (
                    id UUID PRIMARY KEY,
                    product_id UUID REFERENCES products(id) ON DELETE CASCADE,
                    user_name VARCHAR(255) NOT NULL,
                    rating INT CHECK (rating >= 1 AND rating <= 5),
                    comment TEXT,
                    image_url VARCHAR(500),
                    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
                );
            """))

            await db.execute(text("""
                ALTER TABLE product_reviews 
                ADD COLUMN IF NOT EXISTS image_url VARCHAR(500);
            """))

            # 2. Bảng tin nhắn Live Chat hai chiều (Khách <-> CSKH)
            await db.execute(text("""
                CREATE TABLE IF NOT EXISTS cskh_messages (
                    id UUID PRIMARY KEY,
                    user_phone VARCHAR(50) NOT NULL,
                    user_name VARCHAR(255) NOT NULL,
                    sender_type VARCHAR(20) NOT NULL, -- 'USER' hoặc 'CSKH'
                    message TEXT NOT NULL,
                    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
                );
            """))
            
            await db.commit()
            print("✅ Cập nhật CSDL hoàn tất!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi CSDL: {e}")

if __name__ == "__main__":
    asyncio.run(upgrade_database_schema())