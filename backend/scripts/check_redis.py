import sys

try:
    from app.clients.redis import build_redis_client

    client = build_redis_client()
    print("Redis OK:", client.ping())
except Exception as e:
    print("Redis接続確認に失敗しました:", e)
    sys.exit(1)
