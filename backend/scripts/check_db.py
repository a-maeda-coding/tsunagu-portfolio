import sys

from sqlalchemy import text

try:
    from app.db.session import engine

    with engine.connect() as conn:
        result = conn.execute(text("SELECT 1"))
        print("PostgreSQL OK:", result.fetchone())
except Exception as e:
    print("PostgreSQL接続確認に失敗しました:", e)
    sys.exit(1)
