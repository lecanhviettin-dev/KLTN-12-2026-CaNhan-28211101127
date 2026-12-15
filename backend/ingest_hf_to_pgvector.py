import asyncio
import hashlib
import io
import logging
import os
from typing import Any, Dict, List, Optional

import numpy as np
from dotenv import load_dotenv
from PIL import Image, ImageOps
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

load_dotenv()

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("hf_pgvector")

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql+asyncpg://postgres:postgres@localhost:5432/furniture_ai",
).strip()

HF_DATASET_NAME = os.getenv("HF_DATASET_NAME", "byliu/DeepFurniture").strip()
HF_SPLIT = os.getenv("HF_SPLIT", "train").strip()
HF_MAX_SAMPLES = int(os.getenv("HF_MAX_SAMPLES", "50"))
VECTOR_DIM = int(os.getenv("EMBEDDING_DIM", "512"))
BATCH_SIZE = int(os.getenv("INGEST_BATCH_SIZE", "32"))

IMAGE_KEYS = ("jpg", "jpeg", "png", "webp", "image", "img", "photo", "preview", "picture")


class VisionVectorExtractor:
    """
    Trích xuất embedding ảnh đã chuẩn hóa L2 về đúng số chiều VECTOR_DIM.
    Tự động dùng OpenCLIP nếu có cài; nếu chưa cài sẽ dùng feature vector chuẩn hóa.
    """

    def __init__(self, dim: int = VECTOR_DIM):
        self.dim = dim
        self.model = None
        self.preprocess = None
        self.device = "cpu"
        self._load_clip_if_available()

    def _load_clip_if_available(self) -> None:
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
            logger.info("Đang dùng OpenCLIP ViT-B-32 trên %s", self.device)
        except Exception as exc:
            logger.warning("Chưa cài open_clip (%s) -> dùng fallback embedding chuẩn hóa chiều %d", exc, self.dim)

    def _fallback_vec(self, img: Image.Image) -> List[float]:
        small = img.resize((32, 32)).convert("RGB")
        arr = np.asarray(small, dtype=np.float32).flatten() / 255.0
        vec = arr[: self.dim] if arr.size >= self.dim else np.pad(arr, (0, self.dim - arr.size), mode="wrap")
        norm = np.linalg.norm(vec)
        if norm > 0:
            vec = vec / norm
        return vec.astype(np.float32).tolist()

    def embed_pil(self, raw_img: Image.Image) -> Optional[List[float]]:
        try:
            img = ImageOps.exif_transpose(raw_img).convert("RGB")
            if min(img.size) < 64:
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
            logger.warning("Lỗi trích xuất ảnh: %s", exc)
            return None


def _pil_to_hash(img: Image.Image) -> str:
    buf = io.BytesIO()
    img.convert("RGB").resize((256, 256)).save(buf, format="JPEG", quality=85)
    return hashlib.sha256(buf.getvalue()).hexdigest()


def _to_pgvector(vec: List[float]) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in vec) + "]"


def _extract_image_from_row(row: Dict[str, Any]) -> Optional[Image.Image]:
    for key in IMAGE_KEYS:
        val = row.get(key)
        if isinstance(val, Image.Image):
            return val
        if isinstance(val, dict) and val.get("bytes"):
            return Image.open(io.BytesIO(val["bytes"]))
    return None


def _extract_meta_from_row(row: Dict[str, Any], idx: int) -> Dict[str, str]:
    raw_url = str(row.get("__url__") or row.get("url") or row.get("image_path") or "")
    inferred_cat = "FURNITURE"
    for candidate_cat in ("sofa", "chair", "table", "cabinet", "bed", "lamp", "desk", "shelf"):
        if candidate_cat in raw_url.lower():
            inferred_cat = candidate_cat.upper()
            break

    category = str(
        row.get("category") or row.get("categoryName") or row.get("label") or inferred_cat
    ).upper()[:64]

    style_raw = row.get("style") or row.get("style_tag") or row.get("styleNames") or "GENERAL"
    if isinstance(style_raw, (list, tuple)) and style_raw:
        style_tag = str(style_raw[0]).upper()[:64]
    else:
        style_tag = str(style_raw).upper()[:64]

    sample_key = str(row.get("__key__") or idx + 1)
    name = str(row.get("name") or row.get("title") or f"DeepFurniture #{sample_key}")[:255]
    source_ref = raw_url or f"{HF_DATASET_NAME}:{HF_SPLIT}:{sample_key}"
    return {
        "name": name,
        "category": category,
        "style_tag": style_tag,
        "source_ref": source_ref,
    }


