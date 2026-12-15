import smtplib
import uuid
import traceback
from datetime import datetime
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional, Dict, Any, List
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.core.config import settings

ACTION_WEIGHTS = {
    "PURCHASE": 10.0,
    "ADD_TO_CART": 6.0,
    "AI_IMAGE_SEARCH": 5.5,
    "VIEW_PRODUCT": 3.0,
    "SEARCH": 2.0
}

STYLE_NAMES = {
    "SCANDINAVIAN": "Scandinavian (Bắc Âu)",
    "JAPANDI": "Japandi (Nhật - Bắc Âu)",
    "MINIMALIST": "Minimalist (Tối giản)",
    "MODERN": "Modern (Hiện đại)",
    "INDUSTRIAL": "Industrial (Công nghiệp)",
    "INDOCHINE": "Indochine (Đông Dương)",
    "LUXURY": "Luxury (Sang trọng)"
}

STYLE_TIPS = {
    "JAPANDI": "Kết hợp gỗ sồi sáng màu, vải linen thô mộc cùng ánh sáng vàng ấm để giữ trọn tinh thần tĩnh tại Nhật - Bắc Âu.",
    "SCANDINAVIAN": "Ưu tiên các mảng màu trung tính sáng, điểm xuyết đèn thả tối giản và chất liệu gỗ tự nhiên để mở rộng chiều sâu không gian.",
    "MINIMALIST": "Tiết chế chi tiết thừa, tập trung vào đường nét kiến trúc gọn gàng và công năng ẩn để phòng khách luôn thoáng đãng.",
    "MODERN": "Phối hợp bề mặt gỗ mịn, kim loại sơn tĩnh điện và các khối sofa thấp tạo nhịp điệu đương đại tinh tế.",
    "INDUSTRIAL": "Cân bằng nét thô mộc của khung sắt đen, da nâu trầm với ánh đèn rọi ấm áp để không gian có chiều sâu nghệ thuật.",
    "INDOCHINE": "Tôn vinh bản sắc Á Đông bằng mây tre đan, gỗ trầm ấm kết hợp ánh sáng dịu nhẹ đầy hoài niệm.",
    "LUXURY": "Tạo điểm nhấn sang trọng qua chất liệu đá vân mây, da cao cấp và hệ đèn trang trí ánh kim tinh xảo."
}

CATEGORY_NAMES = {
    "SOFA": "Sofa & Ghế Thư Giãn",
    "BAN": "Bàn Trà & Bàn Ăn",
    "GHE": "Ghế Đơn & Ghế Ăn",
    "TU": "Tủ & Kệ Trang Trí",
    "DEN": "Đèn Treo & Chiếu Sáng"
}

CATEGORY_SHORT = {
    "SOFA": "Sofa",
    "BAN": "Bàn",
    "GHE": "Ghế",
    "TU": "Tủ / Kệ",
    "DEN": "Đèn"
}

# Bản đồ phối không gian thực tế (Đã có món A -> Gợi ý món B, C, D để hoàn thiện phòng)
COMPLEMENTARY_MAP = {
    "SOFA": ["BAN", "DEN", "TU", "GHE"],
    "BAN": ["GHE", "SOFA", "DEN", "TU"],
    "GHE": ["BAN", "DEN", "TU"],
    "TU": ["DEN", "SOFA", "GHE"],
    "DEN": ["SOFA", "BAN", "GHE"]
}


async def ensure_digest_log_table(db: AsyncSession) -> None:
    """Tạo bảng lưu lịch sử gửi bản tin hàng tháng nếu chưa tồn tại."""
    await db.execute(text("""
        CREATE TABLE IF NOT EXISTS monthly_style_digests (
            id UUID PRIMARY KEY,
            user_id UUID NULL,
            user_email VARCHAR(255) NOT NULL,
            period_ym VARCHAR(10) NOT NULL,
            favorite_style VARCHAR(100),
            new_products_count INTEGER DEFAULT 0,
            status VARCHAR(30) DEFAULT 'SENT',
            sent_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
    """))
    await db.commit()


