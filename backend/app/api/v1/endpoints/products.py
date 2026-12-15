import os
import re
import json
import uuid
import base64
import shutil
import mimetypes
import urllib.request
import numpy as np
import traceback
from typing import Any, Dict, List, Optional, Tuple
from fastapi import APIRouter, Body, Depends, HTTPException, UploadFile, File, Form, Query
from PIL import Image, UnidentifiedImageError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.core.database import get_db
from app.core.config import settings
from app.core.auth_guard import require_authenticated_user
from app.services.feature_extractor import extractor

router = APIRouter()

CATEGORY_LABELS = {
    "SOFA": "Sofa & Ghế Thư Giãn",
    "BAN": "Bàn Trà & Bàn Ăn",
    "GHE": "Ghế Đơn & Ghế Ăn",
    "TU": "Tủ & Kệ Trang Trí",
    "DEN": "Đèn Treo & Chiếu Sáng",
}

CATEGORY_SLUGS = {
    "SOFA": "sofa-ghe-thu-gian",
    "BAN": "ban-tra-ban-thap",
    "GHE": "ghe-don-ghe-an",
    "TU": "tu-ke-trang-tri",
    "DEN": "den-tran-den-tha",
}

STYLE_LABELS = {
    "SCANDINAVIAN": "Scandinavian (Bắc Âu)",
    "JAPANDI": "Japandi (Nhật - Bắc Âu)",
    "MINIMALIST": "Minimalist (Tối giản)",
    "MODERN": "Modern (Hiện đại)",
    "INDUSTRIAL": "Industrial (Công nghiệp)",
    "INDOCHINE": "Indochine (Đông Dương)",
    "LUXURY": "Luxury (Sang trọng)",
}

# ==============================================================================
# 1. MA TRẬN TƯƠNG ĐỒNG PHONG CÁCH NỘI THẤT (0.0 -> 1.0)
# ==============================================================================
STYLE_SIMILARITY_MATRIX: Dict[str, Dict[str, float]] = {
    "INDUSTRIAL": {
        "INDUSTRIAL": 1.00,
        "MODERN": 0.80,
        "MINIMALIST": 0.55,
        "LUXURY": 0.45,
        "INDOCHINE": 0.35,
        "SCANDINAVIAN": 0.20,
        "JAPANDI": 0.18,
    },
    "MODERN": {
        "MODERN": 1.00,
        "MINIMALIST": 0.84,
        "INDUSTRIAL": 0.80,
        "LUXURY": 0.75,
        "JAPANDI": 0.52,
        "SCANDINAVIAN": 0.48,
        "INDOCHINE": 0.35,
    },
    "MINIMALIST": {
        "MINIMALIST": 1.00,
        "MODERN": 0.84,
        "JAPANDI": 0.85,
        "SCANDINAVIAN": 0.82,
        "INDUSTRIAL": 0.55,
        "LUXURY": 0.48,
        "INDOCHINE": 0.28,
    },
    "JAPANDI": {
        "JAPANDI": 1.00,
        "SCANDINAVIAN": 0.88,
        "MINIMALIST": 0.85,
        "MODERN": 0.52,
        "INDOCHINE": 0.48,
        "LUXURY": 0.25,
        "INDUSTRIAL": 0.18,
    },
    "SCANDINAVIAN": {
        "SCANDINAVIAN": 1.00,
        "JAPANDI": 0.88,
        "MINIMALIST": 0.82,
        "MODERN": 0.48,
        "INDOCHINE": 0.35,
        "LUXURY": 0.25,
        "INDUSTRIAL": 0.20,
    },
    "LUXURY": {
        "LUXURY": 1.00,
        "MODERN": 0.75,
        "INDOCHINE": 0.55,
        "MINIMALIST": 0.48,
        "INDUSTRIAL": 0.45,
        "SCANDINAVIAN": 0.25,
        "JAPANDI": 0.25,
    },
    "INDOCHINE": {
        "INDOCHINE": 1.00,
        "LUXURY": 0.55,
        "JAPANDI": 0.48,
        "INDUSTRIAL": 0.35,
        "SCANDINAVIAN": 0.35,
        "MODERN": 0.35,
        "MINIMALIST": 0.28,
    },
}

STYLE_SEARCH_KEYWORDS: Dict[str, Tuple[str, ...]] = {
    "INDUSTRIAL": ("industrial", "công nghiệp", "da", "da bò", "leather", "sắt", "thép", "kim loại", "nâu", "đen", "loft"),
    "MODERN": ("modern", "morden", "hiện đại", "da", "nỉ", "kim loại", "kính", "xám", "trung tính"),
    "MINIMALIST": ("minimalist", "tối giản", "trơn", "gọn", "trắng", "be", "xám nhạt"),
    "JAPANDI": ("japandi", "gỗ sồi", "gỗ tần bì", "tự nhiên", "thấp", "mộc", "vải lanh", "linen"),
    "SCANDINAVIAN": ("scandinavian", "bắc âu", "gỗ sáng", "sồi", "vải bố", "trắng", "kem"),
    "LUXURY": ("luxury", "nhung", "velvet", "đá marble", "mạ vàng", "đồng", "sang trọng"),
    "INDOCHINE": ("indochine", "đông dương", "mây", "tre", "đan", "gỗ tối", "gỗ óc chó"),
}

MATERIAL_KEYWORD_EXPANSION: Dict[str, Tuple[str, ...]] = {
    "da": ("da", "da bò", "leather", "industrial", "nâu"),
    "kim loại": ("sắt", "thép", "kim loại", "metal", "industrial", "khung sắt"),
    "vải": ("vải", "nỉ", "bố", "linen", "fabric", "scandinavian", "minimalist"),
    "gỗ": ("gỗ", "sồi", "óc chó", "tần bì", "wood", "japandi", "scandinavian"),
    "nhung": ("nhung", "velvet", "luxury"),
    "đá": ("đá", "marble", "ceramic", "luxury"),
}

COLOR_KEYWORD_EXPANSION: Dict[str, Tuple[str, ...]] = {
    "nâu": ("nâu", "da bò", "cognac", "óc chó", "industrial", "gỗ"),
    "đen": ("đen", "sắt", "kim loại", "industrial", "tối"),
    "trắng": ("trắng", "kem", "sáng", "scandinavian", "minimalist"),
    "be": ("be", "kem", "vàng nhạt", "japandi", "minimalist", "morden", "modern"),
    "xám": ("xám", "ghi", "modern", "minimalist"),
    "xanh": ("xanh", "rêu", "japandi"),
}


