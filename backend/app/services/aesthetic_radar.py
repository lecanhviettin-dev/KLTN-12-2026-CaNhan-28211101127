import math
import uuid
import traceback
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.services.email_service import send_aesthetic_match_email

STYLE_NAMES = {
    "SCANDINAVIAN": "Scandinavian (Bắc Âu)",
    "JAPANDI": "Japandi (Nhật - Bắc Âu)",
    "MINIMALIST": "Minimalist (Tối giản)",
    "MODERN": "Modern (Hiện đại)",
    "INDUSTRIAL": "Industrial (Công nghiệp)",
    "INDOCHINE": "Indochine (Đông Dương)",
    "LUXURY": "Luxury (Sang trọng)",
}

CATEGORY_NAMES = {
    "SOFA": "Sofa & Ghế Thư Giãn",
    "BAN": "Bàn Trà & Bàn Ăn",
    "GHE": "Ghế Đơn & Ghế Ăn",
    "TU": "Tủ & Kệ Trang Trí",
    "DEN": "Đèn Treo & Chiếu Sáng",
}

STYLE_SIMILARITY_MATRIX: Dict[str, Dict[str, float]] = {
    "JAPANDI": {"JAPANDI": 1.0, "SCANDINAVIAN": 0.88, "MINIMALIST": 0.85, "MODERN": 0.65, "INDOCHINE": 0.55},
    "SCANDINAVIAN": {"SCANDINAVIAN": 1.0, "JAPANDI": 0.88, "MINIMALIST": 0.82, "MODERN": 0.68},
    "MINIMALIST": {"MINIMALIST": 1.0, "JAPANDI": 0.85, "SCANDINAVIAN": 0.82, "MODERN": 0.78, "INDUSTRIAL": 0.55},
    "MODERN": {"MODERN": 1.0, "MINIMALIST": 0.78, "LUXURY": 0.75, "SCANDINAVIAN": 0.68, "INDUSTRIAL": 0.62},
    "LUXURY": {"LUXURY": 1.0, "MODERN": 0.75, "INDOCHINE": 0.65},
    "INDOCHINE": {"INDOCHINE": 1.0, "LUXURY": 0.65, "JAPANDI": 0.55},
    "INDUSTRIAL": {"INDUSTRIAL": 1.0, "MODERN": 0.62, "MINIMALIST": 0.55},
}

COMPLEMENTARY_MAP = {
    "SOFA": ["BAN", "DEN", "TU"],
    "BAN": ["SOFA", "GHE", "DEN"],
    "GHE": ["BAN", "TU"],
    "TU": ["DEN", "SOFA"],
    "DEN": ["SOFA", "BAN"],
}

MATCH_THRESHOLD = 65.0      # Ngưỡng hợp gu (%) để kích hoạt gửi email
COOLDOWN_HOURS = 6          # Giãn cách tối thiểu giữa 2 email gợi ý cho cùng 1 khách


async def ensure_notification_table(db: AsyncSession) -> None:
    await db.execute(text("""
        CREATE TABLE IF NOT EXISTS ai_product_notifications (
            id UUID PRIMARY KEY,
            user_id TEXT,
            user_email VARCHAR(255) NOT NULL,
            customer_name VARCHAR(255),
            product_id UUID NOT NULL,
            match_score NUMERIC(5,2) NOT NULL,
            reason_text TEXT,
            sent_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW()
        );
    """))
    await db.execute(text("""
        CREATE INDEX IF NOT EXISTS idx_ai_notif_user_prod
        ON ai_product_notifications (user_email, product_id);
    """))
    await db.commit()


