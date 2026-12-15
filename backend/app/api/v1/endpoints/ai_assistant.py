import asyncio
import hashlib
import logging
import os
import re
import unicodedata
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from dotenv import load_dotenv
from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.auth_guard import require_authenticated_user

logger = logging.getLogger("chat_kts")

BASE_DIR = Path(__file__).resolve().parents[3]
env_file = BASE_DIR / ".env"
if env_file.exists():
    load_dotenv(dotenv_path=env_file)
else:
    load_dotenv()

GEMINI_MODEL_NAME = os.getenv("GEMINI_MODEL_NAME", "gemini-2.5-flash").strip()
GEMINI_TIMEOUT_SECONDS = float(os.getenv("GEMINI_TIMEOUT_SECONDS", "12"))
SUPPORT_HOTLINE = os.getenv("SUPPORT_HOTLINE", "1900-8899")

try:
    import google.generativeai as genai

    raw_key = os.getenv("GEMINI_API_KEY", "").strip()
    if raw_key and len(raw_key) > 20:
        genai.configure(api_key=raw_key)
        model = genai.GenerativeModel(GEMINI_MODEL_NAME)
        logger.info("KTS AI khởi tạo model: %s", GEMINI_MODEL_NAME)
    else:
        model = None
except Exception:
    logger.exception("Không khởi tạo được Gemini client")
    model = None

router = APIRouter()

STYLE_ALIASES: Dict[str, str] = {
    "industrial": "INDUSTRIAL",
    "cong nghiep": "INDUSTRIAL",
    "scandinavian": "SCANDINAVIAN",
    "scadinavian": "SCANDINAVIAN",
    "bac au": "SCANDINAVIAN",
    "japandi": "JAPANDI",
    "nhat ban": "JAPANDI",
    "indochine": "INDOCHINE",
    "dong duong": "INDOCHINE",
    "minimalist": "MINIMALIST",
    "toi gian": "MINIMALIST",
    "modern": "MODERN",
    "morden": "MODERN",
    "hien dai": "MODERN",
    "classic": "CLASSIC",
    "co dien": "CLASSIC",
    "vintage": "VINTAGE",
    "luxury": "LUXURY",
    "sang trong": "LUXURY",
}

STYLE_PROFILES: Dict[str, str] = {
    "JAPANDI": "sự giao thoa giữa tinh thần tối giản Nhật Bản và nét ấm áp Bắc Âu, ưu tiên gỗ tự nhiên sáng màu và đường nét thanh thoát",
    "SCANDINAVIAN": "phong cách Bắc Âu phóng khoáng với gam trắng – kem – gỗ tự nhiên, tối ưu ánh sáng và sự ấm cúng",
    "INDUSTRIAL": "chất liệu thô mộc cá tính như khung sắt sơn tĩnh điện, gỗ tối màu và da thuộc",
    "INDOCHINE": "nét hoài cổ Á Đông sang trọng kết hợp mây tre đan, gỗ trầm và họa tiết truyền thống",
    "MINIMALIST": "triết lý 'ít mà chất', lược bỏ chi tiết rườm rà, tập trung vào tỷ lệ hình khối và công năng",
    "MODERN": "đường nét dứt khoát, bề mặt phẳng mịn, dễ phối hợp với nhiều kiểu căn hộ chung cư hiện đại",
    "LUXURY": "chất liệu cao cấp như da, đá vân mây, kim loại mạ tạo điểm nhấn sang trọng",
    "VINTAGE": "vẻ đẹp hoài niệm nhẹ nhàng với tông màu trầm ấm và đường cong mềm mại",
    "CLASSIC": "tỷ lệ cân xứng, đường phào chỉ tinh xảo mang hơi thở châu Âu cổ điển",
}

STYLE_MATERIAL_AFFINITY: Dict[str, List[str]] = {
    "WOOD": ["JAPANDI", "SCANDINAVIAN", "INDOCHINE", "VINTAGE", "CLASSIC"],
    "IRON": ["INDUSTRIAL", "MODERN", "MINIMALIST"],
    "LEATHER": ["LUXURY", "INDUSTRIAL", "MODERN", "CLASSIC"],
    "FABRIC": ["JAPANDI", "SCANDINAVIAN", "MODERN", "MINIMALIST", "VINTAGE"],
    "GLASS_STONE": ["LUXURY", "MODERN", "MINIMALIST"],
}

PRODUCT_TYPE_ALIASES: Dict[str, List[str]] = {
    "SINGLE_CHAIR": ["ghe don", "ghe thu gian don", "armchair", "armchair don", "ghe banh"],
    "SEATING": [
        "ghe", "ghe don", "sofa", "so pha", "ghe sofa", "ghe bang", "ghe dai",
        "ghe thu gian", "ghe an", "ghe lam viec", "ghe van phong",
    ],
    "SOFA": ["sofa", "so pha", "ghe sofa", "ghe bang", "ghe thu gian"],
    "TABLE": ["ban tra", "ban an", "ban sofa", "ban goc", "ban lam viec", "ban"],
    "CABINET": ["tu", "ke", "ke tivi", "tu giay", "tu dau giuong", "tu quan ao", "ke sach"],
    "BED": ["giuong", "giuong ngu"],
    "LIGHT": ["den", "den treo", "den tha", "den tran", "den ban"],
}

TYPE_LABELS: Dict[str, str] = {
    "SINGLE_CHAIR": "ghế đơn",
    "SEATING": "ghế / sofa",
    "SOFA": "sofa",
    "TABLE": "bàn",
    "CABINET": "tủ / kệ",
    "BED": "giường ngủ",
    "LIGHT": "đèn trang trí",
}

MATERIAL_ALIASES: Dict[str, Tuple[str, List[str]]] = {
    "IRON": ("khung sắt / kim loại", ["bang sat", "khung sat", "chan sat", "sat", "thep", "kim loai", "inox"]),
    "WOOD": ("khung gỗ / chất liệu gỗ", ["khung go", "bang go", "go soi", "go oc cho", "go tan bi", "go", "tre", "may"]),
    "LEATHER": ("bọc da", ["boc da", "chat lieu da", "da bo", "da pu", "da"]),
    "FABRIC": ("bọc vải / nỉ", ["boc ni", "boc vai", "vai bo", "nhung", "ni", "vai"]),
    "GLASS_STONE": ("kính / mặt đá", ["mat da", "da marble", "kinh", "cuong luc"]),
}

COLOR_ALIASES: Dict[str, Tuple[str, List[str]]] = {
    "WHITE_CREAM": ("trắng / kem / be", ["mau trang", "trang", "kem", "mau be", "be", "sua"]),
    "WOOD_BROWN": ("nâu gỗ / trầm ấm", ["mau nau", "nau", "oc cho", "canh gian", "vang go"]),
    "BLACK_GREY": ("đen / xám / ghi", ["mau den", "den", "xam", "ghi", "charcoal"]),
    "GREEN_BLUE": ("xanh rêu / xanh navy", ["xanh reu", "xanh la", "xanh duong", "navy"]),
}

ROOM_ALIASES: Dict[str, Tuple[str, List[str]]] = {
    "LIVING_ROOM": ("phòng khách", ["phong khach", "tiep khach", "khong gian chung"]),
    "BEDROOM": ("phòng ngủ", ["phong ngu", "giac ngu", "dau giuong"]),
    "DINING_ROOM": ("phòng ăn / bếp", ["phong an", "ban an", "nha bep", "bep"]),
    "WORKSPACE": ("phòng làm việc / góc đọc sách", ["phong lam viec", "goc lam viec", "doc sach", "van phong"]),
}