def get_style_affinity(target_style: str, candidate_style: str) -> float:
    t = str(target_style or "").upper().strip()
    c = str(candidate_style or "").upper().strip()
    if not t or not c:
        return 0.45
    if t == c:
        return 1.00
    row = STYLE_SIMILARITY_MATRIX.get(t)
    if row and c in row:
        return row[c]
    rev_row = STYLE_SIMILARITY_MATRIX.get(c)
    if rev_row and t in rev_row:
        return rev_row[t]
    return 0.40


def compute_expected_style_affinity(
    primary_style: str,
    candidate_style: str,
    style_probs: Optional[Dict[str, float]] = None,
) -> float:
    c = str(candidate_style or "").upper().strip()
    if not c:
        return 0.45

    if not style_probs:
        return get_style_affinity(primary_style, c)

    weighted_sum = 0.0
    total_prob = 0.0
    for s_code, prob in style_probs.items():
        p = float(prob)
        if p <= 0.01:
            continue
        weighted_sum += p * get_style_affinity(s_code, c)
        total_prob += p

    if total_prob <= 0:
        return get_style_affinity(primary_style, c)

    expected = weighted_sum / total_prob
    if c == str(primary_style or "").upper().strip():
        expected = min(1.0, expected * 0.65 + 0.35)
    return round(expected, 4)


def describe_style_relation(affinity: float) -> str:
    if affinity >= 0.92:
        return "Khớp hoàn toàn phong cách"
    if affinity >= 0.72:
        return "Phong cách rất gần gũi"
    if affinity >= 0.50:
        return "Phong cách hài hòa"
    return "Phong cách khác biệt"


def compute_material_color_score(
    detected_style: str,
    item_style: str,
    analysis_materials: str,
    analysis_colors: List[str],
    product_name: str,
    product_desc: str,
) -> float:
    prod_text = f"{product_name} {product_desc} {item_style}".lower()
    if not prod_text.strip():
        return 0.35

    expanded_cues = set(STYLE_SEARCH_KEYWORDS.get(detected_style, ()))

    mat_lower = str(analysis_materials or "").lower()
    for key, synonyms in MATERIAL_KEYWORD_EXPANSION.items():
        if key in mat_lower:
            expanded_cues.update(synonyms)

    for col in analysis_colors or []:
        col_lower = str(col).lower()
        for key, synonyms in COLOR_KEYWORD_EXPANSION.items():
            if key in col_lower:
                expanded_cues.update(synonyms)

    if not expanded_cues:
        return 0.35

    hits = sum(1 for kw in expanded_cues if kw in prod_text)
    if hits == 0:
        return 0.20
    return min(1.0, 0.30 + hits * 0.18)


def compute_product_match_score(
    raw_cos_sim: float,
    detected_cat: str,
    detected_style: str,
    item_cat: str,
    item_style: str,
    stock_qty: int,
    style_probs: Optional[Dict[str, float]] = None,
    analysis_materials: str = "",
    analysis_colors: Optional[List[str]] = None,
    product_name: str = "",
    product_desc: str = "",
) -> Dict[str, Any]:
    clamped_cos = max(-1.0, min(1.0, float(raw_cos_sim)))
    visual_norm = (clamped_cos + 1.0) / 2.0

    style_affinity = compute_expected_style_affinity(detected_style, item_style, style_probs)
    mat_score = compute_material_color_score(
        detected_style=detected_style,
        item_style=item_style,
        analysis_materials=analysis_materials,
        analysis_colors=analysis_colors or [],
        product_name=product_name,
        product_desc=product_desc,
    )
    stock_score = 1.0 if stock_qty > 0 else 0.0

    composite = (
        0.32 * visual_norm
        + 0.43 * style_affinity
        + 0.20 * mat_score
        + 0.05 * stock_score
    )

    if style_affinity < 0.45:
        composite *= 0.82

    is_same_cat = item_cat == detected_cat
    is_same_style = item_style == detected_style

    display_pct = round(min(98.5, max(45.0, 44.0 + composite * 54.0)), 1)

    return {
        "composite_score": round(composite, 4),
        "display_pct": display_pct,
        "visual_norm": round(visual_norm, 4),
        "style_affinity": round(style_affinity, 2),
        "style_relation": describe_style_relation(style_affinity),
        "is_same_category": is_same_cat,
        "is_same_style": is_same_style,
    }


# ==============================================================================
# 2. CẤU HÌNH OPENCLIP (CHỦNG LOẠI + PHONG CÁCH + CHẤT LIỆU + MÀU SẮC)
# ==============================================================================
CLIP_CATEGORY_PROMPTS: Dict[str, List[str]] = {
    "SOFA": [
        "a photo of a multi-seat sofa couch in a living room",
        "a photo of a sectional L-shaped fabric or leather sofa",
        "a photo of a long cushioned couch loveseat",
    ],
    "GHE": [
        "a photo of a single dining chair with four legs",
        "a photo of a single accent armchair or lounge chair",
        "a photo of an office chair, wooden chair, or bar stool",
    ],
    "BAN": [
        "a photo of a wooden or marble dining table",
        "a photo of a living room coffee table or side table",
        "a photo of an office desk or console table",
    ],
    "TU": [
        "a photo of a wooden storage cabinet, sideboard, or wardrobe",
        "a photo of a bookshelf, display shelf, or TV stand console",
        "a photo of a chest of drawers or bedside nightstand cabinet",
    ],
    "DEN": [
        "a photo of a ceiling pendant lamp or chandelier light fixture",
        "a photo of a standing floor lamp or bedside table lamp",
        "a photo of a modern indoor lighting lamp",
    ],
}

CLIP_STYLE_PROMPTS: Dict[str, List[str]] = {
    "INDUSTRIAL": [
        "industrial loft style brown cognac leather sofa with exposed black metal iron frame",
        "vintage industrial furniture with dark steel tube frame and distressed leather cushions",
        "urban industrial living room furniture with black metal legs and dark wood",
    ],
    "MODERN": [
        "sleek contemporary modern fabric or smooth leather sofa with clean lines",
        "modern minimalist living room furniture in neutral beige or grey tones",
    ],
    "MINIMALIST": [
        "ultra simple clean geometric minimalist furniture with low profile and neutral colors",
        "plain minimalist sofa or table without decorative frames",
    ],
    "SCANDINAVIAN": [
        "scandinavian nordic light oak wood frame sofa with bright white or pastel fabric",
        "bright cozy nordic wooden furniture in white sunlit room",
    ],
    "JAPANDI": [
        "japandi japanese scandinavian low wooden platform furniture with natural linen",
        "zen minimalist natural light wood furniture",
    ],
    "INDOCHINE": [
        "indochine tropical colonial dark wood furniture with woven rattan cane backrest",
        "vietnamese traditional dark timber and rattan furniture",
    ],
    "LUXURY": [
        "luxury glamorous velvet sofa with gold brass legs and marble accents",
        "high-end opulent designer furniture with tufted velvet and gold metal",
    ],
}

