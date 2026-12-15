from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


async def ensure_inventory_imports_schema(db: AsyncSession) -> None:
    await db.execute(text("""
        CREATE TABLE IF NOT EXISTS inventory_imports (
            id UUID PRIMARY KEY,
            product_id UUID REFERENCES products(id) ON DELETE SET NULL,
            invoice_number VARCHAR(100) NOT NULL DEFAULT '',
            import_type VARCHAR(30) NOT NULL DEFAULT 'RESTOCK',
            product_name VARCHAR(255) NOT NULL DEFAULT '',
            quantity INTEGER NOT NULL DEFAULT 0,
            import_cost_before_tax NUMERIC(15, 2) NOT NULL DEFAULT 0,
            vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 8.0,
            vat_amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
            total_amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
            supplier_name VARCHAR(255) NOT NULL DEFAULT '',
            supplier_tax_code VARCHAR(50) NOT NULL DEFAULT '',
            note TEXT DEFAULT '',
            include_in_tax BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
    """))

    alter_statements = [
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES products(id) ON DELETE SET NULL;",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(100) DEFAULT '';",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS import_type VARCHAR(30) DEFAULT 'RESTOCK';",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS product_name VARCHAR(255) DEFAULT '';",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS quantity INTEGER DEFAULT 0;",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS import_cost_before_tax NUMERIC(15, 2) DEFAULT 0;",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5, 2) DEFAULT 8.0;",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS vat_amount NUMERIC(15, 2) DEFAULT 0;",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS total_amount NUMERIC(15, 2) DEFAULT 0;",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS supplier_name VARCHAR(255) DEFAULT '';",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS supplier_tax_code VARCHAR(50) DEFAULT '';",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS note TEXT DEFAULT '';",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS include_in_tax BOOLEAN NOT NULL DEFAULT TRUE;",
        "ALTER TABLE inventory_imports ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;",
    ]
    for statement in alter_statements:
        await db.execute(text(statement))
