import os
import asyncio
from datetime import datetime
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.api.v1.api import api_router
from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.services.monthly_digest_service import run_monthly_style_digest


async def monthly_digest_scheduler():
    """Tác vụ nền kiểm tra mỗi giờ và tự động gửi bản tin phong cách vào ngày 01 hàng tháng."""
    await asyncio.sleep(15)
    while True:
        try:
            now = datetime.now()
            if now.day == 1 and now.hour >= 9:
                async with AsyncSessionLocal() as db:
                    res = await run_monthly_style_digest(db=db, force_resend=False)
                    if res.get("sent_count", 0) > 0:
                        print(f"[Monthly Digest Scheduler] Đã gửi {res['sent_count']} email bản tin tháng {res['period']}.")
        except Exception as e:
            print(f"[Monthly Digest Scheduler Error]: {e}")
        await asyncio.sleep(3600)


@asynccontextmanager
async def lifespan(app: FastAPI):
    scheduler_task = asyncio.create_task(monthly_digest_scheduler())
    yield
    scheduler_task.cancel()


app = FastAPI(
    title=settings.PROJECT_NAME,
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    lifespan=lifespan
)

# Cấu hình CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Phục vụ file tĩnh (static photos/reviews)
os.makedirs("static/uploads", exist_ok=True)
os.makedirs("static/reviews", exist_ok=True)
app.mount("/static", StaticFiles(directory="static"), name="static")

app.include_router(api_router, prefix=settings.API_V1_STR)


@app.get("/")
async def root():
    return {"message": "Furniture AI Store API đang hoạt động!"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8005, reload=True)