CLIP_MATERIAL_PROMPTS: Dict[str, str] = {
    "Da bò cao cấp": "brown or black genuine leather upholstery sofa chair",
    "Khung sắt sơn tĩnh điện": "exposed black metal steel iron frame furniture",
    "Vải nỉ / bố mềm mại": "woven fabric linen cotton upholstered furniture",
    "Gỗ tự nhiên": "natural solid oak or walnut wood grain furniture",
    "Vải nhung sang trọng": "soft plush velvet upholstered furniture",
}

CLIP_COLOR_PROMPTS: Dict[str, str] = {
    "Nâu da bò": "warm cognac brown tan leather furniture color",
    "Đen": "matte black dark charcoal furniture color",
    "Trắng kem": "bright white ivory cream furniture color",
    "Be ấm": "warm beige sand oatmeal furniture color",
    "Xám trung tính": "cool grey slate silver furniture color",
    "Xanh rêu": "deep forest emerald olive green furniture color",
}

REF_CATEGORY_TO_SHOP = {
    "SOFA": "SOFA",
    "COUCH": "SOFA",
    "CHAIR": "GHE",
    "ARMCHAIR": "GHE",
    "STOOL": "GHE",
    "TABLE": "BAN",
    "DESK": "BAN",
    "CABINET": "TU",
    "SHELF": "TU",
    "BOOKSHELF": "TU",
    "WARDROBE": "TU",
    "LAMP": "DEN",
    "LIGHT": "DEN",
}

CATEGORY_KEYWORDS = {
    "SOFA": ("sofa", "salon", "băng dài", "ghế băng", "ghế văng", "sofa góc"),
    "BAN": ("bàn trà", "bàn ăn", "bàn làm việc", "bàn cafe", "bàn góc", "bàn console", "bàn học", "bàn "),
    "TU": ("tủ", "kệ", "tủ tivi", "tủ giày", "tủ đầu giường", "tủ quần áo", "kệ sách", "kệ trang trí"),
    "DEN": ("đèn", "đèn thả", "đèn cây", "đèn bàn", "đèn tường", "chiếu sáng"),
    "GHE": ("ghế đơn", "ghế ăn", "armchair", "ghế tựa", "ghế gỗ", "ghế bar", "ghế thư giãn", "đôn"),
}

_openclip_state: Dict[str, Any] = {
    "loaded": False,
    "model": None,
    "preprocess": None,
    "tokenizer": None,
    "cat_text_features": None,
    "style_text_features": None,
    "mat_text_features": None,
    "color_text_features": None,
    "device": "cpu",
}


def _encode_prompt_groups(model: Any, tokenizer: Any, prompt_map: Dict[str, Any], device: str) -> Dict[str, np.ndarray]:
    import torch

    out: Dict[str, np.ndarray] = {}
    with torch.no_grad():
        for code, prompts in prompt_map.items():
            p_list = prompts if isinstance(prompts, list) else [prompts]
            tokens = tokenizer(p_list).to(device)
            feats = model.encode_text(tokens)
            feats = feats / feats.norm(dim=-1, keepdim=True)
            mean_f = feats.mean(dim=0)
            mean_f = mean_f / mean_f.norm()
            out[code] = mean_f.cpu().numpy().astype(np.float32)
    return out


def _ensure_openclip_loaded() -> bool:
    if _openclip_state["loaded"]:
        return _openclip_state["model"] is not None

    try:
        import open_clip
        import torch

        device = "cuda" if torch.cuda.is_available() else "cpu"
        model, _, preprocess = open_clip.create_model_and_transforms(
            "ViT-B-32", pretrained="laion2b_s34b_b79k", device=device
        )
        tokenizer = open_clip.get_tokenizer("ViT-B-32")
        model.eval()

        _openclip_state.update(
            {
                "loaded": True,
                "model": model,
                "preprocess": preprocess,
                "tokenizer": tokenizer,
                "cat_text_features": _encode_prompt_groups(model, tokenizer, CLIP_CATEGORY_PROMPTS, device),
                "style_text_features": _encode_prompt_groups(model, tokenizer, CLIP_STYLE_PROMPTS, device),
                "mat_text_features": _encode_prompt_groups(model, tokenizer, CLIP_MATERIAL_PROMPTS, device),
                "color_text_features": _encode_prompt_groups(model, tokenizer, CLIP_COLOR_PROMPTS, device),
                "device": device,
            }
        )
        return True
    except Exception as exc:
        print(f"[OpenCLIP Load Warning]: {exc}")
        _openclip_state["loaded"] = True
        return False


def _extract_openclip_512(file_path: str) -> Optional[np.ndarray]:
    if not _ensure_openclip_loaded():
        return None
    try:
        import torch
        from PIL import Image, ImageOps

        with Image.open(file_path) as raw_img:
            img = ImageOps.exif_transpose(raw_img).convert("RGB")
            tensor = _openclip_state["preprocess"](img).unsqueeze(0).to(_openclip_state["device"])
            with torch.no_grad():
                feat = _openclip_state["model"].encode_image(tensor)
                feat = feat / feat.norm(dim=-1, keepdim=True)
            vec = feat.squeeze(0).cpu().numpy().astype(np.float32)
            norm = np.linalg.norm(vec)
            return (vec / norm) if norm > 0 else vec
    except Exception as exc:
        print(f"[OpenCLIP Image Extract Warning]: {exc}")
        return None


def _softmax_scores(raw_scores: Dict[str, float], scale: float = 35.0) -> Dict[str, float]:
    logits = np.array(list(raw_scores.values()), dtype=np.float32) * scale
    exp_l = np.exp(logits - np.max(logits))
    probs = exp_l / np.sum(exp_l)
    return dict(zip(raw_scores.keys(), [float(p) for p in probs]))