FURNITURE_DOMAIN_PHRASES: List[str] = [
    "noi that", "sofa", "so pha", "ghe", "ghe don", "ban", "ban tra", "ban an", "ban lam viec",
    "ban sofa", "ke", "tu", "ke tivi", "tu quan ao", "tu giay", "tu dau giuong",
    "giuong", "giuong ngu", "den", "den treo", "den tha", "den tran",
    "phong khach", "phong ngu", "phong an", "phong lam viec",
    "chung cu", "can ho", "nha o", "phong cach", "phoi mau", "kich thuoc",
    "bao hanh", "doi tra", "giao hang", "ghn", "vnpay", "kts",
    "kien truc", "go soi", "go oc cho", "boc da", "boc ni", "khuyen mai",
    "giam gia", "mau sac", "tone mau", "decor", "trang tri", "m2",
    "tai chinh", "ngan sach", "cua hang", "mua gi", "co gi", "so sanh",
    "japandi", "scandinavian", "industrial", "indochine", "minimalist",
    "modern", "morden", "vintage", "classic", "luxury", "bang sat", "khung sat", "khung go",
]

EXPLICIT_OUT_OF_SCOPE_PHRASES: List[str] = [
    "giay", "cao got", "sneaker", "dep", "mu bao hiem", "non bao hiem",
    "quan ao", "ao", "vay", "dam", "tui xach", "my pham", "son moi",
    "nuoc hoa", "dien thoai", "iphone", "android", "laptop", "macbook",
    "xe may", "o to", "xe hoi", "tra sua", "ca phe", "thoi tiet",
    "code", "lap trinh", "bong da", "phim", "ca nhac", "ve may bay",
    "du lich", "khach san", "nha hang", "mon an", "game", "thuoc",
    "bac si", "ngan hang", "vay tien", "chung khoan", "bitcoin",
]

ORDER_STATUS_SIGNALS: List[str] = [
    "tra cuu don hang", "tra cuu ma van don", "tra van don", "ma van don",
    "van don", "kiem tra don hang", "kiem tra van don", "don hang cua toi",
    "ma don", "don hang toi da dat", "trang thai don hang", "don hang den dau roi",
]

GREETING_PATTERNS = re.compile(
    r"(?:^|\b)(xin chao|chao ban|chao shop|chao cua hang|alo|hello|hi|hey)\b",
    re.IGNORECASE,
)
THANKS_PATTERNS = re.compile(r"\b(cam on|thank you|thanks|thank)\b", re.IGNORECASE)
SHOPPING_REQUEST_PATTERN = re.compile(
    r"\b(?:muon mua|muon xem|can mua|tim mua|dat mua|xem mau|mua)\s+(.+)$",
    re.IGNORECASE,
)

COMPLAINT_SIGNALS = [
    "te qua", "chan qua", "lua dao", "khong hai long", "khieu nai", "tuc gian",
    "kem chat luong", "bi hong", "bi loi", "giao sai", "cham tre", "giao tre",
    "khong nhu mong doi", "thai do kem", "that vong", "qua te", "rat te",
    "vo", "be", "tray xuoc", "rach",
]
HUMAN_AGENT_SIGNALS = [
    "gap nhan vien", "tu van vien", "nguoi that", "hotline", "lien he truc tiep",
    "noi chuyen voi nguoi", "chat voi nhan vien", "goi dien",
]
POLICY_SIGNALS = [
    "bao hanh", "doi tra", "van chuyen", "ghn", "vnpay", "thanh toan",
    "giao hang mat bao lau", "phi ship", "phi van chuyen", "hoan tien",
    "kiem tra hang", "cod",
]
STORE_INFO_SIGNALS = [
    "dia chi shop", "dia chi cua hang", "showroom", "gio mo cua",
    "cua hang o dau", "shop o dau", "so dien thoai shop",
]
NEGOTIATION_SIGNALS = [
    "bot gia", "giam gia duoc khong", "co giam gia khong", "mac qua",
    "re hon duoc khong", "co the giam gia", "thuong luong gia", "voucher", "ma giam gia",
]
PROFANITY_SIGNALS = ["dm", "dmm", "vcl", "vl", "cc", "clm", "disvl", "ngu", "dien"]


def _strip_accents(s: str) -> str:
    s = s.replace("đ", "d").replace("Đ", "D")
    nfkd = unicodedata.normalize("NFD", s)
    return "".join(c for c in nfkd if unicodedata.category(c) != "Mn")


def _norm(s: str) -> str:
    return _strip_accents((s or "").lower()).strip()


@lru_cache(maxsize=1024)
def _word_pattern(phrase: str) -> re.Pattern:
    return re.compile(r"(?<!\w)" + re.escape(phrase) + r"(?!\w)")


def _any_kw(text_norm: str, phrases: List[str]) -> bool:
    return any(_word_pattern(p).search(text_norm) is not None for p in phrases)


def _pick_variant(seed_text: str, variants: List[str]) -> str:
    if not variants:
        return ""
    digest = int(hashlib.md5(seed_text.encode("utf-8")).hexdigest(), 16)
    return variants[digest % len(variants)]


def _parse_budget(text_norm: str) -> Tuple[Optional[float], Optional[float], Optional[str]]:
    under_m = re.search(r"(?:duoi|toi da|<=|<)\s*(\d+(?:[.,]\d+)?)\s*(trieu|tr|m)\b", text_norm)
    if under_m:
        max_v = float(under_m.group(1).replace(",", ".")) * 1_000_000
        return None, max_v, f"dưới {int(max_v):,}đ"

    range_m = re.search(
        r"(?:tu\s*)?(\d+(?:[.,]\d+)?)\s*(?:-|den|toi|~)\s*(\d+(?:[.,]\d+)?)\s*(trieu|tr|m)\b",
        text_norm,
    )
    if range_m:
        low_v = float(range_m.group(1).replace(",", ".")) * 1_000_000
        high_v = float(range_m.group(2).replace(",", ".")) * 1_000_000
        if low_v > high_v:
            low_v, high_v = high_v, low_v
        return low_v, high_v, f"{int(low_v):,}đ – {int(high_v):,}đ"

    around_m = re.search(
        r"(?:tai chinh|ngan sach|co|khoang|tam|am)\s*(?:khoang|tam|am)?\s*(\d+(?:[.,]\d+)?)\s*(trieu|tr|m)\b",
        text_norm,
    )
    if around_m:
        amount = float(around_m.group(1).replace(",", ".")) * 1_000_000
        if re.search(r"\b(tai chinh|ngan sach|co)\b", text_norm):
            return None, amount, f"ngân sách {int(amount):,}đ"
        return amount * 0.75, amount * 1.15, f"tầm {int(amount):,}đ"

    plain_m = re.search(r"\b(\d+(?:[.,]\d+)?)\s*(trieu|tr)\b", text_norm)
    if plain_m:
        amount = float(plain_m.group(1).replace(",", ".")) * 1_000_000
        return None, amount, f"tài chính {int(amount):,}đ"

    if re.search(r"\b(re hon|thap hon|giam gia hon)\b", text_norm):
        return None, None, "rẻ hơn mức đã đề cập"

    return None, None, None