def _style_affinity(target_style: str, user_style_weights: Dict[str, float]) -> tuple[float, Optional[str]]:
    """Tính độ tương hợp phong cách (0 -> 1) so với phong cách yêu thích nhất của khách."""
    if not target_style or not user_style_weights:
        return 0.0, None

    top_style = max(user_style_weights, key=user_style_weights.get)
    max_w = user_style_weights[top_style] or 1.0

    best_sim = 0.0
    best_user_style = top_style

    for u_style, w in user_style_weights.items():
        sim = 1.0 if u_style == target_style else STYLE_SIMILARITY_MATRIX.get(u_style, {}).get(target_style, 0.25)
        # Tỷ lệ so với phong cách đứng đầu của chính khách hàng đó
        rel_strength = w / max_w
        weighted_sim = sim * (0.75 + 0.25 * rel_strength)
        if weighted_sim > best_sim:
            best_sim = weighted_sim
            best_user_style = u_style

    return min(1.0, best_sim), best_user_style


def _build_personalized_reason(
    product: Dict[str, Any],
    ai_scan_styles: set,
    ai_scan_cats: set,
    cat_view_counts: Dict[str, int],
    purchased_cats: set,
    matched_keyword: Optional[str],
    best_user_style: Optional[str],
    visual_sim: float,
) -> str:
    p_cat = (product.get("category") or "").upper()
    p_style = (product.get("style_tag") or "").upper()
    cat_label = CATEGORY_NAMES.get(p_cat, p_cat)
    style_label = STYLE_NAMES.get(p_style, p_style)

    reasons = []

    if p_style in ai_scan_styles or p_cat in ai_scan_cats:
        reasons.append(
            f"Bạn từng sử dụng tính năng AI quét ảnh mẫu thuộc nhóm {cat_label} phong cách {style_label}"
        )
    elif best_user_style == p_style:
        reasons.append(
            f"Phong cách {style_label} đang là gu thẩm mỹ ưu tiên hàng đầu trong lịch sử khám phá của bạn"
        )
    elif best_user_style:
        u_style_label = STYLE_NAMES.get(best_user_style, best_user_style)
        reasons.append(
            f"Thiết kế {style_label} này có ngôn ngữ thẩm mỹ tương đồng cao với gu {u_style_label} bạn yêu thích"
        )

    views_in_cat = cat_view_counts.get(p_cat, 0)
    if views_in_cat >= 1:
        reasons.append(f"bạn đã có {views_in_cat} lượt xem chi tiết nhóm hàng {cat_label} gần đây")

    if matched_keyword:
        reasons.append(f"trùng khớp từ khóa \"{matched_keyword.title()}\" bạn vừa tìm kiếm")

    if not reasons and any(p_cat in COMPLEMENTARY_MAP.get(pc, []) for pc in purchased_cats):
        reasons.append(
            f"là mảnh ghép hoàn hảo để phối đồng bộ phong cách {style_label} với nội thất bạn đã sở hữu"
        )

    if visual_sim >= 0.70:
        reasons.append(f"độ tương đồng đường nét thị giác AI đạt {int(round(visual_sim * 100))}%")

    if not reasons:
        return f"Hệ thống AI nhận thấy thiết kế {style_label} thuộc nhóm {cat_label} rất phù hợp với hồ sơ thẩm mỹ của bạn."

    sentence = "; ".join(reasons)
    return sentence[0].upper() + sentence[1:] + "."