def _classify_with_openclip(clip_vec: Optional[np.ndarray]) -> Optional[Dict[str, Any]]:
    if clip_vec is None or clip_vec.size != 512 or not _ensure_openclip_loaded():
        return None

    cat_raw = {k: float(np.dot(clip_vec, v)) for k, v in _openclip_state["cat_text_features"].items()}
    cat_probs = _softmax_scores(cat_raw, scale=35.0)
    best_cat = max(cat_probs, key=cat_probs.get)

    style_raw = {k: float(np.dot(clip_vec, v)) for k, v in _openclip_state["style_text_features"].items()}
    style_probs = _softmax_scores(style_raw, scale=32.0)
    best_style = max(style_probs, key=style_probs.get)

    mat_raw = {k: float(np.dot(clip_vec, v)) for k, v in _openclip_state["mat_text_features"].items()}
    top_materials = [k for k, _ in sorted(mat_raw.items(), key=lambda x: x[1], reverse=True)[:2]]

    col_raw = {k: float(np.dot(clip_vec, v)) for k, v in _openclip_state["color_text_features"].items()}
    top_colors = [k for k, _ in sorted(col_raw.items(), key=lambda x: x[1], reverse=True)[:2]]

    confidence = int(min(97, max(74, round(70 + cat_probs[best_cat] * 28))))
    return {
        "category": best_cat,
        "style_tag": best_style,
        "confidence": confidence,
        "cat_probs": cat_probs,
        "style_probs": style_probs,
        "materials": ", ".join(top_materials),
        "colors": top_colors,
    }


def _normalize_shop_category(raw_cat: Optional[str], name: str = "", description: str = "") -> str:
    name_lower = str(name or "").lower().strip()
    if name_lower:
        for cat_code in ("SOFA", "BAN", "TU", "DEN", "GHE"):
            if any(kw in name_lower for kw in CATEGORY_KEYWORDS[cat_code]):
                return cat_code

    c = str(raw_cat or "").upper().strip()
    if c in CATEGORY_LABELS:
        return c
    if c in REF_CATEGORY_TO_SHOP:
        return REF_CATEGORY_TO_SHOP[c]

    desc_lower = str(description or "").lower()
    for cat_code in ("SOFA", "BAN", "TU", "DEN", "GHE"):
        if any(kw in desc_lower for kw in CATEGORY_KEYWORDS[cat_code]):
            return cat_code
    return ""


def _analyze_image_with_gemini(file_path: str) -> Optional[dict]:
    api_key = getattr(settings, "GEMINI_API_KEY", None) or os.getenv("GEMINI_API_KEY")
    if not api_key:
        return None

    try:
        with open(file_path, "rb") as f:
            img_b64 = base64.b64encode(f.read()).decode("utf-8")

        mime_type, _ = mimetypes.guess_type(file_path)
        if not mime_type or not mime_type.startswith("image/"):
            mime_type = "image/jpeg"

        prompt = """
        Bạn là chuyên gia kiến trúc nội thất AI. Hãy phân tích bức ảnh nội thất này và trả về DUY NHẤT một đối tượng JSON hợp lệ theo đúng cấu trúc sau:
        {
          "category": "Chọn 1 mã phù hợp nhất trong: SOFA, BAN, GHE, TU, DEN (SOFA = ghế sofa băng dài/sofa góc nhiều chỗ; GHE = ghế đơn/ghế ăn/armchair 1 chỗ ngồi; BAN = các loại bàn; TU = tủ/kệ; DEN = đèn)",
          "style_tag": "Chọn 1 mã phong cách phù hợp nhất trong: SCANDINAVIAN, JAPANDI, MINIMALIST, MODERN, INDUSTRIAL, INDOCHINE, LUXURY (Lưu ý: sofa da nâu/đen kết hợp khung sắt/kim loại lộ thiên thuộc INDUSTRIAL)",
          "confidence": 94,
          "materials": "Mô tả ngắn gọn chất liệu chính (VD: Da bò nâu, khung sắt đen)",
          "colors": ["Màu chủ đạo 1", "Màu chủ đạo 2"],
          "reasoning": "Giải thích ngắn gọn 1-2 câu bằng tiếng Việt vì sao xác định là loại nội thất và phong cách này."
        }
        """

        payload = {
            "contents": [
                {
                    "parts": [
                        {"text": prompt},
                        {
                            "inline_data": {
                                "mime_type": mime_type,
                                "data": img_b64,
                            }
                        },
                    ]
                }
            ],
            "generationConfig": {
                "temperature": 0.1,
                "maxOutputTokens": 400,
                "responseMimeType": "application/json",
            },
        }

        url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key}"
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=12) as resp:
            result_data = json.loads(resp.read().decode("utf-8"))

        raw_text = (
            result_data.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("text", "")
            .strip()
        )
        raw_text = re.sub(r"^```(?:json)?|```$", "", raw_text, flags=re.MULTILINE).strip()
        parsed = json.loads(raw_text)

        raw_cat = str(parsed.get("category", "")).upper().strip()
        cat = _normalize_shop_category(raw_cat)
        if cat not in CATEGORY_LABELS:
            return None

        style = str(parsed.get("style_tag", "MINIMALIST")).upper().strip()
        if style not in STYLE_LABELS:
            style = "MINIMALIST"

        return {
            "category": cat,
            "category_name": CATEGORY_LABELS[cat],
            "style_tag": style,
            "style_name": STYLE_LABELS[style],
            "confidence": min(99, max(70, int(parsed.get("confidence", 92)))),
            "materials": str(parsed.get("materials") or "Gỗ tự nhiên & vải cao cấp"),
            "colors": parsed.get("colors") if isinstance(parsed.get("colors"), list) else ["Trung tính", "Gỗ ấm"],
            "reasoning": str(
                parsed.get("reasoning")
                or f"Nhận diện hình khối đặc trưng của {CATEGORY_LABELS[cat]} theo ngôn ngữ thiết kế {STYLE_LABELS[style]}."
            ),
            "engine": "Gemini Vision AI + Style Affinity Matrix",
        }
    except Exception as e:
        print(f"[Gemini Vision Fallback Triggered]: {e}")
        return None


async def _query_visual_training_references(
    db: AsyncSession, clip_vec: Optional[np.ndarray], top_k: int = 8
) -> List[Dict[str, Any]]:
    if clip_vec is None or clip_vec.size != 512:
        return []

    vec_str = "[" + ",".join(f"{x:.6f}" for x in clip_vec.tolist()) + "]"
    try:
        sql = text(
            """
            SELECT
                id,
                name,
                category,
                style_tag,
                (1 - (embedding <=> CAST(:qvec AS vector))) AS similarity
            FROM visual_training_embeddings
            ORDER BY embedding <=> CAST(:qvec AS vector) ASC
            LIMIT :top_k;
            """
        )
        res = await db.execute(sql, {"qvec": vec_str, "top_k": top_k})
        return [dict(r) for r in res.mappings().all()]
    except Exception as exc:
        print(f"[Visual Reference Query Warning]: {exc}")
        return []