def _parse_area_m2(text_norm: str) -> Optional[float]:
    m = re.search(r"\b(\d{1,3}(?:[.,]\d+)?)\s*(?:m2|met vuong|m vuong)\b", text_norm)
    if m:
        val = float(m.group(1).replace(",", "."))
        if 2 <= val <= 1000:
            return val
    return None


def _is_non_furniture_shopping(msg_norm: str, has_furniture_kw: bool) -> bool:
    if has_furniture_kw:
        return False
    if _any_kw(msg_norm, EXPLICIT_OUT_OF_SCOPE_PHRASES):
        return True
    if SHOPPING_REQUEST_PATTERN.search(msg_norm) and not re.search(r"\b\d+\s*(trieu|tr|m|m2)\b", msg_norm):
        return True
    return False


def _detect_intent(msg_norm: str, has_furniture_kw: bool) -> str:
    word_count = len(msg_norm.split())
    if word_count == 0:
        return "OUT_OF_SCOPE"

    if _any_kw(msg_norm, ORDER_STATUS_SIGNALS):
        return "ORDER_STATUS"

    if _any_kw(msg_norm, PROFANITY_SIGNALS):
        return "PROFANITY"
    if GREETING_PATTERNS.search(msg_norm) and word_count <= 6:
        return "GREETING"
    if THANKS_PATTERNS.search(msg_norm) and word_count <= 8:
        return "THANKS"
    if _any_kw(msg_norm, COMPLAINT_SIGNALS):
        return "COMPLAINT"
    if _any_kw(msg_norm, HUMAN_AGENT_SIGNALS):
        return "HUMAN_AGENT"
    if _any_kw(msg_norm, STORE_INFO_SIGNALS):
        return "STORE_INFO"
    if _any_kw(msg_norm, NEGOTIATION_SIGNALS):
        return "NEGOTIATION"
    if _any_kw(msg_norm, POLICY_SIGNALS):
        return "POLICY"

    if has_furniture_kw:
        return "PRODUCT"

    if _is_non_furniture_shopping(msg_norm, has_furniture_kw):
        return "OUT_OF_SCOPE"

    return "PRODUCT"


def _extract_state(user_msg: str, history: List[Dict[str, Any]]) -> Dict[str, Any]:
    curr_n = _norm(user_msg)
    recent_user = [
        (h.get("text") or "").strip()
        for h in history[-6:]
        if h.get("sender") == "user" and (h.get("text") or "").strip()
    ]
    context_text = " | ".join(recent_user[-2:] + [user_msg])
    ctx_n = _norm(context_text)

    style = None
    for k, v in STYLE_ALIASES.items():
        if _word_pattern(k).search(curr_n):
            style = v
            break
    if not style and len(curr_n.split()) <= 6 and not _any_kw(curr_n, ["tat ca", "khac", "doi sang"]):
        for k, v in STYLE_ALIASES.items():
            if _word_pattern(k).search(ctx_n):
                style = v
                break

    ptype = None
    if _any_kw(curr_n, PRODUCT_TYPE_ALIASES["SINGLE_CHAIR"]):
        ptype = "SINGLE_CHAIR"
    elif _word_pattern("ghe").search(curr_n) and not _word_pattern("sofa").search(curr_n):
        ptype = "SEATING"
    elif _word_pattern("tu").search(curr_n) or _word_pattern("ke").search(curr_n):
        ptype = "CABINET"
    else:
        for t, kws in PRODUCT_TYPE_ALIASES.items():
            if t == "SINGLE_CHAIR":
                continue
            if _any_kw(curr_n, kws):
                ptype = t
                break
        if not ptype and len(curr_n.split()) <= 6:
            for t, kws in PRODUCT_TYPE_ALIASES.items():
                if t == "SINGLE_CHAIR":
                    continue
                if _any_kw(ctx_n, kws):
                    ptype = t
                    break

    material_key = None
    material_label = None
    for m_key, (m_label, m_kws) in MATERIAL_ALIASES.items():
        if _any_kw(curr_n, m_kws):
            material_key = m_key
            material_label = m_label
            break

    color_key = None
    color_label = None
    for c_key, (c_label, c_kws) in COLOR_ALIASES.items():
        if _any_kw(curr_n, c_kws):
            color_key = c_key
            color_label = c_label
            break

    room_key = None
    room_label = None
    for r_key, (r_label, r_kws) in ROOM_ALIASES.items():
        if _any_kw(curr_n, r_kws):
            room_key = r_key
            room_label = r_label
            break

    area_m2 = _parse_area_m2(curr_n)
    hot_west_sun = _any_kw(curr_n, ["huong tay", "nang chieu", "nang gat", "thieu sang", "toi"])
    has_pet_or_kid = _any_kw(curr_n, ["meo", "cho", "thu cung", "tre em", "tre nho", "em be"])
    small_room = (area_m2 is not None and area_m2 <= 16) or _any_kw(
        curr_n, ["phong nho", "nha nho", "chung cu nho", "hep", "chat"]
    )
    wants_color_advice = _any_kw(curr_n, ["phoi mau", "tone mau", "mau gi", "hop mau", "son tuong"])
    wants_combo = _any_kw(curr_n, ["combo", "bo", "ket hop", "bo tri", "sap xep", "decor"])
    wants_compare = _any_kw(curr_n, ["so sanh", "khac nhau", "nen chon", "hay la", "vs"])
    wants_cheapest = _any_kw(curr_n, ["re nhat", "thap nhat", "tiet kiem", "gia mem"])
    wants_premium = _any_kw(curr_n, ["cao cap", "dat nhat", "xin nhat", "sang nhat"])

    compared_styles: List[str] = []
    for k, v in STYLE_ALIASES.items():
        if _word_pattern(k).search(curr_n) and v not in compared_styles:
            compared_styles.append(v)

    min_p, max_p, budget_str = _parse_budget(curr_n)
    if min_p is None and max_p is None and budget_str == "rẻ hơn mức đã đề cập":
        any_price_m = list(re.finditer(r"(\d+(?:[.,]\d+)?)\s*(trieu|tr)\b", ctx_n))
        if any_price_m:
            last_price = float(any_price_m[-1].group(1).replace(",", ".")) * 1_000_000
            max_p = last_price * 0.8
            budget_str = f"rẻ hơn khoảng {int(max_p):,}đ"
        else:
            budget_str = None

    previously_suggested: List[str] = []
    for h in history[-4:]:
        if h.get("sender") != "user":
            txt = h.get("text") or ""
            for code_m in re.findall(r"\b[A-Za-z]{1,4}_[A-Za-z]{2,4}#\d+\b", txt):
                previously_suggested.append(code_m.lower())

    return {
        "style": style,
        "product_type": ptype,
        "material_key": material_key,
        "material_label": material_label,
        "color_key": color_key,
        "color_label": color_label,
        "room_key": room_key,
        "room_label": room_label,
        "area_m2": area_m2,
        "hot_west_sun": hot_west_sun,
        "min_price": min_p,
        "max_price": max_p,
        "budget": budget_str,
        "has_pet_or_kid": has_pet_or_kid,
        "small_room": small_room,
        "wants_color_advice": wants_color_advice,
        "wants_combo": wants_combo,
        "wants_compare": wants_compare,
        "compared_styles": compared_styles,
        "wants_cheapest": wants_cheapest,
        "wants_premium": wants_premium,
        "previously_suggested": previously_suggested,
    }


