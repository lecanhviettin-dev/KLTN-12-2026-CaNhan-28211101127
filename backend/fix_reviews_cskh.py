import asyncio
from sqlalchemy import text
from app.core.database import AsyncSessionLocal

async def upgrade_reviews_cskh_schema():
    async with AsyncSessionLocal() as db:
        print("⏳ Đang nâng cấp CSDL Đánh giá & Phản hồi CSKH...")
        try:
            # 1. Bổ sung cột theo dõi trạng thái phản hồi và thời gian tương tác mới nhất
            await db.execute(text("""
                ALTER TABLE product_reviews 
                ADD COLUMN IF NOT EXISTS needs_reply BOOLEAN DEFAULT TRUE;
            """))
            await db.execute(text("""
                ALTER TABLE product_reviews 
                ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;
            """))

            # Đồng bộ thời gian hoạt động ban đầu bằng thời gian tạo bài đánh giá
            await db.execute(text("""
                UPDATE product_reviews 
                SET last_activity_at = COALESCE(created_at, CURRENT_TIMESTAMP)
                WHERE last_activity_at IS NULL;
            """))

            # 2. Tạo bảng lưu chuỗi hội thoại phản hồi thụt lề dưới mỗi bài đánh giá
            await db.execute(text("""
                CREATE TABLE IF NOT EXISTS review_replies (
                    id UUID PRIMARY KEY,
                    review_id UUID NOT NULL REFERENCES product_reviews(id) ON DELETE CASCADE,
                    sender_role VARCHAR(20) NOT NULL DEFAULT 'CSKH',
                    sender_name VARCHAR(255) NOT NULL,
                    message TEXT NOT NULL,
                    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
                );
            """))

            await db.commit()
            print("✅ Đã nâng cấp CSDL Đánh giá & Phản hồi CSKH thành công!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi nâng cấp CSDL: {e}")

if __name__ == "__main__":
    asyncio.run(upgrade_reviews_cskh_schema())