def _build_clip_and_knn_analysis(
    clip_vec: Optional[np.ndarray],
    store_candidates: List[Dict[str, Any]],
    ref_candidates: List[Dict[str, Any]],
) -> dict:
    clip_info = _classify_with_openclip(clip_vec)
    store_count = len(store_candidates)
    if clip_info is not None:
        best_cat = clip_info["category"]
        best_style = clip_info["style_tag"]
        confidence = clip_info["confidence"]
        style_probs = clip_info["style_probs"]

        top_ref_sim = float(ref_candidates[0]["similarity"]) if ref_candidates else 0.0
        if top_ref_sim > 0.72:
            confidence = min(98, confidence + 2)

        related_styles = sorted(
            [(k, v) for k, v in STYLE_SIMILARITY_MATRIX.get(best_style, {}).items() if k != best_style],
            key=lambda x: x[1],
            reverse=True,
        )[:2]
        related_str = ", ".join(f"{STYLE_LABELS[k]} ({int(v * 100)}%)" for k, v in related_styles)

        return {
            "category": best_cat,
            "category_name": CATEGORY_LABELS[best_cat],
            "style_tag": best_style,
            "style_name": STYLE_LABELS[best_style],
            "confidence": confidence,
            "materials": clip_info["materials"],
            "colors": clip_info["colors"],
            "reasoning": (
                f"Đối chiếu 2.000 mẫu OpenCLIP và {store_count} sản phẩm trong kho: xác định là "
                f"{CATEGORY_LABELS[best_cat]} phong cách {STYLE_LABELS[best_style]} "
                f"(ưu tiên tương đồng gần với {related_str})."
            ),
            "engine": "OpenCLIP ViT-B-32 + Multi-Attribute Style Matrix",
            "category_probabilities": {k: round(v * 100, 1) for k, v in clip_info["cat_probs"].items()},
            "_style_probs": style_probs,
        }

    cat_scores: Dict[str, float] = {}
    style_scores: Dict[str, float] = {}
    for idx, item in enumerate(store_candidates[:5]):
        sim = max(0.05, float(item.get("raw_similarity") or 0.0))
        weight = sim * (1.0 / (idx + 1))
        c = _normalize_shop_category(item.get("category"), item.get("name", ""), item.get("description", ""))
        s = str(item.get("style_tag") or "").upper().strip()
        if c in CATEGORY_LABELS:
            cat_scores[c] = cat_scores.get(c, 0.0) + weight
        if s in STYLE_LABELS:
            style_scores[s] = style_scores.get(s, 0.0) + weight

    best_cat = max(cat_scores, key=cat_scores.get) if cat_scores else "BAN"
    best_style = max(style_scores, key=style_scores.get) if style_scores else "MINIMALIST"

    return {
        "category": best_cat,
        "category_name": CATEGORY_LABELS[best_cat],
        "style_tag": best_style,
        "style_name": STYLE_LABELS[best_style],
        "confidence": 78,
        "materials": "Phân tích đặc trưng hình học vector",
        "colors": ["Tông tự nhiên", "Trung tính"],
        "reasoning": f"Đối chiếu {store_count} sản phẩm trong kho gợi ý nhóm {CATEGORY_LABELS[best_cat]} ({STYLE_LABELS[best_style]}).",
        "engine": "Store Vector KNN + Style Matrix",
    }