def _matches_product_type(item: Dict[str, Any], ptype: Optional[str]) -> bool:
    if not ptype:
        return True
    name_n = _norm(item.get("name") or "")
    cat_n = _norm(item.get("category") or "")
    desc_n = _norm(item.get("description") or "")
    haystack = f"{name_n} {cat_n} {desc_n}"
    if ptype == "SINGLE_CHAIR":
        return _any_kw(haystack, ["ghe don", "ghe thu gian don", "armchair", "ghe banh"])
    kws = PRODUCT_TYPE_ALIASES.get(ptype, [])
    return any(_any_kw(f"{name_n} {cat_n}", [w]) for w in kws)


def _material_affinity_bonus(item: Dict[str, Any], material_key: Optional[str]) -> int:
    if not material_key:
        return 0
    _, kws = MATERIAL_ALIASES[material_key]
    combined = _norm(f"{item.get('name') or ''} {item.get('description') or ''}")
    if _any_kw(combined, kws):
        return 14

    item_style = (item.get("style_tag") or item.get("category") or "").upper()
    preferred_styles = STYLE_MATERIAL_AFFINITY.get(material_key, [])
    if item_style in preferred_styles:
        return 8
    return 0


def _color_affinity_bonus(item: Dict[str, Any], color_key: Optional[str]) -> int:
    if not color_key:
        return 0
    _, kws = COLOR_ALIASES[color_key]
    combined = _norm(f"{item.get('name') or ''} {item.get('description') or ''}")
    return 10 if _any_kw(combined, kws) else 0


def _score_item(item: Dict[str, Any], st: Dict[str, Any], query_tokens: set) -> int:
    score = 0
    name_n = _norm(item.get("name") or "")
    desc_n = _norm(item.get("description") or "")
    cat_u = (item.get("category") or "").upper()
    style_u = (item.get("style_tag") or "").upper()
    price = float(item.get("price") or 0)
    stock = int(item.get("stock_quantity") or 0)
    combined_n = f"{name_n} {desc_n}"

    if st["style"]:
        target_style = st["style"].upper()
        if target_style in style_u or target_style in cat_u:
            score += 18
        elif _word_pattern(target_style.lower()).search(combined_n):
            score += 12
        else:
            score -= 10

    if st["product_type"]:
        if _matches_product_type(item, st["product_type"]):
            score += 16
        else:
            score -= 60

    score += _material_affinity_bonus(item, st.get("material_key"))
    score += _color_affinity_bonus(item, st.get("color_key"))

    if st["max_price"] is not None and price > 0:
        score += 10 if price <= st["max_price"] else -25

    if st["min_price"] is not None and price > 0:
        score += 6 if price >= st["min_price"] else -12

    if st["has_pet_or_kid"] and _any_kw(combined_n, ["da", "chong bam", "de lau"]):
        score += 6

    if st["small_room"] and _any_kw(combined_n, ["gon", "nho", "bang", "toi gian", "don"]):
        score += 5

    if st.get("previously_suggested"):
        if any(code in name_n for code in st["previously_suggested"]):
            score -= 4

    stop_words = {
        "toi", "muon", "xem", "tim", "can", "mua", "cho", "hoi", "ve",
        "loai", "mau", "nao", "thi", "sao", "the", "voi", "tai", "chinh",
        "trieu", "tr", "cua", "hang", "gi", "co", "tu", "van", "cac", "ban", "don", "bang", "khung",
    }
    meaningful_tokens = {t for t in query_tokens if len(t) > 1 and t not in stop_words}
    name_tokens = set(t for t in name_n.split() if len(t) > 1)
    score += len(meaningful_tokens & name_tokens) * 4

    if stock <= 0:
        score -= 15

    return score


def _get_category_overview(all_prods: List[Dict[str, Any]]) -> str:
    counts: Dict[str, int] = {"SOFA/GHẾ": 0, "BÀN": 0, "TỦ/KỆ": 0, "ĐÈN": 0, "GIƯỜNG": 0}
    for p in all_prods:
        n = _norm(f"{p.get('name') or ''} {p.get('category') or ''}")
        if _any_kw(n, ["sofa", "so pha", "ghe"]):
            counts["SOFA/GHẾ"] += 1
        elif _any_kw(n, ["ban"]):
            counts["BÀN"] += 1
        elif _any_kw(n, ["tu", "ke"]):
            counts["TỦ/KỆ"] += 1
        elif _any_kw(n, ["den"]):
            counts["ĐÈN"] += 1
        elif _any_kw(n, ["giuong"]):
            counts["GIƯỜNG"] += 1
    parts = [f"{k}: {v} mẫu" for k, v in counts.items() if v > 0]
    return ", ".join(parts) if parts else "Đang cập nhật danh mục"


def _build_follow_ups(intent: str, st: Dict[str, Any]) -> List[str]:
    if intent == "ORDER_STATUS":
        return [
            "Chính sách giao hàng GHN",
            "Gặp nhân viên hỗ trợ",
            "Xem danh mục nội thất",
        ]
    if intent == "OUT_OF_SCOPE":
        return [
            "Tìm sofa cho phòng khách",
            "Xem các mẫu tủ & kệ",
            "Tư vấn phối màu phòng khách",
        ]
    if st.get("wants_color_advice"):
        return [
            "Phối màu kiểu Japandi ấm áp",
            "Phối màu kiểu Scandinavian sáng",
            "Gợi ý sofa dễ phối màu nhất",
        ]
    if st.get("wants_compare"):
        return [
            "Xem các mẫu Japandi",
            "Xem các mẫu Scandinavian",
            "Tài chính 5 triệu mua gì?",
        ]
    if st.get("material_key"):
        return [
            "Xem phong cách Japandi (thiên về gỗ)",
            "Xem phong cách Industrial (thiên về sắt/da)",
            "Nhờ CSKH xác nhận chất liệu chi tiết",
        ]
    if st.get("product_type") == "SINGLE_CHAIR":
        return [
            "Xem các mẫu sofa hiện có",
            "Bàn trà phối cùng ghế đơn",
            "Tài chính 5 triệu mua gì?",
        ]
    if st.get("product_type") == "CABINET":
        return [
            "Phối tủ/kệ với sofa phòng khách",
            "Chọn đèn hợp tông gỗ",
            "Lọc tủ/kệ theo ngân sách",
        ]
    if st.get("max_price"):
        return [
            "Lọc thêm theo loại sofa/bàn/tủ",
            "Tư vấn phong cách Japandi",
            "Phối màu phòng khách",
        ]
    return [
        "Tài chính 5 triệu mua gì?",
        "Tư vấn phối màu phòng khách",
        "So sánh Japandi và Scandinavian",
        "Bố trí phòng khách nhỏ 15m2",
    ]


async def _call_gemini_text(prompt: str, timeout: float = GEMINI_TIMEOUT_SECONDS, retries: int = 1) -> Optional[str]:
    if not model:
        return None
    for _ in range(retries + 1):
        try:
            resp = await asyncio.wait_for(model.generate_content_async(prompt), timeout=timeout)
            raw = (getattr(resp, "text", None) or "").strip()
            if raw:
                return raw.replace("**", "")
        except Exception as e:
            logger.warning("Gemini call lỗi: %s", e)
            await asyncio.sleep(0.25)
    return None