async def build_user_habit_profile(
    db: AsyncSession,
    user_id: Optional[str] = None,
    user_identifier: Optional[str] = None,
    customer_name: Optional[str] = None,
    phone_number: Optional[str] = None,
    email: Optional[str] = None
) -> Dict[str, Any]:
    """
    Tổng hợp toàn diện thói quen người dùng từ 3 nguồn:
    1. Lịch sử đơn hàng (đã mua gì -> tránh gợi ý trùng, ưu tiên phối đồ bổ trợ)
    2. Giỏ hàng hiện tại (đang định mua gì)
    3. Nhật ký hành vi (xem sản phẩm, tìm từ khóa, quét ảnh AI)
    """
    identifiers = set()
    for val in (user_id, user_identifier, customer_name, phone_number, email):
        if val and str(val).strip() and str(val).strip().lower() != "guest_user":
            identifiers.add(str(val).strip().lower())

    valid_user_uuid = None
    if user_id:
        try:
            valid_user_uuid = str(uuid.UUID(str(user_id)))
        except Exception:
            valid_user_uuid = None

    style_scores: Dict[str, float] = {}
    category_interest: Dict[str, float] = {}
    category_recommend: Dict[str, float] = {}
    material_scores: Dict[str, float] = {}

    owned_product_ids = set()
    owned_categories = set()
    cart_product_ids = set()
    viewed_product_ids = set()
    browsed_unbought_categories = set()

    ai_styles_used = set()
    recent_keywords: List[str] = []
    observed_prices: List[float] = []
    signal_sources = set()

    # ------------------------------------------------------------------
    # NGUỒN 1: LỊCH SỬ MUA HÀNG (ORDERS + ORDER_ITEMS)
    # ------------------------------------------------------------------
    if identifiers or valid_user_uuid:
        id_list = list(identifiers) if identifiers else ["__none__"]
        res_orders = await db.execute(text("""
            SELECT oi.product_id, oi.quantity, COALESCE(NULLIF(oi.price, 0), p.price, 0) AS item_price,
                   COALESCE(UPPER(c.slug), c.name, '') AS category, p.style_tag, p.material
            FROM orders o
            JOIN order_items oi ON o.id = oi.order_id
            JOIN products p ON oi.product_id = p.id
            LEFT JOIN categories c ON p.category_id = c.id
            WHERE COALESCE(o.status, 'PENDING') != 'CANCELLED'
              AND (
                  (CAST(:uid AS UUID) IS NOT NULL AND o.user_id = CAST(:uid AS UUID))
                  OR LOWER(COALESCE(o.customer_name, '')) = ANY(:ids)
                  OR LOWER(COALESCE(o.phone_number, '')) = ANY(:ids)
                  OR LOWER(COALESCE(o.customer_email, '')) = ANY(:ids)
              );
        """), {"uid": valid_user_uuid, "ids": id_list})

        for row in res_orders.mappings().all():
            signal_sources.add("Lịch sử mua hàng")
            pid = str(row["product_id"])
            qty = max(1, int(row["quantity"] or 1))
            cat = str(row["category"] or "").upper().strip()
            st = str(row["style_tag"] or "").upper().strip()
            mat = str(row["material"] or "").strip()
            price_val = float(row["item_price"] or 0)

            owned_product_ids.add(pid)
            if price_val > 0:
                observed_prices.append(price_val)

            if cat:
                owned_categories.add(cat)
                category_interest[cat] = category_interest.get(cat, 0.0) + (8.0 * qty)
                category_recommend[cat] = category_recommend.get(cat, 0.0) + (2.0 * qty)
                for rank_idx, comp_cat in enumerate(COMPLEMENTARY_MAP.get(cat, [])):
                    boost = max(3.5, 7.5 - rank_idx * 1.2) * qty
                    category_recommend[comp_cat] = category_recommend.get(comp_cat, 0.0) + boost

            if st:
                style_scores[st] = style_scores.get(st, 0.0) + (10.0 * qty)
            if mat:
                material_scores[mat] = material_scores.get(mat, 0.0) + (4.0 * qty)

    # ------------------------------------------------------------------
    # NGUỒN 2: GIỎ HÀNG HIỆN TẠI (USER_CART_ITEMS)
    # ------------------------------------------------------------------
    if valid_user_uuid:
        res_cart = await db.execute(text("""
            SELECT uci.product_id, uci.quantity,
                   COALESCE(UPPER(c.slug), c.name, '') AS category, p.style_tag, p.material, p.price
            FROM user_cart_items uci
            JOIN products p ON uci.product_id = p.id
            LEFT JOIN categories c ON p.category_id = c.id
            WHERE uci.user_id = CAST(:uid AS UUID);
        """), {"uid": valid_user_uuid})

        for row in res_cart.mappings().all():
            signal_sources.add("Giỏ hàng hiện tại")
            pid = str(row["product_id"])
            qty = max(1, int(row["quantity"] or 1))
            cat = str(row["category"] or "").upper().strip()
            st = str(row["style_tag"] or "").upper().strip()
            mat = str(row["material"] or "").strip()
            price_val = float(row["price"] or 0)

            cart_product_ids.add(pid)
            if price_val > 0:
                observed_prices.append(price_val)

            if cat:
                category_interest[cat] = category_interest.get(cat, 0.0) + (6.0 * qty)
                for rank_idx, comp_cat in enumerate(COMPLEMENTARY_MAP.get(cat, [])):
                    boost = max(3.0, 6.0 - rank_idx * 1.0) * qty
                    category_recommend[comp_cat] = category_recommend.get(comp_cat, 0.0) + boost
            if st:
                style_scores[st] = style_scores.get(st, 0.0) + (7.0 * qty)
            if mat:
                material_scores[mat] = material_scores.get(mat, 0.0) + (3.0 * qty)

    # ------------------------------------------------------------------
    # NGUỒN 3: HÀNH VI XEM, TÌM KIẾM & QUÉT ẢNH AI (USER_BEHAVIOR_LOGS)
    # ------------------------------------------------------------------
    if identifiers:
        res_logs = await db.execute(text("""
            SELECT l.action_type, l.product_id,
                   COALESCE(UPPER(c.slug), c.name, '') AS category,
                   l.style_tag, l.keyword, l.weight,
                   p.price AS prod_price, p.material AS prod_material
            FROM user_behavior_logs l
            LEFT JOIN products p ON l.product_id = p.id
            LEFT JOIN categories c ON l.category_id = c.id
            WHERE LOWER(l.user_identifier) = ANY(:ids)
            ORDER BY l.created_at DESC
            LIMIT 60;
        """), {"ids": list(identifiers)})

        for idx, lg in enumerate(res_logs.mappings().all()):
            recency_factor = max(0.45, 1.0 - (idx * 0.012))
            act = str(lg["action_type"] or "VIEW_PRODUCT").upper()
            base_w = ACTION_WEIGHTS.get(act, float(lg["weight"] or 1.5))
            w = base_w * recency_factor

            pid = str(lg["product_id"]) if lg["product_id"] else None
            cat = str(lg["category"] or "").upper().strip()
            st = str(lg["style_tag"] or "").upper().strip()
            kw = str(lg["keyword"] or "").strip()
            mat = str(lg["prod_material"] or "").strip()
            p_price = float(lg["prod_price"] or 0)

            if act == "AI_IMAGE_SEARCH":
                signal_sources.add("Phân tích ảnh AI")
                if st:
                    ai_styles_used.add(st)
            elif act == "SEARCH":
                signal_sources.add("Từ khóa tìm kiếm")
            elif act == "ADD_TO_CART":
                signal_sources.add("Giỏ hàng")
                if pid:
                    cart_product_ids.add(pid)
            else:
                signal_sources.add("Lịch sử xem sản phẩm")
                if pid:
                    viewed_product_ids.add(pid)

            if p_price > 0:
                observed_prices.append(p_price)

            if cat:
                category_interest[cat] = category_interest.get(cat, 0.0) + w
                if cat not in owned_categories:
                    browsed_unbought_categories.add(cat)
                    category_recommend[cat] = category_recommend.get(cat, 0.0) + (w * 1.25)
                else:
                    for comp_cat in COMPLEMENTARY_MAP.get(cat, [])[:2]:
                        category_recommend[comp_cat] = category_recommend.get(comp_cat, 0.0) + (w * 0.8)

            if st:
                style_scores[st] = style_scores.get(st, 0.0) + (w * 1.35)
            if mat:
                material_scores[mat] = material_scores.get(mat, 0.0) + (w * 0.6)
            if kw and kw.upper() not in recent_keywords and len(recent_keywords) < 6:
                recent_keywords.append(kw.upper())

    sorted_styles = sorted(style_scores.items(), key=lambda x: x[1], reverse=True)
    top_style = sorted_styles[0][0] if sorted_styles else None
    secondary_style = sorted_styles[1][0] if len(sorted_styles) > 1 else None

    top_interest_cat = max(category_interest, key=category_interest.get) if category_interest else None
    top_material = max(material_scores, key=material_scores.get) if material_scores else None

    avg_budget = (sum(observed_prices) / len(observed_prices)) if observed_prices else None
    has_personal_data = bool(style_scores or category_interest or recent_keywords)

    return {
        "has_personal_data": has_personal_data,
        "style_scores": style_scores,
        "top_style": top_style,
        "secondary_style": secondary_style,
        "category_interest": category_interest,
        "category_recommend": category_recommend,
        "top_interest_cat": top_interest_cat,
        "top_material": top_material,
        "avg_budget": avg_budget,
        "owned_product_ids": owned_product_ids,
        "owned_categories": owned_categories,
        "cart_product_ids": cart_product_ids,
        "viewed_product_ids": viewed_product_ids,
        "browsed_unbought_categories": browsed_unbought_categories,
        "ai_styles_used": ai_styles_used,
        "recent_keywords": recent_keywords,
        "sources": list(signal_sources)
    }


