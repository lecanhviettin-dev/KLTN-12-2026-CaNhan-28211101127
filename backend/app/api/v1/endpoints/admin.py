import os
import uuid
import shutil
import numpy as np
import traceback
from typing import Optional
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, UploadFile, File, Form, Body
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.core.database import get_db
from app.services.feature_extractor import extractor
from app.services.aesthetic_radar import run_aesthetic_radar_for_product, ensure_notification_table
from app.services.inventory_schema import ensure_inventory_imports_schema

router = APIRouter()


async def _get_table_columns(db: AsyncSession, table_name: str) -> set[str]:
    """Lấy danh sách tên cột thực tế của một bảng trong schema public."""
    res = await db.execute(
        text("""
            SELECT column_name
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = :tname;
        """),
        {"tname": table_name},
    )
    return {r[0] for r in res.all()}


async def _resolve_category_id(db: AsyncSession, raw_category: Optional[str]):
    """Tra cứu category_id từ bảng categories theo mã, slug hoặc tên danh mục."""
    val = str(raw_category or "SOFA").strip() or "SOFA"
    cat_cols = await _get_table_columns(db, "categories")
    if not cat_cols:
        return None

    res = await db.execute(
        text("""
            SELECT id FROM categories
            WHERE UPPER(COALESCE(
                to_jsonb(categories)->>'code',
                to_jsonb(categories)->>'category_code',
                to_jsonb(categories)->>'slug',
                to_jsonb(categories)->>'name',
                ''
            )) = UPPER(:val)
               OR LOWER(COALESCE(to_jsonb(categories)->>'name', '')) LIKE LOWER(:pattern)
            LIMIT 1;
        """),
        {"val": val, "pattern": f"%{val}%"},
    )
    row = res.mappings().first()
    if row and row.get("id") is not None:
        return row["id"]

    fallback = await db.execute(text("SELECT id FROM categories ORDER BY id ASC LIMIT 1;"))
    fb_row = fallback.mappings().first()
    return fb_row["id"] if fb_row else None


async def _resolve_style_id(db: AsyncSession, raw_style: Optional[str]):
    """Tra cứu style_id từ bảng styles hoặc design_styles (nếu tồn tại)."""
    val = str(raw_style or "MINIMALIST").strip() or "MINIMALIST"
    for table_name in ("styles", "design_styles"):
        cols = await _get_table_columns(db, table_name)
        if not cols or "id" not in cols:
            continue

        res = await db.execute(
            text(f"""
                SELECT id FROM {table_name}
                WHERE UPPER(COALESCE(
                    to_jsonb({table_name})->>'code',
                    to_jsonb({table_name})->>'style_code',
                    to_jsonb({table_name})->>'slug',
                    to_jsonb({table_name})->>'name',
                    ''
                )) = UPPER(:val)
                   OR LOWER(COALESCE(to_jsonb({table_name})->>'name', '')) LIKE LOWER(:pattern)
                LIMIT 1;
            """),
            {"val": val, "pattern": f"%{val}%"},
        )
        row = res.mappings().first()
        if row and row.get("id") is not None:
            return row["id"]

        fallback = await db.execute(text(f"SELECT id FROM {table_name} ORDER BY id ASC LIMIT 1;"))
        fb_row = fallback.mappings().first()
        if fb_row and fb_row.get("id") is not None:
            return fb_row["id"]
    return None


async def _sync_product_style(db: AsyncSession, product_id: str, raw_style: Optional[str]):
    """Gắn phong cách vào bảng trung gian product_styles nếu hệ thống dùng bảng liên kết 3NF."""
    ps_cols = await _get_table_columns(db, "product_styles")
    if not {"product_id", "style_id"}.issubset(ps_cols):
        return

    style_id = await _resolve_style_id(db, raw_style)
    if style_id is None:
        return

    await db.execute(
        text("DELETE FROM product_styles WHERE product_id = CAST(:pid AS UUID);"),
        {"pid": product_id},
    )
    if "id" in ps_cols:
        await db.execute(
            text("""
                INSERT INTO product_styles (id, product_id, style_id)
                VALUES (CAST(:id AS UUID), CAST(:pid AS UUID), :sid);
            """),
            {"id": str(uuid.uuid4()), "pid": product_id, "sid": style_id},
        )
    else:
        await db.execute(
            text("""
                INSERT INTO product_styles (product_id, style_id)
                VALUES (CAST(:pid AS UUID), :sid);
            """),
            {"pid": product_id, "sid": style_id},
        )


