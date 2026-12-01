import os
from dotenv import load_dotenv

# Loyiha ildizidagi .env faylini yuklash
basedir = os.path.abspath(os.path.dirname(__file__))
load_dotenv(os.path.join(basedir, '.env'))

class Config:
    # 1. Server & Environment
    FLASK_ENV = os.getenv('FLASK_ENV', 'production')
    SECRET_KEY = os.getenv('SECRET_KEY', 'uychi-parranda-super-secret-key-2026')
    PORT = int(os.getenv('PORT', 5000))

    # 2. Database URL Resolution
    # Birinchi navbatda DATABASE_URL tekshiriladi
    raw_db_url = os.getenv('DATABASE_URL')

    if not raw_db_url:
        # Agar DATABASE_URL berilmagan bo'lsa, alohida PostgreSQL parametrlaridan yig'ish
        db_user = os.getenv('DB_USER')
        db_password = os.getenv('DB_PASSWORD')
        db_host = os.getenv('DB_HOST')
        db_port = os.getenv('DB_PORT', '5432')
        db_name = os.getenv('DB_NAME')

        if db_user and db_password and db_host and db_name:
            raw_db_url = f"postgresql://{db_user}:{db_password}@{db_host}:{db_port}/{db_name}"

    if raw_db_url:
        # Railway PostgreSQL bazasi prefiksi yoki postgresql:// ni Python 3.13 da psycopg driveri bilan ishlatish uchun moslash
        if raw_db_url.startswith('postgres://'):
            raw_db_url = raw_db_url.replace('postgres://', 'postgresql+psycopg://', 1)
        elif raw_db_url.startswith('postgresql://'):
            raw_db_url = raw_db_url.replace('postgresql://', 'postgresql+psycopg://', 1)
        SQLALCHEMY_DATABASE_URI = raw_db_url
        SQLALCHEMY_ENGINE_OPTIONS = (
            {'pool_pre_ping': True, 'connect_args': {'connect_timeout': 5}}
            if 'postgresql' in raw_db_url
            else {}
        )
    else:
        # Lokal ishlab chiqish uchun avtomatik SQLite fallback
        SQLALCHEMY_DATABASE_URI = 'sqlite:///uychi_parranda.db'
        SQLALCHEMY_ENGINE_OPTIONS = {}

    SQLALCHEMY_TRACK_MODIFICATIONS = False
    CORS_HEADERS = 'Content-Type'
    UPLOAD_FOLDER = os.path.join(basedir, 'uploads')
    MAX_CONTENT_LENGTH = 16 * 1024 * 1024  # 16 MB max yuklama

    # 3. Web Push Notifications (VAPID)
    VAPID_PUBLIC_KEY = os.getenv(
        'VAPID_PUBLIC_KEY',
        'BP6mw_ezLH5V1H7jS8LsXLXQyenh8Jh9DedvTEiTOliP5vTUPt2fzOQU1zZkV_C5j2V9MzYl8yFZRymnDDY8-iU'
    )
    VAPID_PRIVATE_KEY = os.getenv('VAPID_PRIVATE_KEY')
    VAPID_PRIVATE_KEY_PATH = os.path.join(basedir, 'private_key.pem')

    VAPID_CLAIMS = {
        'sub': os.getenv('VAPID_SUB_EMAIL', 'mailto:admin@uychiparranda.uz')
    }

    # 4. Firebase Cloud Messaging (FCM) HTTP v1 & Service Account
    FIREBASE_SERVICE_ACCOUNT_JSON = os.getenv('FIREBASE_SERVICE_ACCOUNT_JSON') # JSON matn shaklida
    FIREBASE_SERVICE_ACCOUNT_PATH = os.getenv(
        'FIREBASE_SERVICE_ACCOUNT_PATH',
        os.path.join(basedir, 'firebase_service_account.json')
    )
    FIREBASE_PROJECT_ID = os.getenv('FIREBASE_PROJECT_ID')

    # 5. Frontend & CORS
    FRONTEND_URL = os.getenv('FRONTEND_URL')

    # 6. Google Gemini AI & OpenRouter Fallback
    GEMINI_API_KEY = os.getenv('GEMINI_API_KEY')
    OPENROUTER_API_KEY = os.getenv('OPENROUTER_API_KEY')