def score_and_rank_products(
    products: List[Dict[str, Any]],
    habit: Dict[str, Any],
    limit: int = 4,
    enforce_category_diversity: bool = True
) -> List[Dict[str, Any]]:
    """
    Chấm điểm sản phẩm dựa trên hồ sơ thói quen và đảm bảo tính đa dạng danh mục.
    """
    has_data = habit["has_personal_data"]
    style_scores = habit["style_scores"]
    category_recommend = habit["category_recommend"]
    top_style = habit["top_style"]
    secondary_style = habit["secondary_style"]
    owned_product_ids = habit["owned_product_ids"]
    owned_categories = habit["owned_categories"]
    cart_product_ids = habit["cart_product_ids"]
    viewed_product_ids = habit["viewed_product_ids"]
    browsed_unbought = habit["browsed_unbought_categories"]
    ai_styles_used = habit["ai_styles_used"]
    recent_keywords = habit["recent_keywords"]
    top_material = habit["top_material"]
    avg_budget = habit["avg_budget"]

    owned_cat_label = (
        CATEGORY_SHORT.get(next(iter(owned_categories)), "nội thất")
        if owned_categories else ""
    )

    scored_items = []
    for raw_p in products:
        p = dict(raw_p)
        pid = str(p["id"])
        cat = str(p.get("category") or "").upper().strip()
        st = str(p.get("style_tag") or "").upper().strip()
        mat = str(p.get("material") or "").strip()
        name_upper = str(p.get("name") or "").upper()
        desc_upper = str(p.get("description") or "").upper()
        price = float(p.get("price") or 0)

        score = 0.0
        badge = "Đề xuất tuyển chọn"
        reason = "Thiết kế nội thất tiêu biểu được ưa chuộng tại showroom"

        if has_data:
            if st in style_scores:
                score += style_scores[st] * 1.45

            if cat in category_recommend:
                score += category_recommend[cat] * 1.25

            is_cross_sell = bool(owned_categories and cat and cat not in owned_categories and st == top_style)
            if is_cross_sell:
                score += 11.0

            is_unbought_intent = bool(cat in browsed_unbought and pid not in owned_product_ids)
            if is_unbought_intent:
                score += 7.5

            matched_kw = next(
                (k for k in recent_keywords if len(k) >= 2 and (k in name_upper or k in desc_upper)),
                None
            )
            if matched_kw:
                score += 6.5

            if top_material and mat and top_material.lower() in mat.lower():
                score += 3.0
            if avg_budget and avg_budget > 0 and price > 0:
                ratio = price / avg_budget
                if 0.55 <= ratio <= 1.55:
                    score += 3.5

            style_label = STYLE_NAMES.get(st, st)
            cat_label = CATEGORY_NAMES.get(cat, cat)

            if is_cross_sell:
                badge = f"Phối không gian {st}"
                reason = f"Hoàn thiện bộ {style_label} hài hòa cùng {owned_cat_label} bạn đã sở hữu"
            elif st in ai_styles_used and cat not in owned_categories:
                badge = f"Khớp ảnh mẫu AI · {st}"
                reason = f"Đồng điệu ngôn ngữ {style_label} từ không gian bạn đã phân tích AI"
            elif matched_kw:
                badge = "Khớp tìm kiếm gần đây"
                reason = f"Phù hợp từ khóa '{matched_kw.title()}' và gu {style_label} của bạn"
            elif is_unbought_intent and st == top_style:
                badge = f"Đúng gu {st}"
                reason = f"Mẫu {cat_label.lower()} chuẩn phong cách {style_label} bạn đang quan tâm"
            elif st == top_style:
                badge = f"Gu {st}"
                reason = f"Thiết kế {style_label} đồng nhất với sở thích thẩm mỹ của bạn"
            elif secondary_style and st == secondary_style:
                badge = f"Gợi ý mở rộng · {st}"
                reason = f"Lựa chọn {style_label} tinh tế bổ sung cho không gian sống"
            elif cat in category_recommend:
                badge = f"Gợi ý {CATEGORY_SHORT.get(cat, cat)}"
                reason = f"Thuộc nhóm {cat_label.lower()} phù hợp nhu cầu bài trí của bạn"

            if pid in owned_product_ids:
                score *= 0.12
                badge = "Đã sở hữu"
                reason = "Sản phẩm đã có trong bộ sưu tập của bạn"
            elif pid in cart_product_ids:
                score *= 0.20
                badge = "Đang trong giỏ"
                reason = "Sản phẩm đang chờ thanh toán trong giỏ hàng của bạn"
            elif cat in owned_categories:
                score *= 0.58
            elif pid in viewed_product_ids:
                score *= 0.92

        p["id"] = pid
        p["price"] = price
        p["_score"] = round(score, 3)
        p["recommend_badge"] = badge
        p["recommend_reason"] = reason
        scored_items.append(p)

    scored_items.sort(key=lambda x: x["_score"], reverse=True)

    if not enforce_category_diversity or len(scored_items) <= limit:
        final_list = scored_items[:limit]
    else:
        selected = []
        used_cats = set()
        leftovers = []

        for item in scored_items:
            c = str(item.get("category") or "OTHER").upper()
            if c not in used_cats and len(selected) < limit:
                selected.append(item)
                used_cats.add(c)
            else:
                leftovers.append(item)

        for item in leftovers:
            if len(selected) >= limit:
                break
            selected.append(item)

        final_list = selected

    for item in final_list:
        item.pop("_score", None)

    return final_list


