import asyncio
from sqlalchemy import text
from app.core.database import AsyncSessionLocal

async def clear_database():
    async with AsyncSessionLocal() as db:
        print("🧹 Đang tiến hành xóa sạch dữ liệu CSDL...")
        try:
            await db.execute(text("DELETE FROM order_items;"))
            await db.execute(text("DELETE FROM orders;"))
            await db.execute(text("DELETE FROM product_skus;"))
            await db.execute(text("DELETE FROM product_images;"))
            await db.execute(text("DELETE FROM products;"))
            await db.execute(text("DELETE FROM categories;"))
            
            # Nạp sẵn 3 danh mục mặc định
            await db.execute(text("""
                INSERT INTO categories (id, name, slug) VALUES 
                (1, 'Sofa & Ghế', 'sofa-ghe'),
                (2, 'Bàn & Kệ', 'ban-ke'),
                (3, 'Đèn Trang Trí', 'den-trang-tri');
            """))
            
            await db.commit()
            print("✅ Đã xóa sạch toàn bộ CSDL và tạo sẵn 3 Danh mục cơ bản!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi xóa dữ liệu: {e}")

if __name__ == "__main__":
    asyncio.run(clear_database())