# --- API CÔNG KHAI: LẤY DANH SÁCH SẢN PHẨM ---
@router.get("")
@router.get("/")
async def get_products(
    category: Optional[str] = Query(None),
    keyword: Optional[str] = Query(None),
    min_price: Optional[float] = Query(None),
    max_price: Optional[float] = Query(None),
    style_tag: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    try:
        conditions = ["p.status = 'PUBLISHED'"]
        params: Dict[str, Any] = {}

        if category and category != "ALL":
            normalized_category = category.strip().upper()
            category_slug = CATEGORY_SLUGS.get(normalized_category)
            conditions.append("""
                (
                    UPPER(COALESCE(c.slug, '')) = :category_slug
                    OR UPPER(COALESCE(c.name, '')) = :category
                    OR c.name ILIKE :category_label
                    OR UPPER(p.style_tag) = :category
                )
            """)
            params.update({
                "category_slug": category_slug.upper() if category_slug else normalized_category,
                "category": normalized_category,
                "category_label": f"%{category.strip()}%",
            })

        if keyword:
            conditions.append("(UPPER(p.name) LIKE :kw OR UPPER(p.description) LIKE :kw)")
            params["kw"] = f"%{keyword.upper()}%"

        if style_tag and style_tag != "ALL":
            conditions.append("UPPER(p.style_tag) = :style")
            params["style"] = style_tag.upper()

        if min_price is not None:
            conditions.append("p.price >= :min_price")
            params["min_price"] = min_price

        if max_price is not None:
            conditions.append("p.price <= :max_price")
            params["max_price"] = max_price

        where_clause = " AND ".join(conditions)

        sql = text(
            f"""
            SELECT 
                p.id, p.name, COALESCE(UPPER(c.slug), c.name, '') AS category, p.style_tag, p.description, 
                COALESCE(NULLIF(p.price, 0), NULLIF(p.cost_price, 0), 9500000) AS price,
                COALESCE(NULLIF(p.cost_price, 0), 6500000) AS cost_price,
                COALESCE(p.stock_quantity, 10) AS stock_quantity,
                COALESCE(p.weight, 3000) AS weight,
                pi.image_url
            FROM products p
            LEFT JOIN categories c ON p.category_id = c.id
            LEFT JOIN (
                SELECT DISTINCT ON (product_id) product_id, image_url 
                FROM product_images 
                ORDER BY product_id, is_primary DESC, id
            ) pi ON p.id = pi.product_id
            WHERE {where_clause}
            ORDER BY p.created_at DESC;
            """
        )

        res = await db.execute(sql, params)
        raw_products = res.mappings().all()

        products = []
        for row in raw_products:
            item = dict(row)
            item["id"] = str(item["id"])
            item["price"] = float(item["price"])
            item["cost_price"] = float(item["cost_price"])
            item["weight"] = int(item.get("weight") or 3000)
            products.append(item)

        return {"success": True, "data": products}
    except Exception as e:
        print(f"[Error Get Products]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi tải danh sách sản phẩm: {str(e)}")


# --- API KHÓA KHÁCH VÃNG LAI: TÌM KIẾM HÌNH ẢNH BẰNG AI ---
@router.post("/search-by-image")
async def search_by_image(
    file: UploadFile = File(...),
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db),
):
    file_path = None
    try:
        ext = os.path.splitext(file.filename or "")[1].lower()
        supported_formats = {
            ".jpg": "JPEG",
            ".jpeg": "JPEG",
            ".png": "PNG",
            ".webp": "WEBP",
        }
        expected_format = supported_formats.get(ext)
        if not expected_format:
            raise HTTPException(
                status_code=400,
                detail="Chỉ chấp nhận tệp ảnh JPEG, PNG hoặc WebP.",
            )

        try:
            image = Image.open(file.file)
            if image.format != expected_format:
                raise HTTPException(
                    status_code=400,
                    detail="Định dạng nội dung ảnh không khớp với phần mở rộng tệp.",
                )
            image.verify()
            file.file.seek(0)
        except (UnidentifiedImageError, OSError, ValueError):
            raise HTTPException(status_code=400, detail="Tệp tải lên không phải ảnh hợp lệ.")

        temp_dir = "static/temp"
        os.makedirs(temp_dir, exist_ok=True)
        file_path = os.path.join(temp_dir, f"search_{uuid.uuid4().hex[:8]}{ext}")

        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        raw_vector = extractor.extract(file_path)
        vec_np = np.array(raw_vector, dtype=np.float32)
        norm = np.linalg.norm(vec_np)
        if norm > 0:
            vec_np = vec_np / norm
        vector_str = "[" + ",".join(map(str, vec_np.tolist())) + "]"

        clip_vec = _extract_openclip_512(file_path)

        sql = text(
            """
            SELECT DISTINCT ON (p.id)
                p.id,
                p.name,
                COALESCE(UPPER(c.slug), c.name, '') AS category,
                p.style_tag,
                p.description,
                COALESCE(NULLIF(p.price, 0), NULLIF(p.cost_price, 0), 12500000) AS price,
                COALESCE(NULLIF(p.cost_price, 0), 8500000) AS cost_price,
                COALESCE(p.stock_quantity, 10) AS stock_quantity,
                COALESCE(p.weight, 3000) AS weight,
                pi.image_url,
                (1 - (pi.image_vector <=> CAST(:query_vector AS vector))) AS raw_similarity
            FROM products p
            LEFT JOIN categories c ON p.category_id = c.id
            JOIN product_images pi ON pi.product_id = p.id
            WHERE p.status = 'PUBLISHED' AND pi.image_vector IS NOT NULL
            ORDER BY p.id, (pi.image_vector <=> CAST(:query_vector AS vector)) ASC;
            """
        )

        res = await db.execute(sql, {"query_vector": vector_str})
        candidates = [dict(row) for row in res.mappings().all()]
        candidates.sort(key=lambda x: float(x.get("raw_similarity") or 0.0), reverse=True)

        ref_candidates = await _query_visual_training_references(db, clip_vec, top_k=8)

        analysis = _analyze_image_with_gemini(file_path)
        clip_analysis = _build_clip_and_knn_analysis(clip_vec, candidates, ref_candidates)
        if not analysis:
            analysis = clip_analysis

        style_probs = clip_analysis.get("_style_probs")
        analysis.pop("_style_probs", None)
        clip_analysis.pop("_style_probs", None)

        analysis["store_products_checked"] = len(candidates)
        if ref_candidates:
            analysis["reference_top_similarity"] = round(float(ref_candidates[0]["similarity"]), 4)
            analysis["reference_samples_checked"] = len(ref_candidates)

        detected_cat = analysis["category"]
        detected_style = analysis["style_tag"]
        analysis_materials = str(analysis.get("materials") or "")
        analysis_colors = analysis.get("colors") if isinstance(analysis.get("colors"), list) else []

        exact_matches: List[Dict[str, Any]] = []
        complementary_items: List[Dict[str, Any]] = []

        for r in candidates:
            item_cat = _normalize_shop_category(
                r.get("category"), r.get("name", ""), r.get("description", "")
            )
            item_style = str(r.get("style_tag") or "").upper().strip()
            stock_qty = int(r.get("stock_quantity") or 0)

            match_info = compute_product_match_score(
                raw_cos_sim=float(r.get("raw_similarity") or 0.0),
                detected_cat=detected_cat,
                detected_style=detected_style,
                item_cat=item_cat,
                item_style=item_style,
                stock_qty=stock_qty,
                style_probs=style_probs,
                analysis_materials=analysis_materials,
                analysis_colors=analysis_colors,
                product_name=str(r.get("name") or ""),
                product_desc=str(r.get("description") or ""),
            )

            r["id"] = str(r["id"])
            r["price"] = float(r["price"])
            r["cost_price"] = float(r.get("cost_price") or 0)
            r["weight"] = int(r.get("weight") or 3000)
            r["is_same_category"] = match_info["is_same_category"]
            r["is_same_style"] = match_info["is_same_style"]
            r["style_affinity"] = match_info["style_affinity"]
            r["style_relation"] = match_info["style_relation"]
            r["_composite_score"] = match_info["composite_score"]
            r["_display_pct"] = match_info["display_pct"]

            if match_info["is_same_category"]:
                exact_matches.append(r)
            elif match_info["style_affinity"] >= 0.70:
                complementary_items.append(r)

        exact_matches.sort(key=lambda x: x["_composite_score"], reverse=True)
        complementary_items.sort(key=lambda x: x["_composite_score"], reverse=True)

        if not exact_matches:
            analysis["catalog_notice"] = (
                f"Cửa hàng hiện chưa có mẫu thuộc nhóm {CATEGORY_LABELS[detected_cat]}. "
                f"Bạn có thể tham khảo các sản phẩm phong cách {STYLE_LABELS[detected_style]} hoặc phong cách tương đồng bên dưới."
            )

        formatted_primary = []
        for idx, item in enumerate(exact_matches[:12]):
            final_pct = round(max(45.0, float(item["_display_pct"]) - idx * 0.6), 1)
            item["similarity"] = final_pct
            item.pop("_composite_score", None)
            item.pop("_display_pct", None)
            item.pop("raw_similarity", None)
            formatted_primary.append(item)

        formatted_complementary = []
        for idx, item in enumerate(complementary_items[:4]):
            item["similarity"] = round(max(45.0, float(item["_display_pct"]) * 0.92 - idx * 1.0), 1)
            item.pop("_composite_score", None)
            item.pop("_display_pct", None)
            item.pop("raw_similarity", None)
            formatted_complementary.append(item)

        return {
            "success": True,
            "analysis": analysis,
            "data": formatted_primary,
            "complementary": formatted_complementary,
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"[Error AI Image Search]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi tìm kiếm bằng AI: {str(e)}")
    finally:
        if file_path and os.path.exists(file_path):
            os.remove(file_path)


