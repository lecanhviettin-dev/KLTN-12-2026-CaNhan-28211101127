import asyncio

from sqlalchemy import text

from app.core.database import AsyncSessionLocal


CATEGORY_SPECS = [
    ("Sofa & Ghế Thư Giãn", "sofa-ghe-thu-gian", ("sofa",)),
    ("Bàn Trà & Bàn Ăn", "ban-tra-ban-thap", ("bàn", "table")),
    ("Ghế Đơn & Ghế Ăn", "ghe-don-ghe-an", ("ghế", "chair")),
    ("Tủ & Kệ Trang Trí", "tu-ke-trang-tri", ("tủ", "kệ", "cabinet")),
    ("Đèn Treo & Chiếu Sáng", "den-tran-den-tha", ("đèn", "lamp")),
]


async def seed_product_categories():
    async with AsyncSessionLocal() as db:
        await db.execute(text("""
            SELECT setval(
                pg_get_serial_sequence('categories', 'id'),
                COALESCE((SELECT MAX(id) FROM categories), 0) + 1,
                FALSE
            )
        """))
        category_ids = {}
        for name, slug, _ in CATEGORY_SPECS:
            result = await db.execute(
                text("SELECT id FROM categories WHERE slug = :slug LIMIT 1"),
                {"slug": slug},
            )
            category_id = result.scalar_one_or_none()
            if category_id is None:
                result = await db.execute(
                    text("""
                        INSERT INTO categories (name, slug)
                        VALUES (:name, :slug)
                        RETURNING id
                    """),
                    {"name": name, "slug": slug},
                )
                category_id = result.scalar_one()
            category_ids[slug] = category_id

        updated_count = 0
        for name, slug, keywords in CATEGORY_SPECS:
            conditions = []
            params = {"category_id": category_ids[slug]}
            for index, keyword in enumerate(keywords):
                key = f"keyword_{index}"
                conditions.append(f"LOWER(COALESCE(name, '')) LIKE :{key}")
                params[key] = f"%{keyword.lower()}%"

            result = await db.execute(
                text(f"""
                    UPDATE products
                    SET category_id = :category_id
                    WHERE category_id IS NULL
                      AND ({' OR '.join(conditions)})
                """),
                params,
            )
            count = result.rowcount or 0
            updated_count += count
            print(f"{name}: đã gán {count} sản phẩm.")

        await db.commit()
        print(f"Hoàn tất: đã gán danh mục cho {updated_count} sản phẩm chưa phân loại.")


if __name__ == "__main__":
    asyncio.run(seed_product_categories())