def _build_material_transparency_note(st: Dict[str, Any]) -> str:
    m_key = st.get("material_key")
    m_lbl = st.get("material_label")
    c_lbl = st.get("color_label")

    if m_key == "WOOD":
        return (
            "Lưu ý nhỏ: hệ thống hiện phân loại sản phẩm theo dòng và phong cách thiết kế chứ chưa tách riêng bộ lọc vật liệu, "
            "nên mình ưu tiên các mẫu phong cách Japandi/Bắc Âu vốn đặc trưng với kết cấu gỗ tự nhiên. "
            "Bạn bấm xem ảnh chi tiết từng mẫu hoặc nhắn Live Chat CSKH để xác nhận loại gỗ cụ thể nhé."
        )
    if m_key == "IRON":
        return (
            "Lưu ý nhỏ: danh mục hiện chưa tách trường lọc vật liệu chi tiết, nên mình ưu tiên các thiết kế thiên về đường nét "
            "hiện đại / Industrial dễ dùng khung kim loại. Bạn xem trực tiếp hình ảnh chi tiết hoặc nhắn CSKH để kiểm tra chất liệu khung nhé."
        )
    if m_lbl or c_lbl:
        attr = m_lbl or c_lbl
        return (
            f"Lưu ý nhỏ: hệ thống hiện chưa lưu thông số {attr} thành bộ lọc riêng trong CSDL, "
            "nên mình đang gợi ý các mẫu cùng dòng và phong cách tương đồng nhất để bạn xem hình ảnh thực tế."
        )
    return ""


def _build_architect_insight(st: Dict[str, Any], candidates: List[Dict[str, Any]]) -> str:
    mat_note = _build_material_transparency_note(st)
    if st.get("wants_color_advice"):
        if st.get("style") == "JAPANDI":
            advice = (
                "Với phòng khách Japandi, bạn có thể phối nền trắng kem hoặc be nhạt với gỗ sồi sáng, "
                "sau đó thêm rèm hoặc gối tựa vải linen màu trung tính để tạo cảm giác nhẹ nhàng, tự nhiên. "
                "Đây là gợi ý phối nội thất, không phải xác nhận vật liệu của một sản phẩm cụ thể."
            )
            return f"{advice} {mat_note}".strip()
        if mat_note:
            return mat_note
        if st.get("hot_west_sun"):
            return (
                "Với phòng hướng Tây nhiều nắng chiều, bạn nên áp dụng quy tắc 60-30-10: "
                "60% tường trắng sứ hoặc ghi sáng để hạ nhiệt thị giác, 30% nội thất gỗ sồi/vải lanh trung tính, "
                "và 10% điểm nhấn xanh olive hoặc nâu đất."
            )
        return (
            "Công thức phối màu bền đẹp từ KTS: giữ nền tường trắng kem hoặc be nhạt, "
            "chọn sofa/bàn gỗ tông ấm làm trung tâm và thêm gối tựa hoặc đèn ánh vàng 3000K để tạo chiều sâu."
        )

    if mat_note:
        return mat_note

    if st.get("small_room"):
        area_note = f"diện tích {st['area_m2']:g}m2" if st.get("area_m2") else "không gian gọn"
        return (
            f"Với {area_note}, ưu tiên thiết kế chân cao thoáng gầm và đường nét thanh mảnh "
            "giúp ánh sáng lưu thông dưới sàn, tạo cảm giác căn phòng rộng thêm 15–20%."
        )

    if st.get("has_pet_or_kid"):
        return (
            "Nhà có trẻ nhỏ hoặc thú cưng nên ưu tiên bề mặt dễ vệ sinh, bo tròn góc cạnh "
            "và tránh vải dệt thưa dễ mắc móng."
        )

    if st.get("room_key") == "BEDROOM":
        return "Phòng ngủ nên giữ bảng màu dịu mắt, ánh sáng vàng ấm và hạn chế đồ quá cao sát đầu giường."

    if st.get("room_key") == "WORKSPACE":
        return "Góc làm việc nên đặt vuông góc nguồn sáng tự nhiên để tránh lóa mắt và giữ tư thế ngồi thoải mái."

    if st.get("product_type") == "CABINET":
        return "Khi bố trí tủ/kệ, bạn nên chừa khoảng hở tối thiểu 60–70cm phía trước để thao tác đóng mở thuận tiện."

    if st.get("product_type") == "LIGHT":
        return "Đèn thả bàn ăn hoặc phòng khách nên treo cách mặt bàn khoảng 75–85cm và dùng bóng ánh sáng vàng 3000K."

    if st.get("product_type") == "TABLE":
        return "Chiều dài bàn trà lý tưởng thường bằng 1/2 đến 2/3 chiều dài băng sofa để cân đối tỷ lệ."

    if candidates:
        return _pick_variant(
            str(st) + candidates[0]["name"],
            [
                "Bạn có thể kết hợp thêm bàn trà gỗ sáng hoặc đèn thả ánh vàng để tổng thể góc phòng hài hòa hơn.",
                "Các mẫu này đều dễ ăn nhập với tường sơn trắng kem hoặc sàn gỗ trung tính.",
            ],
        )
    return ""