def build_monthly_digest_html(
    customer_name: str,
    period_label: str,
    habit: Dict[str, Any],
    curated_new_products: List[Dict[str, Any]]
) -> str:
    """Tạo giao diện Email HTML tông trắng sữa - nâu gỗ trầm sang trọng."""
    top_style = habit.get("top_style")
    sec_style = habit.get("secondary_style")
    top_cat = habit.get("top_interest_cat")
    top_mat = habit.get("top_material")
    avg_budget = habit.get("avg_budget")

    primary_style_name = STYLE_NAMES.get(top_style, "Đương đại & Tinh giản") if top_style else "Đương đại & Tinh giản"
    secondary_style_name = STYLE_NAMES.get(sec_style, "") if sec_style else ""
    interest_cat_name = CATEGORY_NAMES.get(top_cat, "Nội thất phòng khách & phòng ăn") if top_cat else "Nội thất không gian sống"
    style_tip = STYLE_TIPS.get(
        top_style,
        "Ưu tiên sự cân bằng giữa ánh sáng tự nhiên, tỷ lệ hình khối gọn gàng và chất liệu bền vững để nâng tầm trải nghiệm sống."
    )
    budget_text = f"~{int(round(avg_budget / 100000) * 100000):,} VNĐ".replace(",", ".") if avg_budget else "Đa dạng phân khúc"

    product_cards_html = ""
    for prod in curated_new_products:
        img_url = prod.get("image_url") or ""
        if img_url and not img_url.startswith("http"):
            img_url = f"http://localhost:8005{img_url if img_url.startswith('/') else '/' + img_url}"
        if not img_url:
            img_url = "https://via.placeholder.com/480x320/F3EFEA/8C6D53?text=Furniture+AI+Studio"

        price_formatted = f"{int(round(float(prod.get('price') or 0))):,}".replace(",", ".") + " VNĐ"
        prod_link = f"{settings.FRONTEND_URL.rstrip('/')}/products/{prod['id']}"
        badge = prod.get("recommend_badge") or "Thiết kế mới trong tháng"
        reason = prod.get("recommend_reason") or "Bộ sưu tập mới ra mắt tháng này"

        product_cards_html += f"""
        <tr>
          <td style="padding: 0 0 18px 0;">
            <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFFFFF; border:1px solid #EAE4DC; border-radius:14px; overflow:hidden;">
              <tr>
                <td width="165" valign="top" style="background-color:#F3EFEA;">
                  <img src="{img_url}" alt="{prod['name']}" width="165" height="145" style="display:block; width:165px; height:145px; object-fit:cover;" />
                </td>
                <td valign="top" style="padding:16px 18px;">
                  <div style="display:inline-block; background-color:#EFE8DE; color:#735740; font-size:11px; font-weight:600; padding:3px 10px; border-radius:999px; margin-bottom:7px;">
                    {badge}
                  </div>
                  <div style="font-size:16px; font-weight:600; color:#2C2621; margin-bottom:5px;">
                    {prod['name']}
                  </div>
                  <div style="font-size:12.5px; color:#6E655D; line-height:1.45; margin-bottom:10px;">
                    {reason}
                  </div>
                  <table width="100%" cellpadding="0" cellspacing="0" border="0">
                    <tr>
                      <td style="font-size:15px; font-weight:700; color:#735740;">
                        {price_formatted}
                      </td>
                      <td align="right">
                        <a href="{prod_link}" style="display:inline-block; background-color:#2C2621; color:#FAF8F5; text-decoration:none; font-size:12px; font-weight:600; padding:8px 14px; border-radius:8px;">
                          Xem thiết kế
                        </a>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        """

    return f"""
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="UTF-8" />
      <title>Bản Tin Phong Cách Nội Thất {period_label}</title>
    </head>
    <body style="margin:0; padding:0; background-color:#FAF8F5; font-family:'Be Vietnam Pro','Segoe UI',Arial,sans-serif; color:#2C2621;">
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FAF8F5; padding:32px 16px;">
        <tr>
          <td align="center">
            <table width="620" cellpadding="0" cellspacing="0" border="0" style="max-width:620px; width:100%;">
              <tr>
                <td style="background-color:#F3EFEA; border:1px solid #E4DDD2; border-radius:18px; padding:28px 30px; text-align:left;">
                  <div style="font-size:11px; font-weight:700; letter-spacing:0.1em; text-transform:uppercase; color:#8C6D53; margin-bottom:6px;">
                    FURNITURE AI STUDIO &bull; BẢN TIN THÁNG {period_label}
                  </div>
                  <h1 style="margin:0 0 10px 0; font-size:24px; font-weight:600; color:#2C2621; line-height:1.3;">
                    Hồ Sơ Gu Thẩm Mỹ &amp; Bộ Sưu Tập Mới Dành Cho {customer_name}
                  </h1>
                  <p style="margin:0; font-size:13.5px; color:#6E655D; line-height:1.6;">
                    Dựa trên hành trình khám phá và lựa chọn nội thất của bạn tại cửa hàng, hệ thống AI đã tổng hợp bức tranh phong cách cá nhân cùng những thiết kế vừa ra mắt trong tháng.
                  </p>
                </td>
              </tr>

              <tr><td style="height:20px;"></td></tr>

              <tr>
                <td style="background-color:#FFFFFF; border:1px solid #EAE4DC; border-radius:16px; padding:24px 26px;">
                  <div style="font-size:11px; font-weight:700; letter-spacing:0.08em; text-transform:uppercase; color:#8C6D53; margin-bottom:12px;">
                    TỔNG HỢP GU THẨM MỸ CỦA BẠN
                  </div>
                  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FAF8F5; border:1px solid #EAE4DC; border-radius:12px; padding:14px 16px;">
                    <tr>
                      <td width="50%" style="padding:6px 8px; vertical-align:top;">
                        <div style="font-size:11.5px; color:#9A9086;">Phong cách chủ đạo</div>
                        <div style="font-size:15px; font-weight:700; color:#2C2621; margin-top:3px;">{primary_style_name}</div>
                        {f'<div style="font-size:11.5px; color:#6E655D; margin-top:2px;">Kết hợp hài hòa: {secondary_style_name}</div>' if secondary_style_name else ''}
                      </td>
                      <td width="50%" style="padding:6px 8px; vertical-align:top;">
                        <div style="font-size:11.5px; color:#9A9086;">Nhóm nội thất quan tâm</div>
                        <div style="font-size:14.5px; font-weight:600; color:#735740; margin-top:3px;">{interest_cat_name}</div>
                        <div style="font-size:11.5px; color:#6E655D; margin-top:2px;">Phân khúc: {budget_text}</div>
                      </td>
                    </tr>
                    {f'<tr><td colspan="2" style="padding:6px 8px 2px;"><div style="font-size:12px; color:#5C534B;">Chất liệu yêu thích: <strong>{top_mat}</strong></div></td></tr>' if top_mat else ''}
                  </table>

                  <div style="margin-top:14px; padding:12px 15px; background-color:#F6F2EC; border-left:3px solid #8C6D53; border-radius:8px; font-size:13px; color:#4E463F; line-height:1.55;">
                    <strong>Gợi ý bài trí tháng này:</strong> {style_tip}
                  </div>
                </td>
              </tr>

              <tr><td style="height:22px;"></td></tr>

              <tr>
                <td>
                  <div style="font-size:11px; font-weight:700; letter-spacing:0.08em; text-transform:uppercase; color:#8C6D53; margin-bottom:4px;">
                    BỘ SƯU TẬP MỚI TRONG THÁNG {period_label}
                  </div>
                  <h2 style="margin:0 0 14px 0; font-size:19px; font-weight:600; color:#2C2621;">
                    Thiết Kế Mới Ra Mắt Phù Hợp Với Gu Của Bạn
                  </h2>
                </td>
              </tr>

              {product_cards_html}

              <tr>
                <td align="center" style="padding-top:10px;">
                  <a href="{settings.FRONTEND_URL}" style="display:inline-block; background-color:#2C2621; color:#FAF8F5; text-decoration:none; font-size:13.5px; font-weight:600; padding:13px 28px; border-radius:10px;">
                    Khám Phá Toàn Bộ Showroom Trực Tuyến
                  </a>
                  <p style="margin:18px 0 0 0; font-size:12px; color:#9A9086; line-height:1.5;">
                    Furniture AI Store &bull; 54 Trần Văn Ơn, Đà Nẵng<br/>
                    Email tổng hợp định kỳ hàng tháng dành riêng cho thành viên.
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
    """