# --------------------------------------------------------------------------
# 1. BƯỚC 1 NHẬP KHO: KHAI BÁO HÓA ĐƠN THUẾ MUA VÀO (TẠO SẢN PHẨM DRAFT)
# --------------------------------------------------------------------------
@router.post("/import-goods")
async def import_goods(
    payload: dict = Body(...),
    db: AsyncSession = Depends(get_db)
):
    try:
        name = str(payload.get("name", "")).strip()
        category = str(payload.get("category", "SOFA")).strip()
        quantity = int(payload.get("quantity") or 1)
        weight = max(1, int(payload.get("weight") or 3000))
        cost_price = float(payload.get("cost_price") or 0.0)
        vat_rate = float(payload.get("vat_rate") if payload.get("vat_rate") is not None else 8.0)
        supplier_name = str(payload.get("supplier_name") or "Công ty Cung ứng Nội thất").strip()
        supplier_tax_code = str(payload.get("supplier_tax_code") or "0401990989").strip()
        invoice_number = str(payload.get("invoice_number") or "").strip()
        description = str(payload.get("description") or "").strip()

        if not name or cost_price <= 0 or quantity <= 0:
            raise HTTPException(
                status_code=400,
                detail="Vui lòng nhập đầy đủ Tên sản phẩm, Số lượng nhập kho (>0) và Giá vốn (>0)!"
            )

        await ensure_inventory_imports_schema(db)
        await db.commit()

        prod_cols = await _get_table_columns(db, "products")
        category_id = await _resolve_category_id(db, category)

        product_id = str(uuid.uuid4())
        inv_id = str(uuid.uuid4())
        inv_num = invoice_number if invoice_number else f"HD-NHAP-{uuid.uuid4().hex[:6].upper()}"

        total_before_tax = cost_price * quantity
        vat_amount = total_before_tax * (vat_rate / 100.0)
        total_amount = total_before_tax + vat_amount

        # 1. Tạo sản phẩm ở trạng thái DRAFT chuẩn 3NF
        if "style_id" in prod_cols:
            style_id = await _resolve_style_id(db, "MINIMALIST")
            sql_product = text("""
                INSERT INTO products (
                    id, name, category_id, style_id, price, cost_price,
                    stock_quantity, weight, description, status
                )
                VALUES (
                    CAST(:id AS UUID), :name, :cat_id, :style_id, 0, :cprice,
                    :stock, :weight, :desc, 'DRAFT'
                );
            """)
            await db.execute(sql_product, {
                "id": product_id,
                "name": name,
                "cat_id": category_id,
                "style_id": style_id,
                "cprice": cost_price,
                "stock": quantity,
                "weight": weight,
                "desc": description
            })
        else:
            sql_product = text("""
                INSERT INTO products (
                    id, name, category_id, price, cost_price,
                    stock_quantity, weight, description, status
                )
                VALUES (
                    CAST(:id AS UUID), :name, :cat_id, 0, :cprice,
                    :stock, :weight, :desc, 'DRAFT'
                );
            """)
            await db.execute(sql_product, {
                "id": product_id,
                "name": name,
                "cat_id": category_id,
                "cprice": cost_price,
                "stock": quantity,
                "weight": weight,
                "desc": description
            })
            await _sync_product_style(db, product_id, "MINIMALIST")

        # 2. Lưu phiếu nhập và hóa đơn GTGT trong cùng sổ nhập kho
        sql_invoice = text("""
            INSERT INTO inventory_imports (
                id, product_id, invoice_number, import_type, product_name, quantity,
                import_cost_before_tax, vat_rate, vat_amount, total_amount,
                supplier_name, supplier_tax_code, note, include_in_tax
            )
            VALUES (
                CAST(:id AS UUID), CAST(:pid AS UUID), :inv_num, 'NEW_PRODUCT', :pname, :qty,
                :cost_before, :vrate, :vamt, :total, :sname, :stax,
                'Imported as a draft product', TRUE
            );
        """)
        await db.execute(sql_invoice, {
            "id": inv_id,
            "pid": product_id,
            "inv_num": inv_num,
            "pname": name,
            "sname": supplier_name,
            "stax": supplier_tax_code,
            "pid": product_id,
            "qty": quantity,
            "cost_before": total_before_tax,
            "vrate": vat_rate,
            "vamt": vat_amount,
            "total": total_amount
        })

        await db.commit()
        return {
            "success": True,
            "message": f"✅ Đã nhập kho '{name}' thành công! Đã ghi nhận Hóa đơn VAT ({vat_amount:,.0f} VNĐ).",
            "product_id": product_id
        }

    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        print(f"[Error Import Goods]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi nhập kho: {str(e)}")