def _smart_reply(
    intent: str,
    user_msg: str,
    st: Dict[str, Any],
    candidates: List[Dict[str, Any]],
    nearest_cheaper: Optional[Dict[str, Any]] = None,
    category_overview: str = "",
) -> str:
    if intent == "ORDER_STATUS":
        return (
            f"Để kiểm tra hành trình giao hàng (GHN), bạn gửi giúp mình mã đơn hàng tại đây "
            f"hoặc mở mục 'Đơn mua của tôi' trên thanh menu nhé. Trường hợp cần xử lý gấp, "
            f"bạn có thể gọi trực tiếp hotline {SUPPORT_HOTLINE}."
        )
    if intent == "OUT_OF_SCOPE":
        return _pick_variant(
            user_msg,
            [
                "Mình là KTS AI chuyên tư vấn nội thất của Furniture AI Store nên chưa hỗ trợ các mặt hàng ngoài lĩnh vực nhà ở. Nếu bạn cần chọn sofa, bàn trà, tủ/kệ, giường hay phối màu căn phòng, mình sẵn sàng gợi ý ngay!",
                "Rất tiếc cửa hàng mình chỉ kinh doanh đồ nội thất và trang trí không gian sống. Bạn đang muốn làm mới góc phòng nào hay tìm món nội thất cụ thể nào để mình tư vấn nhé?",
            ],
        )
    if intent == "GREETING":
        return _pick_variant(
            user_msg,
            [
                "Chào bạn! Mình là KTS AI của Furniture AI Store. Hôm nay bạn muốn tìm món nội thất cụ thể (sofa, ghế, bàn, tủ, đèn...) hay cần tư vấn phối màu & bố trí cho căn phòng?",
                "Xin chào! Rất vui được đồng hành cùng không gian sống của bạn. Hãy cho mình biết diện tích phòng, phong cách yêu thích hoặc ngân sách dự kiến để mình đề xuất phương án tối ưu nhé!",
            ],
        )
    if intent == "THANKS":
        return _pick_variant(
            user_msg,
            [
                "Rất vui vì gợi ý hữu ích cho bạn! Nếu cần phối thêm đồ đi kèm hoặc kiểm tra ngân sách, bạn cứ nhắn tiếp nhé.",
                "Không có gì ạ! Chúc bạn sớm hoàn thiện không gian sống ưng ý, cần hỗ trợ thêm cứ gọi mình bất cứ lúc nào.",
            ],
        )
    if intent == "HUMAN_AGENT":
        return (
            f"Mình đã ghi nhận yêu cầu kết nối chuyên viên tư vấn. Bạn có thể bấm nút 'Live Chat CSKH & Đổi Trả' "
            f"ở góc trái màn hình hoặc gọi hotline {SUPPORT_HOTLINE} để được hỗ trợ trực tiếp ngay."
        )
    if intent == "COMPLAINT":
        return (
            "Thành thật xin lỗi bạn vì trải nghiệm chưa trọn vẹn này. Bạn vui lòng để lại mã đơn hàng hoặc mô tả chi tiết "
            "vấn đề gặp phải, bộ phận CSKH sẽ ưu tiên kiểm tra và xử lý thỏa đáng cho bạn sớm nhất."
        )
    if intent == "POLICY":
        return (
            "Tại Furniture AI Store, đơn hàng hỗ trợ thanh toán trực tuyến qua VNPAY, vận chuyển toàn quốc qua GHN "
            "(cho phép kiểm tra ngoại quan khi nhận), đổi trả miễn phí trong 7 ngày nếu lỗi kỹ thuật và bảo hành kết cấu 12 tháng."
        )
    if intent == "STORE_INFO":
        return (
            f"Bạn có thể xem thông tin liên hệ và giờ mở cửa trực tiếp trên website hoặc gọi hotline {SUPPORT_HOTLINE}. "
            "Ngoài ra bạn cũng có thể tải ảnh phòng lên công cụ AI trên trang chủ để xem trước mẫu nội thất ngay tại nhà."
        )
    if intent == "NEGOTIATION":
        return (
            "Giá hiển thị trên website là mức giá niêm yết tốt nhất hiện tại của xưởng. "
            "Nếu bạn đang cân nhắc mua theo combo nhiều món cho phòng khách hoặc phòng ngủ, hãy cho mình biết danh sách món để mình gợi ý gói tối ưu chi phí nhất nhé."
        )
    if intent == "PROFANITY":
        return "Mình luôn sẵn sàng lắng nghe và hỗ trợ nếu bạn đang gặp vướng mắc về sản phẩm hoặc đơn hàng. Bạn chia sẻ cụ thể giúp mình nhé."

    if st.get("wants_compare") and len(st.get("compared_styles", [])) >= 2:
        s1, s2 = st["compared_styles"][0], st["compared_styles"][1]
        p1 = STYLE_PROFILES.get(s1, "nét thẩm mỹ riêng biệt")
        p2 = STYLE_PROFILES.get(s2, "nét thẩm mỹ riêng biệt")
        extra = ""
        if candidates:
            preview = ", ".join(f"{c['name']} ({int(float(c['price'] or 0)):,}đ)" for c in candidates[:3])
            extra = f" Hiện cửa hàng có sẵn các mẫu tiêu biểu như: {preview}."
        return (
            f"Điểm khác biệt cốt lõi giữa {s1.title()} và {s2.title()}: "
            f"{s1.title()} hướng tới {p1}; trong khi {s2.title()} nổi bật với {p2}.{extra} "
            "Bạn thích cảm giác ấm trầm tự nhiên hay sáng thoáng trẻ trung hơn để mình lọc mẫu sát gu?"
        )

    if st.get("wants_color_advice") and not st.get("product_type"):
        insight = _build_architect_insight(st, candidates)
        sample_str = ""
        if candidates:
            preview = ", ".join(f"{c['name']} ({int(float(c['price'] or 0)):,}đ)" for c in candidates[:3])
            sample_str = f" Bạn có thể tham khảo các mẫu dễ phối như: {preview}."
        return f"{insight}{sample_str} Căn phòng của bạn hiện đang sơn tường màu gì và rộng khoảng bao nhiêu m2?"

    if candidates:
        preview = ", ".join(f"{c['name']} ({int(float(c['price'] or 0)):,}đ)" for c in candidates[:4])
        bits: List[str] = []
        if st.get("product_type"):
            bits.append(TYPE_LABELS.get(st["product_type"], st["product_type"].lower()))
        if st.get("style"):
            bits.append(f"phong cách {st['style'].title()}")
        if st.get("budget"):
            bits.append(f"mức {st['budget']}")
        if st.get("room_label"):
            bits.append(f"cho {st['room_label']}")

        criteria_text = ", ".join(bits)
        lead = _pick_variant(
            user_msg + preview,
            [
                f"Các mẫu {criteria_text} hiện có trong cửa hàng gồm: "
                if criteria_text
                else "Trong danh mục hiện có của cửa hàng, bạn có thể cân nhắc các mẫu sau: ",
                f"Mình đã lọc ra các mẫu {criteria_text} phù hợp đang sẵn hàng: "
                if criteria_text
                else "Mình đã lọc ra các thiết kế tiêu biểu đang sẵn hàng cho bạn: ",
            ],
        )
        insight = _build_architect_insight(st, candidates)
        return f"{lead}{preview}. {insight}".strip()

    if st.get("product_type"):
        type_label = TYPE_LABELS.get(st["product_type"], st["product_type"].lower())
        overview_msg = f" Hiện danh mục cửa hàng đang có {category_overview}." if category_overview else ""
        return (
            f"Hiện tại kho mẫu của cửa hàng chưa cập nhật dòng {type_label}.{overview_msg} "
            "Bạn cho mình biết không gian phòng hoặc ngân sách dự kiến để mình gợi ý phương án thay thế phù hợp nhất nhé!"
        )

    if st.get("budget"):
        if nearest_cheaper:
            nc_price = int(float(nearest_cheaper.get("price") or 0))
            return (
                f"Trong khoảng {st['budget']} hiện chưa có mẫu nào khớp. "
                f"Sản phẩm có mức giá mềm nhất hiện tại là {nearest_cheaper['name']} ({nc_price:,}đ). "
                "Bạn có muốn tham khảo thử mẫu này hoặc cho mình biết món đồ ưu tiên nhất không?"
            )
        return (
            f"Hiện chưa có sản phẩm nào nằm trong mức {st['budget']}. "
            "Bạn thử mở rộng thêm khoảng ngân sách hoặc nêu tên món nội thất cần tìm để mình lọc lại nhé."
        )

    overview_msg = f" Danh mục hiện có của shop gồm: {category_overview}." if category_overview else ""
    return (
        f"Mình chưa tìm thấy sản phẩm khớp trực tiếp với mô tả vừa rồi.{overview_msg} "
        "Bạn có thể chia sẻ thêm về loại món (sofa, bàn, tủ/kệ, đèn...), phong cách yêu thích hoặc diện tích phòng để mình tư vấn sát nhất nhé."
    )


async def _get_columns(db: AsyncSession, table_name: str) -> Set[str]:
    res = await db.execute(
        text("""
            SELECT column_name
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = :tbl;
        """),
        {"tbl": table_name},
    )
    return {r[0] for r in res.fetchall()}


async def _table_exists(db: AsyncSession, table_name: str) -> bool:
    res = await db.execute(
        text("SELECT to_regclass(:tname);"),
        {"tname": f"public.{table_name}"},
    )
    return res.scalar() is not None


