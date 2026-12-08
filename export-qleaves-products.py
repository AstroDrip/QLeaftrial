
import sqlite3
import csv
from pathlib import Path

db_path = Path(
    r"C:\Users\HP\Desktop\qleaves\qleaves-recovery-20261207.db"
)

output_dir = db_path.parent / "qleaves-production-restore"
output_dir.mkdir(exist_ok=True)

connection = sqlite3.connect(
    f"file:{db_path.as_posix()}?mode=ro",
    uri=True
)

tables = ["Product", "ProductMedia", "Inventory"]

try:
    for table in tables:
        columns = [
            row[1]
            for row in connection.execute(
                f'PRAGMA table_info("{table}")'
            )
        ]

        if not columns:
            raise RuntimeError(f"Table not found: {table}")

        rows = connection.execute(
            f'SELECT * FROM "{table}"'
        ).fetchall()

        output_file = output_dir / f"{table}.csv"

        with output_file.open(
            "w", newline="", encoding="utf-8-sig"
        ) as file:
            writer = csv.writer(file)
            writer.writerow(columns)
            writer.writerows(rows)

        print(f"{table}: {len(rows)} rows exported")

    print(f"\nFiles saved to: {output_dir}")

finally:
    connection.close()
