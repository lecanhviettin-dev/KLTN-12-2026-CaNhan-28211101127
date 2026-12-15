import asyncio
from sqlalchemy import text
from app.core.database import AsyncSessionLocal

async def fix_product_prices():
    async with AsyncSessionLocal() as db:
        print("⏳ Đang cập nhật lại giá bán & giá nhập cho các sản phẩm mẫu...")
        try:
            # Cập nhật giá mẫu theo dòng sản phẩm
            await db.execute(text("""
                UPDATE products 
                SET price = CASE 
                    WHEN name ILIKE '%Sofa Minimalist SF_MN#01%' THEN 10500000
                    WHEN name ILIKE '%Sofa Minimalist SF_MN#03%' THEN 11800000
                    WHEN name ILIKE '%Sofa Minimalist SF_MN#04%' THEN 13500000
                    WHEN name ILIKE '%Sofa Minimalist SF_MN#05%' THEN 14200000
                    WHEN name ILIKE '%Sofa Industrial SF_ID#01%' THEN 15000000
                    WHEN name ILIKE '%Sofa Industrial SF_ID#02%' THEN 16200000
                    WHEN name ILIKE '%Sofa Industrial SF_ID#04%' THEN 17800000
                    WHEN name ILIKE '%Sofa Japandi SF_JP#01%' THEN 12800000
                    WHEN price = 0 OR price IS NULL THEN 9500000
                    ELSE price
                END,
                cost_price = CASE 
                    WHEN cost_price = 0 OR cost_price IS NULL THEN 
                        CASE 
                            WHEN price > 0 THEN price * 0.7 
                            ELSE 6500000 
                        END
                    ELSE cost_price
                END
                WHERE price = 0 OR price IS NULL OR cost_price = 0 OR cost_price IS NULL;
            """))

            await db.commit()
            print("✅ Đã cập nhật xong toàn bộ giá bán & giá nhập hợp lệ cho CSDL!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi cập nhật giá: {e}")

if __name__ == "__main__":
    asyncio.run(fix_product_prices())