async def _fetch_published_products_3nf(db: AsyncSession) -> List[Dict[str, Any]]:
    """Truy vấn danh mục sản phẩm tương thích cả lược đồ phẳng lẫn CSDL chuẩn 3NF."""
    prod_cols = await _get_columns(db, "products")
    if not prod_cols:
        return []

    has_categories = await _table_exists(db, "categories")
    has_styles = await _table_exists(db, "styles")
    has_product_styles = await _table_exists(db, "product_styles")
    has_product_images = await _table_exists(db, "product_images")

    joins: List[str] = []

    if "category" in prod_cols:
        cat_expr = "COALESCE(p.category, '')"
    elif "category_id" in prod_cols and has_categories:
        cat_cols = await _get_columns(db, "categories")
        cat_name_col = "name" if "name" in cat_cols else ("code" if "code" in cat_cols else "id::text")
        joins.append("LEFT JOIN categories c ON p.category_id = c.id")
        cat_expr = f"COALESCE(c.{cat_name_col}, '')"
    else:
        cat_expr = "''"

    if "style_tag" in prod_cols:
        style_expr = "COALESCE(p.style_tag, '')"
    elif "style_id" in prod_cols and has_styles:
        style_cols = await _get_columns(db, "styles")
        s_code = "code" if "code" in style_cols else ("name" if "name" in style_cols else "id::text")
        s_name = "name" if "name" in style_cols else s_code
        joins.append("LEFT JOIN styles s ON p.style_id = s.id")
        style_expr = f"TRIM(CONCAT_WS(' ', s.{s_code}, s.{s_name}))"
    elif has_product_styles and has_styles:
        style_cols = await _get_columns(db, "styles")
        s_code = "code" if "code" in style_cols else ("name" if "name" in style_cols else "id::text")
        s_name = "name" if "name" in style_cols else s_code
        joins.append(f"""
            LEFT JOIN LATERAL (
                SELECT STRING_AGG(DISTINCT TRIM(CONCAT_WS(' ', s.{s_code}, s.{s_name})), ' ') AS style_label
                FROM product_styles ps
                JOIN styles s ON ps.style_id = s.id
                WHERE ps.product_id = p.id
            ) st_sub ON TRUE
        """)
        style_expr = "COALESCE(st_sub.style_label, '')"
    else:
        style_expr = "''"

    if has_product_images:
        img_cols = await _get_columns(db, "product_images")
        order_parts = ["product_id"]
        if "is_primary" in img_cols:
            order_parts.append("is_primary DESC")
        if "id" in img_cols:
            order_parts.append("id")
        joins.append(f"""
            LEFT JOIN (
                SELECT DISTINCT ON (product_id) product_id, image_url
                FROM product_images
                ORDER BY {', '.join(order_parts)}
            ) pi ON p.id = pi.product_id
        """)
        img_expr = "pi.image_url"
    else:
        img_expr = "p.image_url" if "image_url" in prod_cols else "NULL"

    if "price" in prod_cols and "cost_price" in prod_cols:
        price_expr = "COALESCE(NULLIF(p.price, 0), p.cost_price, 0)"
    elif "price" in prod_cols:
        price_expr = "COALESCE(p.price, 0)"
    else:
        price_expr = "0"

    stock_expr = "COALESCE(p.stock_quantity, 0)" if "stock_quantity" in prod_cols else "1"
    desc_expr = "COALESCE(p.description, '')" if "description" in prod_cols else "''"
    where_clause = "WHERE UPPER(COALESCE(p.status::text, 'PUBLISHED')) = 'PUBLISHED'" if "status" in prod_cols else ""
    order_clause = "ORDER BY p.created_at DESC NULLS LAST, p.name ASC" if "created_at" in prod_cols else "ORDER BY p.name ASC"

    sql_all = text(f"""
        SELECT
            p.id,
            p.name,
            {cat_expr} AS category,
            {style_expr} AS style_tag,
            {desc_expr} AS description,
            {stock_expr} AS stock_quantity,
            {price_expr} AS price,
            {img_expr} AS image_url
        FROM products p
        {' '.join(joins)}
        {where_clause}
        {order_clause}
        LIMIT 100;
    """)
    res = await db.execute(sql_all)
    return [dict(r) for r in res.mappings().all()]


# --------------------------------------------------------------------------
# 5. ENDPOINT CHÍNH (BẮT BUỘC ĐĂNG NHẬP)
# --------------------------------------------------------------------------

