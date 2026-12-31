"""Read Bitpont snapshots into in-memory DuckDB. Uses the same reader as Node-RED."""
import json
from pathlib import Path
import subprocess
import sys
import duckdb


def connect(pages):
    db = duckdb.connect(":memory:")
    db.execute("""CREATE TABLE reads (
        source VARCHAR PRIMARY KEY, title VARCHAR, kind VARCHAR, observed_ms BIGINT,
        fetched_at TIMESTAMPTZ, next_page VARCHAR, unavailable JSON, providers JSON,
        complete BOOLEAN, freshness VARCHAR, source_url VARCHAR)""")
    db.execute("""CREATE TABLE instruments (
        source VARCHAR, id VARCHAR, label VARCHAR, market_page VARCHAR,
        fields JSON, PRIMARY KEY (source, id))""")
    for page in pages:
        db.execute("INSERT INTO reads VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [
            page["key"], page["source"], page["kind"], page["observedAt"],
            page["fetchedAt"], page["next"], json.dumps(page.get("unavailable", [])),
            json.dumps(page.get("providers", [])), page.get("complete"),
            page.get("freshness"), page["url"]])
        db.executemany("INSERT INTO instruments VALUES (?, ?, ?, ?, ?)", [
            [page["key"], row["id"], row["label"], row["page"], json.dumps(row["fields"])]
            for row in page["rows"]])
    return db


def read(keys):
    reader = Path(__file__).with_name("read.mjs")
    output = subprocess.run(["node", str(reader), *keys], check=True, stdout=subprocess.PIPE)
    return [json.loads(line) for line in output.stdout.splitlines()]


if __name__ == "__main__":
    with connect(read(sys.argv[1:])) as con:
        for title, count, more, missing, observed in con.execute("""
            SELECT title, count(*), next_page IS NOT NULL, json_array_length(unavailable), observed_ms
            FROM reads JOIN instruments USING (source)
            GROUP BY ALL ORDER BY title
        """).fetchall():
            print(title, count, "rows | next page", more, "| unavailable", missing,
                  "| observed ms", observed if observed is not None else "not supplied")
        # A contract link and a market identifier can refer to the same asset
        # while describing different venues. Keep the two rows separate.
        for row in con.execute("""
            SELECT source, id, label, market_page FROM instruments
            WHERE (source = 'hyperliquid' AND fields->>'coin' = 'SOL')
               OR (source = 'phoenix' AND label LIKE 'SOL-PERP%')
            ORDER BY source, id
        """).fetchall():
            print(*row)
