import asyncio
from sqlalchemy import text
from app.core.database import AsyncSessionLocal

async def clear_database():
    async with AsyncSessionLocal() as db:
        print("🧹 Đang xóa toàn bộ dữ liệu sản phẩm và đơn hàng...")
        try:
            await db.execute(text("DELETE FROM order_items;"))
            await db.execute(text("DELETE FROM orders;"))
            await db.execute(text("DELETE FROM product_skus;"))
            await db.execute(text("DELETE FROM product_images;"))
            await db.execute(text("DELETE FROM products;"))
            # Giữ lại các categories mặc định
            await db.execute(text("DELETE FROM categories;"))
            await db.execute(text("""
                INSERT INTO categories (id, name, slug) VALUES 
                (1, 'Sofa & Ghế Thư Giãn', 'sofa-ghe-thu-gian'),
                (2, 'Bàn Trà & Bàn Thấp', 'ban-tra-ban-thap'),
                (3, 'Đèn Trần & Đèn Thả', 'den-tran-den-tha');
            """))
            await db.commit()
            print("✅ Đã xóa sạch toàn bộ CSDL! Bạn có thể bắt đầu nạp sản phẩm mới.")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi khi xóa dữ liệu: {e}")

if __name__ == "__main__":
    asyncio.run(clear_database())