# --------------------------------------------------------------------------
# 2. API LẤY DANH SÁCH SẢN PHẨM DRAFT CHỜ ĐĂNG BÁN
# --------------------------------------------------------------------------
@router.get("/draft-products")
async def get_draft_products(db: AsyncSession = Depends(get_db)):
    try:
        sql = text("""
            SELECT
                p.id,
                p.name,
                COALESCE(
                    to_jsonb(c)->>'code',
                    to_jsonb(c)->>'category_code',
                    to_jsonb(c)->>'name',
                    'SOFA'
                ) AS category,
                COALESCE(to_jsonb(c)->>'name', 'Nội thất') AS category_name,
                p.cost_price,
                p.stock_quantity,
                COALESCE(p.weight, 3000) AS weight,
                p.description,
                p.created_at
            FROM products p
            LEFT JOIN categories c ON p.category_id = c.id
            WHERE p.status = 'DRAFT'
            ORDER BY p.created_at DESC;
        """)
        res = await db.execute(sql)
        items = [dict(r) for r in res.mappings().all()]
        for i in items:
            i["id"] = str(i["id"])
            i["cost_price"] = float(i["cost_price"] or 0)
            i["weight"] = int(i.get("weight") or 3000)
        return {"success": True, "data": items}
    except Exception as e:
        print(f"[Error Draft Products]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi danh sách sản phẩm chờ niêm yết: {str(e)}")


# --------------------------------------------------------------------------
# 3. BƯỚC 2: NIÊM YẾT GIÁ BÁN, UPLOAD ẢNH, TẠO VECTOR AI & KÍCH HOẠT RADAR
# --------------------------------------------------------------------------
@router.post("/publish-product/{product_id}")
async def publish_product(
    product_id: str,
    background_tasks: BackgroundTasks,
    price: float = Form(...),
    style_tag: str = Form("MINIMALIST"),
    weight: Optional[int] = Form(None),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db)
):
    try:
        upload_dir = "static/uploads"
        os.makedirs(upload_dir, exist_ok=True)
        ext = os.path.splitext(file.filename)[1] or ".jpg"
        filename = f"prod_{uuid.uuid4().hex[:8]}{ext}"
        file_path = os.path.join(upload_dir, filename)

        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        image_url = f"/static/uploads/{filename}"

        # Trích xuất Vector AI 512 chiều
        raw_vector = extractor.extract(file_path)
        vec_np = np.array(raw_vector, dtype=np.float32)
        norm = np.linalg.norm(vec_np)
        if norm > 0:
            vec_np = vec_np / norm
        vector_str = "[" + ",".join(map(str, vec_np.tolist())) + "]"

        sql_img = text("""
            INSERT INTO product_images (id, product_id, image_url, is_primary, image_vector)
            VALUES (CAST(:id AS UUID), CAST(:pid AS UUID), :url, TRUE, CAST(:vec AS vector));
        """)
        await db.execute(sql_img, {
            "id": str(uuid.uuid4()),
            "pid": product_id,
            "url": image_url,
            "vec": vector_str
        })

        prod_cols = await _get_table_columns(db, "products")
        has_style_col = "style_id" in prod_cols
        style_id = await _resolve_style_id(db, style_tag) if has_style_col else None

        set_clauses = ["price = :price", "status = 'PUBLISHED'"]
        params = {"price": price, "pid": product_id}

        if has_style_col:
            set_clauses.append("style_id = :style_id")
            params["style_id"] = style_id
        if weight is not None and weight > 0:
            set_clauses.append("weight = :weight")
            params["weight"] = int(weight)

        sql_pub = text(f"""
            UPDATE products
            SET {", ".join(set_clauses)}
            WHERE id = CAST(:pid AS UUID);
        """)
        await db.execute(sql_pub, params)

        if not has_style_col:
            await _sync_product_style(db, product_id, style_tag)

        await db.commit()

        # Tự động chạy ngầm AI Aesthetic Radar để phân tích gu & gửi email thông báo
        background_tasks.add_task(run_aesthetic_radar_for_product, product_id)

        return {
            "success": True,
            "message": "🚀 Đã niêm yết & đăng bán sản phẩm thành công! AI Radar đang tự động gửi email cho các khách hàng hợp gu."
        }

    except Exception as e:
        await db.rollback()
        print(f"[Error Publish Product]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi đăng bán sản phẩm: {str(e)}")


