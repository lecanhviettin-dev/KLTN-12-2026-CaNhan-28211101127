import asyncio
import os
import numpy as np
from sqlalchemy import text
from app.core.database import AsyncSessionLocal
from app.services.feature_extractor import extractor

async def reindex_vectors():
    async with AsyncSessionLocal() as db:
        print("⏳ Đang chuẩn hóa lại toàn bộ Vector AI 512-D cho sản phẩm...")
        try:
            res = await db.execute(text("SELECT id, image_url FROM product_images;"))
            images = res.mappings().all()

            for img in images:
                img_id = str(img["id"])
                img_path = img["image_url"].lstrip("/")

                if os.path.exists(img_path):
                    vec = extractor.extract(img_path)
                    vec_np = np.array(vec, dtype=np.float32)
                    norm = np.linalg.norm(vec_np)
                    if norm > 0:
                        vec_np = vec_np / norm
                    vector_str = "[" + ",".join(map(str, vec_np.tolist())) + "]"

                    update_sql = text("UPDATE product_images SET image_vector = CAST(:vec AS vector) WHERE id = CAST(:id AS UUID);")
                    await db.execute(update_sql, {"vec": vector_str, "id": img_id})
                    print(f"  ✓ Đã cập nhật Vector 512D cho ảnh: {img_path}")

            await db.commit()
            print("✅ Cập nhật toàn bộ Vector AI 512D thành công!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi: {e}")

if __name__ == "__main__":
    asyncio.run(reindex_vectors())