# --- API CÔNG KHAI: CHI TIẾT SẢN PHẨM ---
@router.get("/{product_id}")
async def get_product_detail(product_id: str, db: AsyncSession = Depends(get_db)):
    if not product_id or product_id == "undefined":
        raise HTTPException(status_code=404, detail="ID sản phẩm không hợp lệ")

    try:
        uuid_obj = uuid.UUID(product_id)
        sql_prod = text(
            """
            SELECT p.id, p.name, COALESCE(UPPER(c.slug), c.name, '') AS category, p.style_tag, p.description, 
                   COALESCE(NULLIF(p.price, 0), NULLIF(p.cost_price, 0), 9500000) AS price, 
                   COALESCE(NULLIF(p.cost_price, 0), 6500000) AS cost_price, 
                   COALESCE(p.stock_quantity, 10) AS stock_quantity,
                   COALESCE(p.weight, 3000) AS weight,
                   COALESCE(AVG(pr.rating), 5.0) AS avg_rating,
                   COUNT(pr.id) AS review_count
            FROM products p
            LEFT JOIN categories c ON p.category_id = c.id
            LEFT JOIN product_reviews pr ON p.id = pr.product_id
            WHERE p.id = CAST(:id AS UUID)
            GROUP BY p.id, c.slug, c.name;
            """
        )
        res_prod = await db.execute(sql_prod, {"id": str(uuid_obj)})
        product = res_prod.mappings().first()

        if not product:
            raise HTTPException(status_code=404, detail="Không tìm thấy sản phẩm")

        sql_imgs = text("SELECT image_url, is_primary FROM product_images WHERE product_id = CAST(:id AS UUID);")
        res_imgs = await db.execute(sql_imgs, {"id": str(uuid_obj)})
        images = [dict(row) for row in res_imgs.mappings().all()]

        prod_dict = dict(product)
        prod_dict["id"] = str(prod_dict["id"])
        prod_dict["price"] = float(prod_dict["price"])
        prod_dict["cost_price"] = float(prod_dict["cost_price"])
        prod_dict["weight"] = int(prod_dict.get("weight") or 3000)
        prod_dict["avg_rating"] = round(float(prod_dict["avg_rating"]), 1)
        prod_dict["review_count"] = int(prod_dict["review_count"])
        prod_dict["images"] = images
        prod_dict["primary_image"] = images[0]["image_url"] if images else None

        return {"success": True, "data": prod_dict}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi chi tiết sản phẩm: {str(e)}")


# --- API CÔNG KHAI: SẢN PHẨM TƯƠNG TỰ ---
@router.get("/{product_id}/related")
async def get_related_products(product_id: str, db: AsyncSession = Depends(get_db)):
    try:
        uuid_obj = uuid.UUID(product_id)
        sql_cat = text("""
            SELECT COALESCE(UPPER(c.slug), c.name, '') AS category, p.style_tag 
            FROM products p 
            LEFT JOIN categories c ON p.category_id = c.id 
            WHERE p.id = CAST(:id AS UUID);
        """)
        res_cat = await db.execute(sql_cat, {"id": str(uuid_obj)})
        current_p = res_cat.mappings().first()

        cat = (current_p["category"] or "") if current_p else ""
        style = (current_p["style_tag"] or "") if current_p else ""

        sql_related = text(
            """
            SELECT p.id, p.name, COALESCE(UPPER(c.slug), c.name, '') AS category, p.style_tag,
                   COALESCE(NULLIF(p.price, 0), NULLIF(p.cost_price, 0), 9500000) AS price,
                   COALESCE(p.stock_quantity, 10) AS stock_quantity,
                   pi.image_url,
                   CASE
                     WHEN UPPER(COALESCE(c.slug, c.name, '')) = UPPER(:cat)
                          AND UPPER(COALESCE(p.style_tag, '')) = UPPER(:style) THEN 3
                     WHEN UPPER(COALESCE(c.slug, c.name, '')) = UPPER(:cat) THEN 2
                     WHEN UPPER(COALESCE(p.style_tag, '')) = UPPER(:style) THEN 1
                     ELSE 0
                   END AS match_rank
            FROM products p
            LEFT JOIN categories c ON p.category_id = c.id
            LEFT JOIN (
                SELECT DISTINCT ON (product_id) product_id, image_url
                FROM product_images ORDER BY product_id, is_primary DESC, id
            ) pi ON p.id = pi.product_id
            WHERE p.status = 'PUBLISHED'
              AND p.id != CAST(:id AS UUID)
              AND (
                UPPER(COALESCE(c.slug, c.name, '')) = UPPER(:cat)
                OR UPPER(COALESCE(p.style_tag, '')) = UPPER(:style)
              )
            ORDER BY match_rank DESC, p.created_at DESC
            LIMIT 4;
            """
        )
        res_related = await db.execute(sql_related, {"id": str(uuid_obj), "cat": cat, "style": style})
        related = [dict(r) for r in res_related.mappings().all()]

        for r in related:
            r["id"] = str(r["id"])
            r["price"] = float(r["price"])
            rank = int(r.pop("match_rank", 0))
            if rank == 3:
                r["match_label"] = "Cùng kiểu dáng & phong cách"
            elif rank == 2:
                r["match_label"] = "Cùng dòng sản phẩm"
            else:
                r["match_label"] = f"Phối cùng gu {STYLE_LABELS.get(str(r.get('style_tag') or '').upper(), 'nội thất')}"

        return {"success": True, "data": related}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi sản phẩm tương tự: {str(e)}")