# --------------------------------------------------------------------------
# 4. API CHỈNH SỬA SẢN PHẨM (EDIT PRODUCT)
# --------------------------------------------------------------------------
@router.put("/products/{product_id}")
async def update_product(
    product_id: str,
    background_tasks: BackgroundTasks,
    name: str = Form(...),
    category: str = Form("SOFA"),
    style_tag: str = Form("MINIMALIST"),
    price: float = Form(...),
    cost_price: float = Form(0.0),
    stock_quantity: int = Form(10),
    weight: int = Form(3000),
    description: str = Form(""),
    status: str = Form("PUBLISHED"),
    file: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db)
):
    try:
        safe_weight = max(1, int(weight or 3000))

        prev_res = await db.execute(
            text("SELECT status FROM products WHERE id = CAST(:pid AS UUID);"),
            {"pid": product_id},
        )
        prev_row = prev_res.mappings().first()
        old_status = (prev_row["status"] if prev_row else "").upper()
        new_status = status.upper()

        prod_cols = await _get_table_columns(db, "products")
        has_style_col = "style_id" in prod_cols
        category_id = await _resolve_category_id(db, category)

        # 1. Cập nhật bảng products chuẩn 3NF
        if has_style_col:
            style_id = await _resolve_style_id(db, style_tag)
            sql_update = text("""
                UPDATE products
                SET name = :name, category_id = :cat_id, style_id = :style_id,
                    price = :price, cost_price = :cprice, stock_quantity = :stock,
                    weight = :weight, description = :desc, status = :status
                WHERE id = CAST(:pid AS UUID);
            """)
            await db.execute(sql_update, {
                "pid": product_id,
                "name": name,
                "cat_id": category_id,
                "style_id": style_id,
                "price": price,
                "cprice": cost_price,
                "stock": stock_quantity,
                "weight": safe_weight,
                "desc": description,
                "status": new_status
            })
        else:
            sql_update = text("""
                UPDATE products
                SET name = :name, category_id = :cat_id,
                    price = :price, cost_price = :cprice, stock_quantity = :stock,
                    weight = :weight, description = :desc, status = :status
                WHERE id = CAST(:pid AS UUID);
            """)
            await db.execute(sql_update, {
                "pid": product_id,
                "name": name,
                "cat_id": category_id,
                "price": price,
                "cprice": cost_price,
                "stock": stock_quantity,
                "weight": safe_weight,
                "desc": description,
                "status": new_status
            })
            await _sync_product_style(db, product_id, style_tag)

        # 2. Nếu người dùng chọn tải ảnh mới -> Phân tích lại Vector AI và cập nhật bảng product_images
        if file and file.filename:
            upload_dir = "static/uploads"
            os.makedirs(upload_dir, exist_ok=True)
            ext = os.path.splitext(file.filename)[1] or ".jpg"
            filename = f"prod_{uuid.uuid4().hex[:8]}{ext}"
            file_path = os.path.join(upload_dir, filename)

            with open(file_path, "wb") as buffer:
                shutil.copyfileobj(file.file, buffer)

            image_url = f"/static/uploads/{filename}"

            raw_vector = extractor.extract(file_path)
            vec_np = np.array(raw_vector, dtype=np.float32)
            norm = np.linalg.norm(vec_np)
            if norm > 0:
                vec_np = vec_np / norm
            vector_str = "[" + ",".join(map(str, vec_np.tolist())) + "]"

            await db.execute(text("DELETE FROM product_images WHERE product_id = CAST(:pid AS UUID);"), {"pid": product_id})

            sql_img = text("""
                INSERT INTO product_images (id, product_id, image_url, is_primary, image_vector)
                VALUES (CAST(:id AS UUID), CAST(:pid AS UUID), :url, TRUE, CAST(:vec AS vector));
            """)
            await db.execute(sql_img, {
                "id": str(uuid.uuid4()),
                "pid": product_id,
                "url": image_url,
                "vec": vector_str
            })

        await db.commit()

        # Nếu sản phẩm vừa chuyển từ DRAFT sang PUBLISHED thì kích hoạt AI Radar
        if old_status != "PUBLISHED" and new_status == "PUBLISHED":
            background_tasks.add_task(run_aesthetic_radar_for_product, product_id)

        return {"success": True, "message": f"✏️ Đã cập nhật sản phẩm '{name}' thành công!"}

    except Exception as e:
        await db.rollback()
        print(f"[Error Edit Product]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi cập nhật sản phẩm: {str(e)}")


