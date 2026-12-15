import uuid
import traceback
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Body
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.core.database import get_db
from app.services.monthly_digest_service import (
    ACTION_WEIGHTS,
    STYLE_NAMES,
    CATEGORY_NAMES,
    build_user_habit_profile,
    score_and_rank_products,
    run_monthly_style_digest
)

router = APIRouter()


@router.post("/track")
async def track_user_behavior(
    payload: dict = Body(...),
    db: AsyncSession = Depends(get_db)
):
    """
    Ghi nhận hành vi của khách hàng:
- AI_IMAGE_SEARCH: Khi tải ảnh lên phân tích AI
- SEARCH: Khi tìm kiếm từ khóa hoặc lọc danh mục/phong cách
- VIEW_PRODUCT: Khi bấm xem chi tiết sản phẩm
- ADD_TO_CART: Khi thêm sản phẩm vào giỏ hàng
    """
    try:
        user_id = str(payload.get("user_identifier") or "guest_user").strip()
        action = str(payload.get("action_type") or "VIEW_PRODUCT").upper().strip()
        product_id = payload.get("product_id")
        category = str(payload.get("category") or "").upper().strip() or None
        style_tag = str(payload.get("style_tag") or "").upper().strip() or None
        keyword = str(payload.get("keyword") or "").strip() or None
        weight = ACTION_WEIGHTS.get(action, 1.5)

        valid_pid = None
        category_id = None
        if product_id:
            try:
                valid_pid = str(uuid.UUID(str(product_id)))
                res_p = await db.execute(text("""
                        SELECT p.category_id, COALESCE(UPPER(c.slug), c.name) AS category, p.style_tag
                        FROM products p 
                        LEFT JOIN categories c ON p.category_id = c.id 
                        WHERE p.id = CAST(:pid AS UUID);
                """), {"pid": valid_pid})
                p_row = res_p.mappings().first()
                if p_row:
                    category_id = p_row["category_id"]
                    category = category or (p_row["category"].upper() if p_row["category"] else None)
                    style_tag = style_tag or (p_row["style_tag"].upper() if p_row["style_tag"] else None)
            except Exception:
                valid_pid = None

        if category_id is None and category:
            category_slugs = {
                "SOFA": "sofa-ghe-thu-gian",
                "BAN": "ban-tra-ban-thap",
                "GHE": "ghe-don-ghe-an",
                "TU": "tu-ke-trang-tri",
                "DEN": "den-tran-den-tha",
            }
            category_slug = category_slugs.get(category, category.lower())
            category_res = await db.execute(text("""
                SELECT id
                FROM categories
                WHERE UPPER(slug) = UPPER(:slug)
                   OR UPPER(name) = UPPER(:category)
                LIMIT 1;
            """), {"slug": category_slug, "category": category})
            category_row = category_res.mappings().first()
            if category_row:
                category_id = category_row["id"]

        await db.execute(text("""
            INSERT INTO user_behavior_logs (
                id, user_identifier, action_type, product_id, category_id, style_tag, keyword, weight
            )
            VALUES (
                CAST(:id AS UUID), :uid, :act, CAST(:pid AS UUID), :category_id, :style, :kw, :w
            );
        """), {
            "id": str(uuid.uuid4()),
            "uid": user_id,
            "act": action,
            "pid": valid_pid,
            "category_id": category_id,
            "style": style_tag,
            "kw": keyword,
            "w": weight
        })
        await db.commit()
        return {"success": True}
    except Exception as e:
        await db.rollback()
        return {"success": False, "detail": str(e)}


