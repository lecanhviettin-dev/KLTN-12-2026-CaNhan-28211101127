import os
from dotenv import load_dotenv

load_dotenv()

try:
    from pydantic_settings import BaseSettings

    class Settings(BaseSettings):
        PROJECT_NAME: str = os.getenv("PROJECT_NAME", "Furniture & Home Decor AI E-Commerce")
        API_V1_STR: str = os.getenv("API_V1_STR", "/api/v1")
        SECRET_KEY: str = os.getenv("SECRET_KEY", "DANG_THEN_SECRET_KEY_BAO_MAT_TAI_DAY_2026")
        ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", 11520))
        DATABASE_URL: str = os.getenv("DATABASE_URL", "postgresql+asyncpg://postgres:14052004@localhost:5432/furniture_ai_db")
        GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
        FRONTEND_URL: str = os.getenv("FRONTEND_URL", "http://localhost:5173")

        # Cấu hình VNPAY Sandbox
        VNPAY_TMN_CODE: str = os.getenv("VNPAY_TMN_CODE", "GXVJXWV4")
        VNPAY_HASH_SECRET: str = os.getenv("VNPAY_HASH_SECRET", "IGOIVGOQHTTYSAFPFUARIIVCAFHBYTAM")
        VNPAY_PAYMENT_URL: str = os.getenv("VNPAY_PAYMENT_URL", "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html")
        VNPAY_RETURN_URL: str = os.getenv("VNPAY_RETURN_URL", "http://localhost:5173/payment-result")

        # Cấu hình Email SMTP thông báo đơn hàng
        SMTP_HOST: str = os.getenv("SMTP_HOST", "smtp.gmail.com")
        SMTP_PORT: int = int(os.getenv("SMTP_PORT", 587))
        SMTP_USER: str = os.getenv("SMTP_USER", "")
        SMTP_PASSWORD: str = os.getenv("SMTP_PASSWORD", "")
        SMTP_FROM_NAME: str = os.getenv("SMTP_FROM_NAME", "Furniture AI Store")

        class Config:
            case_sensitive = True
            env_file = ".env"

    settings = Settings()

except Exception:
    class Settings:
        PROJECT_NAME: str = os.getenv("PROJECT_NAME", "Furniture & Home Decor AI E-Commerce")
        API_V1_STR: str = os.getenv("API_V1_STR", "/api/v1")
        SECRET_KEY: str = os.getenv("SECRET_KEY", "DANG_THEN_SECRET_KEY_BAO_MAT_TAI_DAY_2026")
        ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", 11520))
        DATABASE_URL: str = os.getenv("DATABASE_URL", "postgresql+asyncpg://postgres:14052004@localhost:5432/furniture_ai_db")
        GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
        FRONTEND_URL: str = os.getenv("FRONTEND_URL", "http://localhost:5173")

        VNPAY_TMN_CODE: str = os.getenv("VNPAY_TMN_CODE", "GXVJXWV4")
        VNPAY_HASH_SECRET: str = os.getenv("VNPAY_HASH_SECRET", "IGOIVGOQHTTYSAFPFUARIIVCAFHBYTAM")
        VNPAY_PAYMENT_URL: str = os.getenv("VNPAY_PAYMENT_URL", "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html")
        VNPAY_RETURN_URL: str = os.getenv("VNPAY_RETURN_URL", "http://localhost:5173/payment-result")

        SMTP_HOST: str = os.getenv("SMTP_HOST", "smtp.gmail.com")
        SMTP_PORT: int = int(os.getenv("SMTP_PORT", 587))
        SMTP_USER: str = os.getenv("SMTP_USER", "")
        SMTP_PASSWORD: str = os.getenv("SMTP_PASSWORD", "")
        SMTP_FROM_NAME: str = os.getenv("SMTP_FROM_NAME", "Furniture AI Store")

    settings = Settings()