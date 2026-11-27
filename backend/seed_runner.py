from app.db.session import get_session_local
from app.db.seed import run_seed


def main():
    SessionLocal = get_session_local()
    db = SessionLocal()
    try:
        result = run_seed(db)
        print("Seed complete:", result)
    finally:
        db.close()


if __name__ == "__main__":
    main()