# --- API CÔNG KHAI: XEM ĐÁNH GIÁ & PHẢN HỒI CSKH ---
@router.get("/{product_id}/reviews")
async def get_product_reviews(product_id: str, db: AsyncSession = Depends(get_db)):
    try:
        sql = text(
            """
            SELECT id, product_id, user_name, rating, comment, image_url, 
                   COALESCE(needs_reply, TRUE) AS needs_reply,
                   COALESCE(last_activity_at, created_at) AS last_activity_at,
                   created_at
            FROM product_reviews
            WHERE product_id = CAST(:pid AS UUID)
            ORDER BY COALESCE(last_activity_at, created_at) DESC;
            """
        )
        res = await db.execute(sql, {"pid": product_id})
        reviews = [dict(r) for r in res.mappings().all()]

        for r in reviews:
            rev_id = str(r["id"])
            r["id"] = rev_id
            r["product_id"] = str(r["product_id"])
            r["created_at"] = r["created_at"].strftime("%H:%M %d/%m/%Y") if r["created_at"] else ""

            res_rep = await db.execute(
                text(
                    """
                    SELECT id, sender_role, sender_name, message, created_at
                    FROM review_replies
                    WHERE review_id = CAST(:rid AS UUID)
                    ORDER BY created_at ASC;
                    """
                ),
                {"rid": rev_id},
            )
            replies = [dict(rep) for rep in res_rep.mappings().all()]
            for rep in replies:
                rep["id"] = str(rep["id"])
                rep["created_at"] = rep["created_at"].strftime("%H:%M %d/%m/%Y") if rep["created_at"] else ""
            r["replies"] = replies

        return {"success": True, "data": reviews}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi tải đánh giá: {str(e)}")


# --- API KHÓA KHÁCH VÃNG LAI: GỬI ĐÁNH GIÁ SẢN PHẨM ---
@router.post("/{product_id}/reviews")
async def create_product_review(
    product_id: str,
    user_name: str = Form(""),
    rating: int = Form(5),
    comment: str = Form(...),
    file: Optional[UploadFile] = File(None),
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        uuid_obj = uuid.UUID(product_id)
        raw_name = str(user_name or "").strip()
        clean_name = (
            current_user["full_name"]
            if (not raw_name or raw_name.lower() == "khách hàng")
            else raw_name
        )
        clean_comment = str(comment or "").strip()
        safe_rating = max(1, min(5, int(rating or 5)))

        if not clean_comment:
            raise HTTPException(status_code=400, detail="Vui lòng nhập nội dung nhận xét sản phẩm.")

        prod_check = await db.execute(
            text("SELECT id FROM products WHERE id = CAST(:pid AS UUID);"),
            {"pid": str(uuid_obj)},
        )
        if not prod_check.first():
            raise HTTPException(status_code=404, detail="Không tìm thấy sản phẩm để đánh giá.")

        saved_image_url: Optional[str] = None
        if file and file.filename:
            ext = os.path.splitext(file.filename)[1].lower()
            if ext not in (".jpg", ".jpeg", ".png", ".webp"):
                raise HTTPException(status_code=400, detail="Chỉ hỗ trợ ảnh định dạng JPG, PNG hoặc WEBP.")

            review_dir = "static/reviews"
            os.makedirs(review_dir, exist_ok=True)
            filename = f"rev_{uuid.uuid4().hex[:12]}{ext}"
            disk_path = os.path.join(review_dir, filename)

            with open(disk_path, "wb") as buffer:
                shutil.copyfileobj(file.file, buffer)

            saved_image_url = f"/static/reviews/{filename}"

        review_id = str(uuid.uuid4())
        user_id_str = str(current_user["id"]) if current_user.get("id") else None
        insert_sql = text(
            """
            INSERT INTO product_reviews (
                id, product_id, user_id, user_name, rating, comment, image_url,
                needs_reply, last_activity_at, created_at
            )
            VALUES (
                CAST(:id AS UUID), CAST(:pid AS UUID), CAST(:uid AS UUID), :uname, :rating, :comment, :img,
                TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            )
            RETURNING id, product_id, user_name, rating, comment, image_url, created_at;
            """
        )
        res = await db.execute(
            insert_sql,
            {
                "id": review_id,
                "pid": str(uuid_obj),
                "uid": user_id_str,
                "uname": clean_name,
                "rating": safe_rating,
                "comment": clean_comment,
                "img": saved_image_url,
            },
        )
        row = res.mappings().first()
        await db.commit()

        created_item = dict(row) if row else {
            "id": review_id,
            "product_id": str(uuid_obj),
            "user_name": clean_name,
            "rating": safe_rating,
            "comment": clean_comment,
            "image_url": saved_image_url,
            "created_at": None,
        }
        created_item["id"] = str(created_item["id"])
        created_item["product_id"] = str(created_item["product_id"])
        created_item["created_at"] = (
            created_item["created_at"].strftime("%H:%M %d/%m/%Y")
            if created_item.get("created_at")
            else "Vừa xong"
        )
        created_item["replies"] = []

        return {
            "success": True,
            "message": "Cảm ơn bạn đã gửi đánh giá sản phẩm!",
            "data": created_item,
        }
    except HTTPException:
        await db.rollback()
        raise
    except ValueError:
        raise HTTPException(status_code=400, detail="Mã sản phẩm không hợp lệ.")
    except Exception as e:
        await db.rollback()
        print(f"[Error Create Review]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi lưu đánh giá: {str(e)}")


# --- API KHÓA KHÁCH VÃNG LAI: PHẢN HỒI ĐÁNH GIÁ ---
@router.post("/{product_id}/reviews/{review_id}/reply")
async def customer_reply_review(
    product_id: str,
    review_id: str,
    payload: dict = Body(...),
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        raw_sender = str(payload.get("sender_name") or "").strip()
        sender_name = (
            current_user["full_name"]
            if (not raw_sender or raw_sender.lower() == "khách hàng")
            else raw_sender
        )
        message = str(payload.get("message") or "").strip()
        if not message:
            raise HTTPException(status_code=400, detail="Vui lòng nhập nội dung phản hồi!")

        await db.execute(
            text(
                """
                INSERT INTO review_replies (id, review_id, sender_role, sender_name, message)
                VALUES (CAST(:id AS UUID), CAST(:rid AS UUID), 'CUSTOMER', :sname, :msg);
                """
            ),
            {
                "id": str(uuid.uuid4()),
                "rid": review_id,
                "sname": sender_name,
                "msg": message,
            },
        )

        await db.execute(
            text(
                """
                UPDATE product_reviews
                SET last_activity_at = CURRENT_TIMESTAMP,
                    needs_reply = TRUE
                WHERE id = CAST(:rid AS UUID);
                """
            ),
            {"rid": review_id},
        )

        await db.commit()
        return {"success": True, "message": "Đã gửi phản hồi của bạn!"}
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi gửi phản hồi: {str(e)}")