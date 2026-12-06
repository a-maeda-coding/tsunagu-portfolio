#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
project_name="acp-pytest-$$"
compose=(docker compose --env-file /dev/null -p "$project_name" -f "$repo_root/docker-compose.yml")

# 通常の自動テストではローカルの.envやシェルにある外部サービス設定を渡さない。
export FIREBASE_SERVICE_ACCOUNT_JSON=
export OPENROUTER_API_KEY=
export OPENROUTER_MODEL=
export OPENROUTER_TIMEOUT_SECONDS=
export STRIPE_SECRET_KEY=
export STRIPE_WEBHOOK_SECRET=
export STRIPE_PRICE_ID=
export STRIPE_API_VERSION=
export STRIPE_SUCCESS_URL=
export STRIPE_CANCEL_URL=
export STRIPE_TIMEOUT_SECONDS=

cleanup() {
    test_status=$?
    trap - EXIT
    if ! "${compose[@]}" down --volumes --rmi local; then
        exit 1
    fi
    exit "$test_status"
}
trap cleanup EXIT

"${compose[@]}" build backend
"${compose[@]}" run --rm -T backend sh -c '
    alembic upgrade head &&
    alembic downgrade 3b01505f28b2 &&
    python -c "from app.db.models import User; from app.db.session import SessionLocal; session = SessionLocal(); session.add(User(firebase_uid=\"migration-backfill-fixture\")); session.commit(); session.close()" &&
    alembic upgrade head &&
    python -c "from sqlalchemy import select; from app.db.models import User, UserPlanState; from app.db.session import SessionLocal; session = SessionLocal(); user = session.scalar(select(User).where(User.firebase_uid == \"migration-backfill-fixture\")); assert user is not None; state = session.get(UserPlanState, user.id); assert state is not None; assert state.selection_epoch == 0; assert state.free_person_id is None; session.delete(state); session.flush(); session.delete(user); session.commit(); session.close()" &&
    python -m pytest
'