async def _evaluate_user_match(
    db: AsyncSession,
    user: Dict[str, Any],
    product: Dict[str, Any],
) -> Optional[Dict[str, Any]]:
    """Phân tích toàn diện hành vi của 1 khách hàng và chấm điểm hợp gu với sản phẩm mới."""
    identifiers = set()
    for val in (user.get("phone"), user.get("email"), user.get("full_name"), str(user.get("id") or "")):
        if val and str(val).strip():
            identifiers.add(str(val).strip().lower())

    if not identifiers:
        return None

    id_list = list(identifiers)
    now = datetime.now(timezone.utc)

    style_weights: Dict[str, float] = {}
    category_weights: Dict[str, float] = {}
    cat_view_counts: Dict[str, int] = {}
    ai_scan_styles = set()
    ai_scan_cats = set()
    purchased_cats = set()
    interacted_product_ids = set()
    recent_keywords: List[str] = []

    # 1. Đọc nhật ký hành vi
    res_logs = await db.execute(
        text("""
            SELECT action_type, product_id, category, style_tag, keyword, weight, created_at
            FROM user_behavior_logs
            WHERE LOWER(user_identifier) = ANY(:ids)
            ORDER BY created_at DESC
            LIMIT 80;
        """),
        {"ids": id_list},
    )
    logs = res_logs.mappings().all()

    for lg in logs:
        act = str(lg["action_type"] or "").upper()
        cat = str(lg["category"] or "").upper()
        st = str(lg["style_tag"] or "").upper()
        kw = str(lg["keyword"] or "").strip()
        base_w = float(lg["weight"] or 1.5)

        created_at = lg.get("created_at")
        if created_at:
            if created_at.tzinfo is None:
                created_at = created_at.replace(tzinfo=timezone.utc)
            days_ago = max(0.0, (now - created_at).total_seconds() / 86400.0)
        else:
            days_ago = 1.0

        decay = math.exp(-0.04 * days_ago)
        eff_w = base_w * decay

        if lg.get("product_id"):
            interacted_product_ids.add(str(lg["product_id"]))

        if act == "AI_IMAGE_SEARCH":
            if st:
                ai_scan_styles.add(st)
            if cat:
                ai_scan_cats.add(cat)

        if cat:
            if act == "VIEW_PRODUCT":
                cat_view_counts[cat] = cat_view_counts.get(cat, 0) + 1
                category_weights[cat] = category_weights.get(cat, 0.0) + (1.8 * decay)
            else:
                category_weights[cat] = category_weights.get(cat, 0.0) + eff_w

        if st:
            style_weights[st] = style_weights.get(st, 0.0) + (eff_w * 1.3)

        if kw and len(recent_keywords) < 6:
            recent_keywords.append(kw.lower())

    # 2. Đọc lịch sử đơn hàng đã mua
    res_orders = await db.execute(
        text("""
            SELECT oi.product_id, oi.quantity, p.category, p.style_tag
            FROM orders o
            JOIN order_items oi ON o.id = oi.order_id
            JOIN products p ON oi.product_id = p.id
            WHERE o.status != 'CANCELLED'
              AND (
                  LOWER(COALESCE(o.customer_name, '')) = ANY(:ids)
                  OR LOWER(COALESCE(o.phone_number, '')) = ANY(:ids)
                  OR LOWER(COALESCE(o.customer_email, '')) = ANY(:ids)
              );
        """),
        {"ids": id_list},
    )
    for row in res_orders.mappings().all():
        qty = int(row["quantity"] or 1)
        cat = str(row["category"] or "").upper()
        st = str(row["style_tag"] or "").upper()
        if row.get("product_id"):
            interacted_product_ids.add(str(row["product_id"]))
        if cat:
            purchased_cats.add(cat)
            category_weights[cat] = category_weights.get(cat, 0.0) + (2.5 * qty)
            for comp in COMPLEMENTARY_MAP.get(cat, []):
                category_weights[comp] = category_weights.get(comp, 0.0) + (3.0 * qty)
        if st:
            style_weights[st] = style_weights.get(st, 0.0) + (4.5 * qty)

    if not style_weights and not category_weights:
        print(f"   -> [Skip] {user['email']}: Chưa có dữ liệu hành vi.")
        return None

    for c_key, v_cnt in cat_view_counts.items():
        if v_cnt > 1:
            category_weights[c_key] = category_weights.get(c_key, 0.0) + (2.0 * math.log1p(v_cnt))

    p_cat = (product.get("category") or "").upper()
    p_style = (product.get("style_tag") or "").upper()
    p_name_lower = (product.get("name") or "").lower()
    p_desc_lower = (product.get("description") or "").lower()

    # 3. Điểm Phong cách (tối đa 48 điểm)
    style_aff, best_user_style = _style_affinity(p_style, style_weights)
    style_score = style_aff * 45.0
    if p_style in ai_scan_styles:
        style_score = min(48.0, style_score + 6.0)

    # 4. Điểm Nhóm hàng hóa (so sánh tương đối với danh mục khách quan tâm nhất - tối đa 35 điểm)
    max_cat_w = max(category_weights.values()) if category_weights else 1.0
    cat_rel = (category_weights.get(p_cat, 0.0) / max_cat_w) if max_cat_w > 0 else 0.0
    cat_score = min(35.0, (cat_rel * 30.0) + (5.0 if p_cat in ai_scan_cats else 0.0))

    # 5. Điểm Tương đồng Vector Thị giác OpenCLIP (tối đa 15 điểm)
    visual_sim = 0.0
    if interacted_product_ids and product.get("has_vector"):
        try:
            sim_res = await db.execute(
                text("""
                    SELECT MAX(1 - (p_new.image_vector <=> p_old.image_vector)) AS max_sim
                    FROM product_images p_new
                    JOIN product_images p_old ON CAST(p_old.product_id AS TEXT) = ANY(:old_pids)
                    WHERE p_new.product_id = CAST(:new_pid AS UUID)
                      AND p_new.image_vector IS NOT NULL
                      AND p_old.image_vector IS NOT NULL;
                """),
                {
                    "new_pid": str(product["id"]),
                    "old_pids": list(interacted_product_ids)[:15],
                },
            )
            sim_row = sim_res.mappings().first()
            if sim_row and sim_row["max_sim"] is not None:
                visual_sim = max(0.0, min(1.0, float(sim_row["max_sim"])))
        except Exception as ve:
            print(f"   -> [Visual Sim Info]: {ve}")
            visual_sim = 0.0
    visual_score = visual_sim * 15.0

    # 6. Bonus khớp từ khóa (tối đa 8 điểm)
    matched_kw = next(
        (kw for kw in recent_keywords if len(kw) >= 2 and (kw in p_name_lower or kw in p_desc_lower or kw in p_style.lower())),
        None,
    )
    keyword_score = 8.0 if matched_kw else 0.0

    total_score = round(min(99.0, style_score + cat_score + visual_score + keyword_score), 1)
    print(
        f"   -> [Radar Eval] {user['email']}: Style={style_score:.1f}, Cat={cat_score:.1f}, "
        f"Visual={visual_score:.1f}, KW={keyword_score:.1f} => Tổng={total_score}% (Ngưỡng={MATCH_THRESHOLD}%)"
    )

    if total_score < MATCH_THRESHOLD:
        return None

    reason_text = _build_personalized_reason(
        product=product,
        ai_scan_styles=ai_scan_styles,
        ai_scan_cats=ai_scan_cats,
        cat_view_counts=cat_view_counts,
        purchased_cats=purchased_cats,
        matched_keyword=matched_kw,
        best_user_style=best_user_style,
        visual_sim=visual_sim,
    )

    return {
        "user_id": str(user.get("id") or ""),
        "email": user["email"].strip(),
        "full_name": user.get("full_name") or "Quý khách",
        "match_score": total_score,
        "reason_text": reason_text,
    }


