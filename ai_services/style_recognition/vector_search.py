from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
import logging

logger = logging.getLogger(__name__)

async def search_similar_products(db: AsyncSession, image_vector: list[float], limit: int = 5):
    """
    Truy vấn các sản phẩm tương đồng dựa trên khoảng cách Cosine trong pgvector
    """
    try:
        # Chuẩn hóa chuỗi vector dạng '[0.1,0.2,...]'
        vector_str = "[" + ",".join(f"{x:.6f}" for x in image_vector) + "]"
        
        # Truy vấn kết hợp với ép kiểu vector an toàn
        query_str = f"""
            SELECT 
                p.id::text AS product_id,
                p.name,
                p.style_tag,
                p.description,
                pi.image_url,
                1 - (pi.image_vector <=> '{vector_str}'::vector) AS similarity_score
            FROM product_images pi
            JOIN products p ON pi.product_id = p.id
            WHERE pi.image_vector IS NOT NULL
            ORDER BY pi.image_vector <=> '{vector_str}'::vector ASC
            LIMIT :limit;
        """
        
        result = await db.execute(text(query_str), {"limit": limit})
        rows = result.fetchall()
        
        products = []
        for row in rows:
            products.append({
                "id": str(row.product_id),
                "name": row.name,
                "style_tag": row.style_tag,
                "description": row.description,
                "image_url": row.image_url,
                "similarity_score": round(float(row.similarity_score), 4) if row.similarity_score is not None else 0.0
            })
            
        return products

    except Exception as e:
        print(f"\n================ LỖI VECTOR SEARCH ================\n{str(e)}\n====================================================\n")
        raise e