@router.post("/chat-kts")
async def chat_kts_assistant(
    payload: dict = Body(...),
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        user_msg = (payload.get("message") or "").strip()
        history = payload.get("history") or []

        if not user_msg:
            raise HTTPException(status_code=400, detail="Nội dung câu hỏi không được trống")

        msg_n = _norm(user_msg)
        has_furniture_kw = _any_kw(msg_n, FURNITURE_DOMAIN_PHRASES)
        intent = _detect_intent(msg_n, has_furniture_kw)

        if intent == "ORDER_STATUS":
            code_match = re.search(r"\b([A-Za-z]{1,6}[-_#]?\d{2,12}|\d{3,10})\b", user_msg)
            order_info = ""
            if code_match:
                code_val = code_match.group(1)
                try:
                    order_cols = await _get_columns(db, "orders")
                    track_col = next(
                        (c for c in ("tracking_code", "ghn_order_code", "waybill_code", "shipping_code") if c in order_cols),
                        None,
                    )
                    carrier_col = next(
                        (c for c in ("shipping_carrier", "shipping_provider", "carrier") if c in order_cols),
                        None,
                    )
                    track_select = f"o.{track_col} AS tracking_code" if track_col else "NULL AS tracking_code"
                    carrier_select = f"o.{carrier_col} AS shipping_carrier" if carrier_col else "'GHN' AS shipping_carrier"
                    track_filter = f"OR COALESCE(CAST(o.{track_col} AS TEXT), '') ILIKE :like_code" if track_col else ""

                    sql_order = text(f"""
                        SELECT o.id, o.status, {track_select}, {carrier_select}
                        FROM orders o
                        WHERE o.user_id = CAST(:uid AS UUID)
                          AND (
                              CAST(o.id AS TEXT) ILIKE :like_code
                              {track_filter}
                          )
                        LIMIT 1;
                    """)
                    o_res = await db.execute(
                        sql_order,
                        {"uid": current_user["id"], "like_code": f"%{code_val}%"},
                    )
                    row = o_res.mappings().first()
                    if row:
                        carrier = row.get("shipping_carrier") or "GHN"
                        tracking = row.get("tracking_code") or "Chưa cấp mã vận đơn"
                        status = row.get("status") or "Đang xử lý"
                        order_info = (
                            f"\nThông tin đơn #{row['id']}: trạng thái '{status}', "
                            f"đơn vị vận chuyển {carrier}, mã vận đơn: {tracking}."
                        )
                except Exception:
                    logger.debug("Không tra cứu được bảng orders")

            reply_text = _smart_reply("ORDER_STATUS", user_msg, {}, []) + order_info
            return {
                "success": True,
                "out_of_scope": False,
                "intent": "ORDER_STATUS",
                "reply": reply_text,
                "suggested_products": [],
                "follow_ups": _build_follow_ups("ORDER_STATUS", {}),
                "escalate_to_human": False,
            }

        no_catalog_intents = {
            "OUT_OF_SCOPE", "GREETING", "THANKS", "HUMAN_AGENT", "COMPLAINT",
            "POLICY", "STORE_INFO", "NEGOTIATION", "PROFANITY",
        }
        if intent in no_catalog_intents:
            st_empty = {"style": None, "budget": None}
            reply_text = _smart_reply(intent, user_msg, st_empty, [])
            return {
                "success": True,
                "out_of_scope": intent == "OUT_OF_SCOPE",
                "intent": intent,
                "reply": reply_text,
                "suggested_products": [],
                "follow_ups": _build_follow_ups(intent, st_empty),
                "escalate_to_human": intent in ("HUMAN_AGENT", "COMPLAINT"),
            }

        st = _extract_state(user_msg, history)
        query_tokens = set(msg_n.split())

        matched: List[Dict[str, Any]] = []
        nearest_cheaper: Optional[Dict[str, Any]] = None
        category_overview = ""

        try:
            all_prods = await _fetch_published_products_3nf(db)
            category_overview = _get_category_overview(all_prods)

            valid_priced = [p for p in all_prods if float(p.get("price") or 0) > 0]
            valid_priced.sort(key=lambda x: float(x.get("price") or 0))
            if valid_priced:
                nearest_cheaper = valid_priced[0]

            pool = all_prods

            if st["product_type"]:
                pool = [p for p in pool if _matches_product_type(p, st["product_type"])]

            if pool and st["max_price"] is not None and st["min_price"] is None:
                pool = [p for p in pool if 0 < float(p.get("price") or 0) <= st["max_price"]]

            if pool:
                if st.get("wants_cheapest"):
                    ranked = sorted(pool, key=lambda x: float(x.get("price") or 999_999_999))
                elif st.get("wants_premium"):
                    ranked = sorted(pool, key=lambda x: float(x.get("price") or 0), reverse=True)
                else:
                    ranked = sorted(pool, key=lambda x: _score_item(x, st, query_tokens), reverse=True)

                matched = [x for x in ranked if _score_item(x, st, query_tokens) > 0][:4]
                if not matched and not st["style"] and st["max_price"] is None:
                    matched = ranked[:4]
        except Exception:
            logger.exception("Lỗi truy vấn catalog sản phẩm")
            matched = []

        strict_empty = (
            (st.get("product_type") or st.get("max_price") is not None)
            and not matched
            and not st.get("wants_compare")
            and not st.get("wants_color_advice")
        )

        if strict_empty:
            reply_text = _smart_reply(
                "PRODUCT",
                user_msg,
                st,
                [],
                nearest_cheaper=nearest_cheaper,
                category_overview=category_overview,
            )
        else:
            history_lines = []
            for h in history[-6:]:
                role = "Khách hàng" if h.get("sender") == "user" else "KTS AI"
                content = (h.get("text") or "").strip()
                if content:
                    history_lines.append(f"{role}: {content}")
            history_str = "\n".join(history_lines)

            catalog_context = "\n".join(
                f"- {p['name']} | Loại/Phong cách: {p.get('category') or p.get('style_tag') or 'N/A'} | "
                f"Giá: {int(float(p.get('price') or 0)):,} VNĐ | Tồn kho: {int(p.get('stock_quantity') or 0)} | "
                f"Mô tả: {(p.get('description') or '')[:160]}"
                for p in matched
            ) or "Không có sản phẩm cụ thể khớp bộ lọc này."

            nearest_str = (
                f"{nearest_cheaper['name']} ({int(float(nearest_cheaper.get('price') or 0)):,} VNĐ)"
                if nearest_cheaper else "Không rõ"
            )

            material_prompt_note = (
                f"- Lưu ý dữ liệu hệ thống: CSDL hiện KHÔNG có cột vật liệu/màu sắc. Khách đang hỏi về "
                f"'{st['material_label'] or st['color_label']}'. Hãy giới thiệu các mẫu cùng loại sản phẩm tìm được bên dưới, "
                f"nói rõ hệ thống hiện phân loại theo phong cách thiết kế chứ chưa có bộ lọc vật liệu riêng, "
                f"và gợi ý khách xem hình ảnh chi tiết hoặc nhắn CSKH để xác nhận chất liệu."
                if (st.get("material_label") or st.get("color_label"))
                else ""
            )

            customer_display_name = current_user.get("full_name") or current_user.get("email") or "bạn"

            prompt = f"""
Bạn là Kiến Trúc Sư Nội Thất (KTS AI) của Furniture AI Store. Hãy trò chuyện tự nhiên, tinh tế với khách hàng {customer_display_name},
thay đổi cách mở đầu và cách diễn đạt linh hoạt theo từng câu hỏi (tuyệt đối không lặp lại câu mẫu cũ).

Phân tích yêu cầu hiện tại của khách:
- Phong cách quan tâm: {st['style'] or 'Chưa cố định'}
- Loại món: {TYPE_LABELS.get(st['product_type'], 'Chưa cố định') if st.get('product_type') else 'Chưa cố định'}
- Chất liệu / Màu sắc khách nhắc tới: {st['material_label'] or st['color_label'] or 'Không yêu cầu riêng'}
- Không gian phòng: {st['room_label'] or 'Chưa nêu'}
- Diện tích: {f"{st['area_m2']:g}m2" if st.get('area_m2') else 'Chưa nêu'}
- Ngân sách: {st['budget'] or 'Không giới hạn'}
- Tổng quan danh mục shop: {category_overview or 'Đang cập nhật'}
- Mẫu giá thấp nhất hiện có: {nearest_str}
{material_prompt_note}

Hội thoại gần đây:
{history_str}

Sản phẩm phù hợp từ CSDL:
{catalog_context}

Câu hỏi của khách: "{user_msg}"

Nguyên tắc trả lời:
1. Trả lời từ 60–140 từ, giọng điệu am hiểu thiết kế nội thất, gần gũi, không dùng dấu **.
2. Không bao giờ khẳng định shop "không có vật liệu X" nếu trong danh sách CSDL bên dưới vẫn có sản phẩm cùng loại; hãy giải thích trung thực rằng hệ thống phân loại theo phong cách chứ chưa lưu trường vật liệu chi tiết.
3. Chỉ nhắc đúng tên và giá các sản phẩm có trong danh sách CSDL ở trên, tuyệt đối không bịa sản phẩm ngoài danh sách.
""".strip()

            if (
                st.get("wants_color_advice")
                and st.get("style") == "JAPANDI"
                and not st.get("product_type")
            ):
                reply_text = _smart_reply(
                    "PRODUCT",
                    user_msg,
                    st,
                    matched,
                    nearest_cheaper=nearest_cheaper,
                    category_overview=category_overview,
                )
            else:
                reply_text = await _call_gemini_text(prompt)
                if not reply_text:
                    reply_text = _smart_reply(
                        "PRODUCT",
                        user_msg,
                        st,
                        matched,
                        nearest_cheaper=nearest_cheaper,
                        category_overview=category_overview,
                    )

        suggested_products = [
            {
                "id": str(p["id"]),
                "name": p["name"],
                "price": float(p.get("price") or 0),
                "category": p.get("category"),
                "style_tag": p.get("style_tag"),
                "image_url": p.get("image_url"),
                "in_stock": int(p.get("stock_quantity") or 0) > 0,
            }
            for p in matched
        ]

        return {
            "success": True,
            "out_of_scope": False,
            "intent": "PRODUCT",
            "reply": reply_text,
            "suggested_products": suggested_products,
            "follow_ups": _build_follow_ups("PRODUCT", st),
        }

    except HTTPException:
        raise
    except Exception:
        logger.exception("Lỗi không xác định trong chat_kts_assistant")
        return {
            "success": True,
            "out_of_scope": False,
            "intent": "ERROR",
            "reply": "Xin lỗi, hệ thống đang gặp sự cố tạm thời. Bạn thử gửi lại câu hỏi sau ít phút nhé.",
            "suggested_products": [],
            "follow_ups": ["Tài chính 5 triệu mua gì?", "Tư vấn phối màu phòng khách"],
        }