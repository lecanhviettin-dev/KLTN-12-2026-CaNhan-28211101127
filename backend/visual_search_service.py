import io
import logging
import os
from typing import Any, Dict, List, Optional

import numpy as np
from dotenv import load_dotenv
from PIL import Image, ImageOps
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

load_dotenv()

logger = logging.getLogger("visual_search")

VECTOR_DIM = int(os.getenv("EMBEDDING_DIM", "512"))
# Ngưỡng cosine similarity tối thiểu (0.0 -> 1.0); có thể tinh chỉnh qua .env
MIN_VISUAL_SIMILARITY = float(os.getenv("MIN_VISUAL_SIMILARITY", "0.15"))

# Ánh xạ nhãn từ DeepFurniture sang từ khóa/danh mục trong bảng products của shop
CATEGORY_KEYWORD_MAP: Dict[str, List[str]] = {
    "SOFA": ["sofa", "ghế sofa", "salon", "băng dài"],
    "CHAIR": ["ghế", "ghế đơn", "armchair", "ghế ăn", "ghế thư giãn"],
    "TABLE": ["bàn", "bàn trà", "bàn ăn", "bàn cafe", "bàn console"],
    "CABINET": ["tủ", "tủ kệ", "tủ quần áo", "tủ đầu giường", "tủ tivi", "tủ giày"],
    "SHELF": ["kệ", "kệ sách", "kệ trang trí", "tủ kệ"],
    "BED": ["giường", "giường ngủ"],
    "DESK": ["bàn làm việc", "bàn học"],
    "LAMP": ["đèn", "đèn bàn", "đèn cây", "đèn thả"],
}


class QueryImageEmbedder:
    """Trích xuất vector 512 chiều cho ảnh truy vấn bằng OpenCLIP ViT-B-32."""

    def __init__(self, dim: int = VECTOR_DIM):
        self.dim = dim
        self.model = None
        self.preprocess = None
        self.device = "cpu"
        self._load_model()

    def _load_model(self) -> None:
        try:
            import open_clip
            import torch

            self.device = "cuda" if torch.cuda.is_available() else "cpu"
            model, _, preprocess = open_clip.create_model_and_transforms(
                "ViT-B-32", pretrained="laion2b_s34b_b79k", device=self.device
            )
            model.eval()
            self.model = model
            self.preprocess = preprocess
            logger.info("QueryImageEmbedder sẵn sàng trên %s", self.device)
        except Exception as exc:
            logger.warning("Không tải được OpenCLIP (%s), dùng fallback vector.", exc)

    def _fallback_vec(self, img: Image.Image) -> List[float]:
        small = img.resize((32, 32)).convert("RGB")
        arr = np.asarray(small, dtype=np.float32).flatten() / 255.0
        vec = arr[: self.dim] if arr.size >= self.dim else np.pad(arr, (0, self.dim - arr.size), mode="wrap")
        norm = np.linalg.norm(vec)
        if norm > 0:
            vec = vec / norm
        return vec.astype(np.float32).tolist()

    def embed_bytes(self, image_bytes: bytes) -> Optional[List[float]]:
        try:
            raw_img = Image.open(io.BytesIO(image_bytes))
            img = ImageOps.exif_transpose(raw_img).convert("RGB")
            if min(img.size) < 32:
                return None

            if self.model is not None and self.preprocess is not None:
                import torch

                tensor = self.preprocess(img).unsqueeze(0).to(self.device)
                with torch.no_grad():
                    feat = self.model.encode_image(tensor)
                    feat = feat / feat.norm(dim=-1, keepdim=True)
                vec_np = feat.squeeze(0).cpu().numpy().astype(np.float32)
                if vec_np.size > self.dim:
                    vec_np = vec_np[: self.dim]
                elif vec_np.size < self.dim:
                    vec_np = np.pad(vec_np, (0, self.dim - vec_np.size))
                norm = np.linalg.norm(vec_np)
                if norm > 0:
                    vec_np = vec_np / norm
                return vec_np.tolist()

            return self._fallback_vec(img)
        except Exception as exc:
            logger.warning("Lỗi xử lý ảnh truy vấn: %s", exc)
            return None


_embedder_singleton: Optional[QueryImageEmbedder] = None


def get_query_embedder() -> QueryImageEmbedder:
    global _embedder_singleton
    if _embedder_singleton is None:
        _embedder_singleton = QueryImageEmbedder(dim=VECTOR_DIM)
    return _embedder_singleton