# --------------------------------------------------------------------------
# 5. API XÓA SẢN PHẨM (DELETE PRODUCT)
# --------------------------------------------------------------------------
@router.delete("/products/{product_id}")
async def delete_product(product_id: str, db: AsyncSession = Depends(get_db)):
    try:
        ps_cols = await _get_table_columns(db, "product_styles")
        if "product_id" in ps_cols:
            await db.execute(text("DELETE FROM product_styles WHERE product_id = CAST(:id AS UUID);"), {"id": product_id})

        await db.execute(text("DELETE FROM product_reviews WHERE product_id = CAST(:id AS UUID);"), {"id": product_id})
        await db.execute(text("DELETE FROM product_images WHERE product_id = CAST(:id AS UUID);"), {"id": product_id})
        await db.execute(text("DELETE FROM products WHERE id = CAST(:id AS UUID);"), {"id": product_id})

        await db.commit()
        return {"success": True, "message": "🗑️ Đã xóa sản phẩm khỏi hệ thống thành công!"}
    except Exception as e:
        await db.rollback()
        print(f"[Error Delete Product]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi xóa sản phẩm: {str(e)}")


# --------------------------------------------------------------------------
# 6. AI AESTHETIC RADAR: QUÉT THỦ CÔNG & LỊCH SỬ GỬI EMAIL HỢP GU
# --------------------------------------------------------------------------
@router.post("/aesthetic-radar/scan/{product_id}")
async def trigger_aesthetic_radar_manual(product_id: str):
    """Kích hoạt quét AI Aesthetic Radar ngay lập tức cho một sản phẩm đã đăng bán."""
    sent_count = await run_aesthetic_radar_for_product(product_id, ignore_cooldown=True)
    return {
        "success": True,
        "sent_count": sent_count,
        "message": f"✨ AI Aesthetic Radar đã hoàn tất quét và gửi {sent_count} email cho khách hàng hợp gu!"
    }


@router.get("/aesthetic-radar/logs")
async def get_aesthetic_radar_logs(db: AsyncSession = Depends(get_db)):
    """Lấy danh sách lịch sử các email cá nhân hóa đã gửi bởi AI Aesthetic Radar."""
    try:
        await ensure_notification_table(db)
        res = await db.execute(text("""
            SELECT
                n.id, n.user_email, n.customer_name, n.match_score, n.reason_text, n.sent_at,
                p.name AS product_name,
                COALESCE(to_jsonb(c)->>'code', to_jsonb(c)->>'name', 'SOFA') AS category,
                'MINIMALIST' AS style_tag
            FROM ai_product_notifications n
            LEFT JOIN products p ON n.product_id = p.id
            LEFT JOIN categories c ON p.category_id = c.id
            ORDER BY n.sent_at DESC
            LIMIT 50;
        """))
        rows = []
        for r in res.mappings().all():
            item = dict(r)
            item["id"] = str(item["id"])
            item["match_score"] = float(item["match_score"] or 0)
            if hasattr(item.get("sent_at"), "strftime"):
                item["sent_at"] = item["sent_at"].strftime("%H:%M %d/%m/%Y")
            rows.append(item)
        return {"success": True, "data": rows}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi tải lịch sử AI Radar: {str(e)}")