def _send_smtp_html(to_email: str, subject: str, html_body: str) -> bool:
    """Gửi email HTML qua SMTP đã cấu hình trong settings."""
    if not settings.SMTP_USER or not settings.SMTP_PASSWORD:
        print(f"[Monthly Digest] Bỏ qua gửi thật tới {to_email} do chưa cấu hình SMTP_USER/SMTP_PASSWORD.")
        return False

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = f"{settings.SMTP_FROM_NAME} <{settings.SMTP_USER}>"
    msg["To"] = to_email
    msg.attach(MIMEText(html_body, "html", "utf-8"))

    with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as server:
        server.starttls()
        server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        server.sendmail(settings.SMTP_USER, [to_email], msg.as_string())
    return True


async def run_monthly_style_digest(
    db: AsyncSession,
    force_resend: bool = False,
    target_email: Optional[str] = None
) -> Dict[str, Any]:
    """
    Chạy tác vụ tổng hợp phong cách yêu thích + sản phẩm mới trong tháng
    và gửi email cho từng khách hàng.
    """
    await ensure_digest_log_table(db)

    now = datetime.now()
    period_ym = now.strftime("%Y-%m")
    period_label = now.strftime("%m/%Y")

    # 1. Lấy danh sách sản phẩm mới thêm trong tháng hiện tại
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
          AND p.created_at >= date_trunc('month', CURRENT_DATE)
        ORDER BY p.created_at DESC
        LIMIT 20;
    """))
    new_products = [dict(r) for r in res_new.mappings().all()]

    if not new_products:
        res_recent = await db.execute(text("""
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
        new_products = [dict(r) for r in res_recent.mappings().all()]

    if not new_products:
        return {"success": True, "sent_count": 0, "message": "Chưa có sản phẩm mới để gửi bản tin."}

    # 2. Lấy danh sách khách hàng có email hợp lệ (chuẩn 3NF với bảng roles)
    if target_email:
        res_users = await db.execute(text("""
            SELECT u.id, u.full_name, u.email, u.phone_number AS phone
            FROM users u
            WHERE LOWER(u.email) = LOWER(:em)
            LIMIT 1;
        """), {"em": target_email.strip()})
        users = [dict(r) for r in res_users.mappings().all()]
        if not users:
            users = [{"id": None, "full_name": "Quý khách", "email": target_email.strip(), "phone": None}]
    else:
        res_users = await db.execute(text("""
            SELECT u.id, u.full_name, u.email, u.phone_number AS phone
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            WHERE COALESCE(u.is_active, TRUE) = TRUE
              AND COALESCE(UPPER(r.role_code), 'USER') = 'USER'
              AND u.email IS NOT NULL
              AND u.email LIKE '%@%';
        """))
        users = [dict(r) for r in res_users.mappings().all()]

    sent_count = 0
    skipped_count = 0
    details = []

    for u in users:
        u_email = str(u["email"]).strip()
        u_id = str(u["id"]) if u.get("id") else None
        u_name = u.get("full_name") or "Quý khách"
        u_phone = u.get("phone")

        if not force_resend:
            chk = await db.execute(text("""
                SELECT id FROM monthly_style_digests
                WHERE LOWER(user_email) = LOWER(:em) AND period_ym = :ym AND status = 'SENT'
                LIMIT 1;
            """), {"em": u_email, "ym": period_ym})
            if chk.first():
                skipped_count += 1
                continue

        habit = await build_user_habit_profile(
            db=db,
            user_id=u_id,
            user_identifier=u_phone or u_email,
            customer_name=u_name,
            phone_number=u_phone,
            email=u_email
        )

        curated_new = score_and_rank_products(
            products=new_products,
            habit=habit,
            limit=4,
            enforce_category_diversity=True
        )

        fav_style_label = (
            STYLE_NAMES.get(habit["top_style"], habit["top_style"])
            if habit["top_style"] else "Đương đại & Tinh giản"
        )

        html_body = build_monthly_digest_html(
            customer_name=u_name,
            period_label=period_label,
            habit=habit,
            curated_new_products=curated_new
        )

        subject = f"[Furniture AI Store] Gu thẩm mỹ {fav_style_label} & Bộ sưu tập mới tháng {period_label}"

        try:
            smtp_sent = _send_smtp_html(u_email, subject, html_body)
            status_str = "SENT" if smtp_sent else "LOGGED_NO_SMTP"

            await db.execute(text("""
                INSERT INTO monthly_style_digests (
                    id, user_id, user_email, period_ym, favorite_style, new_products_count, status
                )
                VALUES (
                    CAST(:id AS UUID), CAST(:uid AS UUID), :em, :ym, :style, :cnt, :st
                );
            """), {
                "id": str(uuid.uuid4()),
                "uid": u_id,
                "em": u_email,
                "ym": period_ym,
                "style": fav_style_label,
                "cnt": len(curated_new),
                "st": status_str
            })
            await db.commit()
            sent_count += 1
            details.append({
                "email": u_email,
                "customer_name": u_name,
                "favorite_style": fav_style_label,
                "new_products_recommended": [p["name"] for p in curated_new],
                "delivery_status": status_str
            })
        except Exception as mail_err:
            await db.rollback()
            print(f"[Monthly Digest Error] {u_email}: {traceback.format_exc()}")
            details.append({
                "email": u_email,
                "delivery_status": f"FAILED: {str(mail_err)}"
            })

    return {
        "success": True,
        "period": period_ym,
        "sent_count": sent_count,
        "skipped_count": skipped_count,
        "details": details
    }