async def run_aesthetic_radar_for_product(product_id: str, ignore_cooldown: bool = False) -> int:
    """
    Quét toàn bộ khách hàng, chấm điểm hợp gu và gửi email cá nhân hóa.
    Trả về số lượng email đã gửi thành công.
    """
    sent_count = 0
    async for db in get_db():
        try:
            await ensure_notification_table(db)

            prod_res = await db.execute(
                text("""
                    SELECT
                        p.id, p.name, p.category, p.style_tag, p.price, p.description, p.status,
                        pi.image_url,
                        (pi.image_vector IS NOT NULL) AS has_vector
                    FROM products p
                    LEFT JOIN (
                        SELECT DISTINCT ON (product_id) product_id, image_url, image_vector
                        FROM product_images
                        ORDER BY product_id, is_primary DESC, id
                    ) pi ON p.id = pi.product_id
                    WHERE p.id = CAST(:pid AS UUID);
                """),
                {"pid": str(product_id)},
            )
            prod_row = prod_res.mappings().first()
            if not prod_row:
                print(f"[AI Aesthetic Radar] Không tìm thấy sản phẩm {product_id}")
                return 0

            if str(prod_row["status"]).upper() != "PUBLISHED":
                print(f"[AI Aesthetic Radar] Sản phẩm '{prod_row['name']}' chưa PUBLISHED (status={prod_row['status']}).")
                return 0

            product = dict(prod_row)
            product["id"] = str(product["id"])
            print(f"[AI Aesthetic Radar] Đang quét khách hàng hợp gu cho '{product['name']}' ({product['category']} - {product['style_tag']})...")

            users_res = await db.execute(
                text("""
                    SELECT id, email, full_name, phone
                    FROM users
                    WHERE email IS NOT NULL
                      AND email LIKE '%@%'
                      AND COALESCE(UPPER(role), 'USER') = 'USER';
                """)
            )
            users = [dict(u) for u in users_res.mappings().all()]
            print(f"[AI Aesthetic Radar] Tìm thấy {len(users)} tài khoản khách hàng cần phân tích.")

            for u in users:
                u_email = u["email"].strip()

                if not ignore_cooldown:
                    dup_res = await db.execute(
                        text("""
                            SELECT 1 FROM ai_product_notifications
                            WHERE LOWER(user_email) = LOWER(:email)
                              AND (
                                  product_id = CAST(:pid AS UUID)
                                  OR sent_at >= NOW() - (:hours * INTERVAL '1 hour')
                              )
                            LIMIT 1;
                        """),
                        {"email": u_email, "pid": product["id"], "hours": COOLDOWN_HOURS},
                    )
                    if dup_res.first():
                        print(f"   -> [Cooldown/Dup] Bỏ qua {u_email} (đã gửi gần đây).")
                        continue

                match_info = await _evaluate_user_match(db, u, product)
                if not match_info:
                    continue

                ok = send_aesthetic_match_email(
                    to_email=match_info["email"],
                    customer_name=match_info["full_name"],
                    product_id=product["id"],
                    product_name=product["name"],
                    category_name=CATEGORY_NAMES.get((product.get("category") or "").upper(), product.get("category") or "Nội thất"),
                    style_name=STYLE_NAMES.get((product.get("style_tag") or "").upper(), product.get("style_tag") or "Hiện đại"),
                    price=float(product.get("price") or 0),
                    image_url=product.get("image_url") or "",
                    match_score=match_info["match_score"],
                    ai_reason=match_info["reason_text"],
                )

                if ok:
                    sent_count += 1
                    await db.execute(
                        text("""
                            INSERT INTO ai_product_notifications
                            (id, user_id, user_email, customer_name, product_id, match_score, reason_text)
                            VALUES
                            (CAST(:id AS UUID), :uid, :email, :cname, CAST(:pid AS UUID), :score, :reason);
                        """),
                        {
                            "id": str(uuid.uuid4()),
                            "uid": match_info["user_id"],
                            "email": match_info["email"],
                            "cname": match_info["full_name"],
                            "pid": product["id"],
                            "score": match_info["match_score"],
                            "reason": match_info["reason_text"],
                        },
                    )
                    await db.commit()

            print(f"[AI Aesthetic Radar] Hoàn tất quét sản phẩm '{product['name']}': Đã gửi {sent_count} email hợp gu.")
        except Exception:
            await db.rollback()
            print(f"[AI Aesthetic Radar Error]:\n{traceback.format_exc()}")
        finally:
            break
    return sent_count