def _to_pgvector_literal(vec: List[float]) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in vec) + "]"


async def search_reference_matches(
    db: AsyncSession,
    query_vec: List[float],
    top_k: int = 5,
    min_similarity: float = MIN_VISUAL_SIMILARITY,
) -> List[Dict[str, Any]]:
    """Chỉ đọc (SELECT) từ visual_training_embeddings để tìm mẫu tham khảo gần nhất."""
    sql = text(
        """
        SELECT
            id,
            name,
            category,
            style_tag,
            source_ref,
            1 - (embedding <=> CAST(:qvec AS vector)) AS similarity
        FROM visual_training_embeddings
        WHERE (1 - (embedding <=> CAST(:qvec AS vector))) >= :min_sim
        ORDER BY embedding <=> CAST(:qvec AS vector) ASC
        LIMIT :top_k;
        """
    )
    result = await db.execute(
        sql,
        {
            "qvec": _to_pgvector_literal(query_vec),
            "min_sim": min_similarity,
            "top_k": top_k,
        },
    )
    rows = result.mappings().all()
    return [
        {
            "id": r["id"],
            "name": r["name"],
            "category": (r["category"] or "FURNITURE").upper(),
            "style_tag": (r["style_tag"] or "GENERAL").upper(),
            "source_ref": r["source_ref"],
            "similarity": round(float(r["similarity"]), 4),
        }
        for r in rows
    ]


async def match_store_products_from_visual_refs(
    db: AsyncSession,
    visual_refs: List[Dict[str, Any]],
    limit: int = 8,
) -> List[Dict[str, Any]]:
    """
    Đối chiếu các nhãn category từ mẫu tham khảo sang bảng products thực tế của shop.
    Lưu ý: Nếu tên cột trong bảng `products` của bạn khác (ví dụ `title` thay vì `name`,
    hoặc `stock_quantity` thay vì `stock`), hãy chỉnh lại các cột trong SELECT dưới đây.
    """
    if not visual_refs:
        return []

    detected_categories: List[str] = []
    for ref in visual_refs:
        cat = ref.get("category", "FURNITURE")
        if cat not in detected_categories:
            detected_categories.append(cat)

    keywords: List[str] = []
    for cat in detected_categories:
        for kw in CATEGORY_KEYWORD_MAP.get(cat, []):
            kw_l = kw.lower()
            if kw_l not in keywords:
                keywords.append(kw_l)

    if not keywords:
        return []

    # Dùng ILIKE theo danh sách từ khóa suy ra từ visual_refs
    conditions = " OR ".join(
        [f"(LOWER(COALESCE(name, '')) LIKE :kw_{i} OR LOWER(COALESCE(description, '')) LIKE :kw_{i})"
         for i in range(len(keywords))]
    )
    params: Dict[str, Any] = {f"kw_{i}": f"%{kw}%" for i, kw in enumerate(keywords)}
    params["limit"] = limit

    sql = text(
        f"""
        SELECT
            id,
            name,
            price,
            image_url,
            stock
        FROM products
        WHERE ({conditions})
          AND COALESCE(stock, 0) > 0
        ORDER BY id DESC
        LIMIT :limit;
        """
    )

    try:
        result = await db.execute(sql, params)
        rows = result.mappings().all()
        return [dict(r) for r in rows]
    except Exception as exc:
        logger.warning("Không đối chiếu được bảng products (kiểm tra lại tên cột nếu cần): %s", exc)
        return []


async def search_by_image_bytes(
    db: AsyncSession,
    image_bytes: bytes,
    top_k_refs: int = 5,
    product_limit: int = 8,
) -> Dict[str, Any]:
    """
    Luồng tìm kiếm hình ảnh trọn vẹn (chỉ đọc DB, không ghi/sửa catalog):
    Ảnh upload -> vector 512d -> top visual_training_embeddings -> đối chiếu products thật.
    """
    embedder = get_query_embedder()
    qvec = embedder.embed_bytes(image_bytes)
    if not qvec:
        return {
            "success": False,
            "reason": "invalid_or_small_image",
            "visual_matches": [],
            "products": [],
        }

    visual_matches = await search_reference_matches(db=db, query_vec=qvec, top_k=top_k_refs)
    if not visual_matches:
        return {
            "success": True,
            "visual_matches": [],
            "products": [],
        }

    products = await match_store_products_from_visual_refs(
        db=db, visual_refs=visual_matches, limit=product_limit
    )
    return {
        "success": True,
        "visual_matches": visual_matches,
        "products": products,
    }