async def ensure_table(session: AsyncSession, dim: int) -> None:
    await session.execute(text("CREATE EXTENSION IF NOT EXISTS vector;"))
    await session.execute(
        text(
            f"""
            CREATE TABLE IF NOT EXISTS visual_training_embeddings (
                id BIGSERIAL PRIMARY KEY,
                item_hash VARCHAR(64) UNIQUE NOT NULL,
                name VARCHAR(255) NOT NULL,
                category VARCHAR(64),
                style_tag VARCHAR(64),
                source_type VARCHAR(32) DEFAULT 'OPEN_DATASET',
                source_ref TEXT,
                embedding VECTOR({dim}) NOT NULL,
                created_at TIMESTAMPTZ DEFAULT NOW()
            );
            """
        )
    )
    await session.execute(
        text(
            """
            CREATE INDEX IF NOT EXISTS idx_visual_embeddings_hnsw
            ON visual_training_embeddings
            USING hnsw (embedding vector_cosine_ops);
            """
        )
    )
    await session.commit()


async def upsert_rows(session: AsyncSession, rows: List[Dict[str, Any]]) -> int:
    if not rows:
        return 0
    sql = text(
        """
        INSERT INTO visual_training_embeddings
            (item_hash, name, category, style_tag, source_type, source_ref, embedding)
        VALUES
            (:item_hash, :name, :category, :style_tag, 'HUGGINGFACE', :source_ref, CAST(:embedding AS vector))
        ON CONFLICT (item_hash) DO UPDATE SET
            name = EXCLUDED.name,
            category = EXCLUDED.category,
            style_tag = EXCLUDED.style_tag,
            source_ref = EXCLUDED.source_ref,
            embedding = EXCLUDED.embedding;
        """
    )
    for r in rows:
        await session.execute(sql, r)
    await session.commit()
    return len(rows)


async def run_ingest() -> None:
    try:
        from datasets import load_dataset
    except ImportError:
        logger.error("Cần cài đặt thư viện: pip install datasets pillow")
        return

    logger.info("Đang tải dataset '%s' (split=%s, tối đa %d mẫu)...", HF_DATASET_NAME, HF_SPLIT, HF_MAX_SAMPLES)
    ds = load_dataset(HF_DATASET_NAME, split=HF_SPLIT, streaming=True)

    extractor = VisionVectorExtractor(dim=VECTOR_DIM)
    engine = create_async_engine(DATABASE_URL, echo=False)
    SessionLocal = async_sessionmaker(engine, expire_on_commit=False)

    batch: List[Dict[str, Any]] = []
    saved_count = 0
    seen_count = 0

    try:
        async with SessionLocal() as session:
            await ensure_table(session, VECTOR_DIM)

            for idx, row in enumerate(ds):
                if idx >= HF_MAX_SAMPLES:
                    break
                seen_count += 1
                img = _extract_image_from_row(row)
                if img is None:
                    continue

                vec = extractor.embed_pil(img)
                if not vec:
                    continue

                meta = _extract_meta_from_row(row, idx)
                batch.append(
                    {
                        "item_hash": _pil_to_hash(img),
                        "name": meta["name"],
                        "category": meta["category"],
                        "style_tag": meta["style_tag"],
                        "source_ref": meta["source_ref"],
                        "embedding": _to_pgvector(vec),
                    }
                )

                if len(batch) >= BATCH_SIZE:
                    saved_count += await upsert_rows(session, batch)
                    logger.info("Đã nạp %d/%d mẫu vào pgvector...", saved_count, seen_count)
                    batch.clear()

            if batch:
                saved_count += await upsert_rows(session, batch)

            logger.info("Hoàn tất! Đã duyệt %d mẫu, lưu/cập nhật %d mẫu vào pgvector.", seen_count, saved_count)
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(run_ingest())