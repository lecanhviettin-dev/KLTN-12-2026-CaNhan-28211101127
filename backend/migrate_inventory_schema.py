import asyncio

from sqlalchemy import text

from app.core.database import AsyncSessionLocal
from app.services.inventory_schema import ensure_inventory_imports_schema


async def _table_exists(db, table_name):
    return bool((await db.execute(
        text("SELECT to_regclass(:name) IS NOT NULL"),
        {"name": "public." + table_name},
    )).scalar())


async def migrate_inventory_schema():
    async with AsyncSessionLocal() as db:
        async with db.begin():
            await ensure_inventory_imports_schema(db)

            if await _table_exists(db, "import_invoices"):
                await db.execute(text("""
                    ALTER TABLE import_invoices
                    ADD COLUMN IF NOT EXISTS import_type VARCHAR(30) DEFAULT 'NEW_PRODUCT';
                """))
                await db.execute(text("""
                    ALTER TABLE import_invoices
                    ADD COLUMN IF NOT EXISTS note TEXT DEFAULT '';
                """))
                collisions = (await db.execute(text("""
                    SELECT COUNT(*)
                    FROM import_invoices old
                    JOIN inventory_imports current ON current.id = old.id;
                """))).scalar_one()
                if collisions:
                    raise RuntimeError(
                        "Cannot migrate import_invoices: IDs already exist in inventory_imports."
                    )

                await db.execute(text("""
                    INSERT INTO inventory_imports (
                        id, product_id, invoice_number, import_type, product_name,
                        quantity, import_cost_before_tax, vat_rate, vat_amount,
                        total_amount, supplier_name, supplier_tax_code, note,
                        include_in_tax, created_at
                    )
                    SELECT
                        old.id,
                        old.product_id,
                        old.invoice_number,
                        COALESCE(old.import_type, 'NEW_PRODUCT'),
                        COALESCE(product.name, ''),
                        COALESCE(old.quantity, 0),
                        COALESCE(old.import_cost_before_tax, 0),
                        COALESCE(old.vat_rate, 8.0),
                        COALESCE(old.vat_amount, 0),
                        COALESCE(old.total_amount, 0),
                        COALESCE(old.supplier_name, ''),
                        COALESCE(old.supplier_tax_code, ''),
                        COALESCE(old.note, ''),
                        TRUE,
                        COALESCE(old.created_at, CURRENT_TIMESTAMP)
                    FROM import_invoices old
                    LEFT JOIN products product ON product.id = old.product_id;
                """))
                missing = (await db.execute(text("""
                    SELECT COUNT(*)
                    FROM import_invoices old
                    LEFT JOIN inventory_imports current ON current.id = old.id
                    WHERE current.id IS NULL;
                """))).scalar_one()
                if missing:
                    raise RuntimeError("Import invoice migration did not preserve every source row.")
                await db.execute(text("DROP TABLE import_invoices;"))

            if await _table_exists(db, "inventory_items"):
                product_columns = set((await db.execute(text("""
                    SELECT column_name
                    FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'products';
                """))).scalars().all())
                if "inventory_item_id" in product_columns:
                    linked_product = "product.id"
                    product_join = "LEFT JOIN products product ON product.inventory_item_id = item.id"
                else:
                    linked_product = "NULL::UUID"
                    product_join = ""

                collisions = (await db.execute(text("""
                    SELECT COUNT(*)
                    FROM inventory_items old
                    JOIN inventory_imports current ON current.id = old.id;
                """))).scalar_one()
                if collisions:
                    raise RuntimeError(
                        "Cannot migrate inventory_items: IDs already exist in inventory_imports."
                    )

                await db.execute(text(f"""
                    INSERT INTO inventory_imports (
                        id, product_id, invoice_number, import_type, product_name,
                        quantity, import_cost_before_tax, vat_rate, vat_amount,
                        total_amount, supplier_name, supplier_tax_code, note,
                        include_in_tax, created_at
                    )
                    SELECT
                        item.id,
                        {linked_product},
                        'LEGACY-' || LEFT(REPLACE(item.id::TEXT, '-', ''), 12),
                        'LEGACY_STAGING',
                        COALESCE(item.item_name, ''),
                        COALESCE(item.quantity, 0),
                        COALESCE(item.cost_price, 0) * COALESCE(item.quantity, 0),
                        0,
                        0,
                        COALESCE(item.cost_price, 0) * COALESCE(item.quantity, 0),
                        COALESCE(item.supplier_name, ''),
                        '',
                        CONCAT('Migrated legacy staging item. ', COALESCE(item.note, '')),
                        FALSE,
                        COALESCE(item.created_at, CURRENT_TIMESTAMP)
                    FROM inventory_items item
                    {product_join};
                """))
                missing = (await db.execute(text("""
                    SELECT COUNT(*)
                    FROM inventory_items old
                    LEFT JOIN inventory_imports current ON current.id = old.id
                    WHERE current.id IS NULL;
                """))).scalar_one()
                if missing:
                    raise RuntimeError("Inventory item migration did not preserve every source row.")

                if "inventory_item_id" in product_columns:
                    await db.execute(text("""
                        ALTER TABLE products DROP COLUMN inventory_item_id;
                    """))
                await db.execute(text("DROP TABLE inventory_items;"))

            if await _table_exists(db, "order_items"):
                item_columns = set((await db.execute(text("""
                    SELECT column_name
                    FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'order_items';
                """))).scalars().all())
                if "unit_price" in item_columns:
                    if "price" not in item_columns:
                        raise RuntimeError(
                            "Cannot remove order_items.unit_price: canonical price column is missing."
                        )
                    price_conflicts = (await db.execute(text("""
                        SELECT COUNT(*)
                        FROM order_items
                        WHERE (unit_price IS NOT NULL AND price IS NULL)
                           OR (unit_price IS NOT NULL AND price IS NOT NULL AND unit_price <> price);
                    """))).scalar_one()
                    if price_conflicts:
                        raise RuntimeError(
                            "Cannot remove order_items.unit_price: non-duplicate price values remain."
                        )
                    await db.execute(text("""
                        ALTER TABLE order_items DROP COLUMN unit_price;
                    """))

            if await _table_exists(db, "user_behavior_logs"):
                behavior_columns = set((await db.execute(text("""
                    SELECT column_name
                    FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'user_behavior_logs';
                """))).scalars().all())
                if "category" in behavior_columns:
                    await db.execute(text("""
                        ALTER TABLE user_behavior_logs
                        ADD COLUMN IF NOT EXISTS category_id INTEGER;
                    """))
                    await db.execute(text("""
                        UPDATE user_behavior_logs log
                        SET category_id = COALESCE(
                            (SELECT product.category_id
                             FROM products product
                             WHERE product.id = log.product_id),
                            (SELECT category.id
                             FROM categories category
                             WHERE LOWER(category.slug) = LOWER(
                                 CASE UPPER(BTRIM(log.category))
                                     WHEN 'SOFA' THEN 'sofa-ghe-thu-gian'
                                     WHEN 'BAN' THEN 'ban-tra-ban-thap'
                                     WHEN 'GHE' THEN 'ghe-don-ghe-an'
                                     WHEN 'TU' THEN 'tu-ke-trang-tri'
                                     WHEN 'DEN' THEN 'den-tran-den-tha'
                                     ELSE BTRIM(log.category)
                                 END
                             )
                                OR LOWER(category.name) = LOWER(BTRIM(log.category))
                             LIMIT 1)
                        )
                        WHERE log.category_id IS NULL
                          AND log.category IS NOT NULL
                          AND BTRIM(log.category) <> '';
                    """))
                    unmapped = (await db.execute(text("""
                        SELECT COUNT(*)
                        FROM user_behavior_logs
                        WHERE category IS NOT NULL
                          AND BTRIM(category) <> ''
                          AND category_id IS NULL;
                    """))).scalar_one()
                    if unmapped:
                        raise RuntimeError(
                            f"Cannot normalize user_behavior_logs.category: {unmapped} values are unmapped."
                        )
                    constraint_exists = (await db.execute(text("""
                        SELECT EXISTS (
                            SELECT 1
                            FROM pg_constraint
                            WHERE conname = 'fk_user_behavior_logs_category'
                              AND conrelid = 'public.user_behavior_logs'::regclass
                        );
                    """))).scalar_one()
                    if not constraint_exists:
                        await db.execute(text("""
                            ALTER TABLE user_behavior_logs
                            ADD CONSTRAINT fk_user_behavior_logs_category
                            FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL;
                        """))
                    await db.execute(text("""
                        ALTER TABLE user_behavior_logs DROP COLUMN category;
                    """))

        print("Inventory schema migration completed.")


if __name__ == "__main__":
    asyncio.run(migrate_inventory_schema())