@router.get("/for-you")
async def get_personalized_recommendations(
    user_id: Optional[str] = Query(None),
    user_identifier: Optional[str] = Query(None),
    customer_name: Optional[str] = Query(None),
    phone_number: Optional[str] = Query(None),
    email: Optional[str] = Query(None),
    limit: int = Query(4, ge=2, le=12),
    db: AsyncSession = Depends(get_db)
):
    """
    Phân tích thói quen mua sắm, giỏ hàng và lịch sử xem/tìm kiếm/quét AI
    để đề xuất bộ sản phẩm phối không gian hợp lý (không lặp trùng sản phẩm/danh mục đã mua).
    """
    try:
        habit = await build_user_habit_profile(
            db=db,
            user_id=user_id,
            user_identifier=user_identifier,
            customer_name=customer_name,
            phone_number=phone_number,
            email=email
        )

        res_all = await db.execute(text("""
            SELECT 
                p.id, p.name, COALESCE(UPPER(c.slug), c.name, '') AS category, p.style_tag, p.description, p.material,
                COALESCE(NULLIF(p.price, 0), NULLIF(p.cost_price, 0), 9500000) AS price,
                COALESCE(p.stock_quantity, 10) AS stock_quantity,
                pi.image_url
            FROM products p
            LEFT JOIN categories c ON p.category_id = c.id
            LEFT JOIN (
                SELECT DISTINCT ON (product_id) product_id, image_url
                FROM product_images ORDER BY product_id, is_primary DESC, id
            ) pi ON p.id = pi.product_id
            WHERE COALESCE(p.status, 'PUBLISHED') = 'PUBLISHED'
              AND COALESCE(p.is_active, TRUE) = TRUE
              AND COALESCE(p.stock_quantity, 10) > 0;
        """))
        all_products = [dict(r) for r in res_all.mappings().all()]

        final_list = score_and_rank_products(
            products=all_products,
            habit=habit,
            limit=limit,
            enforce_category_diversity=True
        )

        top_style = habit["top_style"]
        secondary_style = habit["secondary_style"]
        top_interest_cat = habit["top_interest_cat"]

        if habit["has_personal_data"]:
            profile_summary = {
                "favorite_style": STYLE_NAMES.get(top_style, top_style) if top_style else "Đa phong cách",
                "secondary_style": STYLE_NAMES.get(secondary_style, secondary_style) if secondary_style else None,
                "favorite_category": CATEGORY_NAMES.get(top_interest_cat, top_interest_cat) if top_interest_cat else "Nội thất tổng hợp",
                "favorite_material": habit["top_material"],
                "sources": habit["sources"],
                "is_personalized": True
            }
        else:
            profile_summary = {
                "favorite_style": "Khám phá xu hướng mới",
                "secondary_style": None,
                "favorite_category": "Bộ sưu tập tiêu biểu",
                "favorite_material": None,
                "sources": ["Dữ liệu hệ thống"],
                "is_personalized": False
            }

        return {
            "success": True,
            "profile": profile_summary,
            "data": final_list
        }
    except Exception as e:
        print(f"[Error Personalized Recommendations]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi hệ thống đề xuất: {str(e)}")


@router.get("/digest/preview")
async def preview_user_monthly_digest(
    user_id: Optional[str] = Query(None),
    user_identifier: Optional[str] = Query(None),
    customer_name: Optional[str] = Query(None),
    phone_number: Optional[str] = Query(None),
    email: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db)
):
    """Xem trước hồ sơ gu thẩm mỹ và danh sách sản phẩm mới trong tháng sẽ gửi qua Email."""
    habit = await build_user_habit_profile(
        db=db,
        user_id=user_id,
        user_identifier=user_identifier,
        customer_name=customer_name,
        phone_number=phone_number,
        email=email
    )

    res_new = await db.execute(text("""
        SELECT
            p.id, p.name, COALESCE(UPPER(c.slug), c.name, '') AS category, p.style_tag, p.description, p.material, p.created_at,
            COALESCE(NULLIF(p.price, 0), NULLIF(p.cost_price, 0), 9500000) AS price,
            pi.image_url
        FROM products p
        LEFT JOIN categories c ON p.category_id = c.id
        LEFT JOIN (
            SELECT DISTINCT ON (product_id) product_id, image_url
            FROM product_images ORDER BY product_id, is_primary DESC, id
        ) pi ON p.id = pi.product_id
        WHERE COALESCE(p.status, 'PUBLISHED') = 'PUBLISHED'
          AND COALESCE(p.is_active, TRUE) = TRUE
        ORDER BY p.created_at DESC
        LIMIT 12;
    """))
    new_products = [dict(r) for r in res_new.mappings().all()]
    curated = score_and_rank_products(new_products, habit, limit=4, enforce_category_diversity=True)

    return {
        "success": True,
        "style_summary": {
            "primary_style": STYLE_NAMES.get(habit["top_style"], "Đương đại & Tinh giản"),
            "secondary_style": STYLE_NAMES.get(habit["secondary_style"], None),
            "top_category": CATEGORY_NAMES.get(habit["top_interest_cat"], "Nội thất tổng hợp"),
            "top_material": habit["top_material"],
            "avg_budget": habit["avg_budget"],
            "sources": habit["sources"]
        },
        "monthly_new_arrivals": curated
    }


@router.post("/digest/send-monthly")
async def trigger_monthly_digest_emails(
    payload: dict = Body(default={}),
    db: AsyncSession = Depends(get_db)
):
    """
    Gửi email tổng hợp phong cách yêu thích + sản phẩm mới trong tháng.
- Truyền {"target_email": "abc@gmail.com", "force_resend": true} để gửi thử nghiệm ngay.
- Bỏ trống body để gửi hàng loạt cho toàn bộ khách hàng chưa nhận trong tháng hiện tại.
    """
    target_email = payload.get("target_email")
    force_resend = bool(payload.get("force_resend", False))
    result = await run_monthly_style_digest(
        db=db,
        force_resend=force_resend,
        target_email=target_email
    )
    return result