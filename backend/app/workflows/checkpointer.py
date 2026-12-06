"""Persistent SQLite Checkpoint Saver for LangGraph.

Provides durable, ACID-compliant checkpoint storage for FinovaX workflows.
Persists checkpoints, channel blobs, intermediate writes, and metadata across
application restarts without external dependencies.
"""

import os
import time
import random
import sqlite3
import logging
import asyncio
import threading
from typing import Any, Iterator, AsyncIterator, Sequence, Optional
from collections.abc import Mapping

from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.base import (
    BaseCheckpointSaver,
    Checkpoint,
    CheckpointMetadata,
    CheckpointTuple,
    ChannelVersions,
    SerializerProtocol,
    get_checkpoint_id,
    get_checkpoint_metadata,
    WRITES_IDX_MAP,
)
from app.core.config import settings

logger = logging.getLogger(__name__)

# Module-level singleton
_checkpointer_instance: Optional["SqliteCheckpointSaver"] = None
_checkpointer_lock = threading.Lock()


class SqliteCheckpointSaver(BaseCheckpointSaver[str]):
    """Durable SQLite checkpoint saver for LangGraph workflows.
    
    Persists workflow state, node outputs, and approval checkpoints into SQLite
    tables with WAL mode and transaction safety.
    """

    def __init__(
        self,
        db_path: str = "./finnovax_checkpoints.db",
        *,
        serde: Optional[SerializerProtocol] = None,
        max_retries: int = 3,
        retry_base_delay: float = 0.05,
    ) -> None:
        super().__init__(serde=serde)
        self.db_path = db_path
        self.max_retries = max_retries
        self.retry_base_delay = retry_base_delay
        self._lock = threading.Lock()
        self._is_memory = (self.db_path == ":memory:")
        self._memory_conn: Optional[sqlite3.Connection] = None
        if self._is_memory:
            self._memory_conn = sqlite3.connect(
                ":memory:",
                check_same_thread=False,
                isolation_level=None,
            )
            self._memory_conn.row_factory = sqlite3.Row
        self._init_db()

    def _get_connection(self) -> sqlite3.Connection:
        """Create or return a configured SQLite connection."""
        if self._is_memory and self._memory_conn is not None:
            return self._memory_conn

        conn = sqlite3.connect(
            self.db_path,
            timeout=60.0,
            check_same_thread=False,
            isolation_level=None,  # autocommit / explicit transactions
        )
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA busy_timeout=60000;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        return conn

    def _init_db(self) -> None:
        """Initialize checkpoint schema if not already present."""
        with self._lock:
            conn = self._get_connection()
            try:
                conn.execute("""
                    CREATE TABLE IF NOT EXISTS checkpoints (
                        thread_id TEXT NOT NULL,
                        checkpoint_ns TEXT NOT NULL DEFAULT '',
                        checkpoint_id TEXT NOT NULL,
                        parent_checkpoint_id TEXT,
                        checkpoint_type TEXT NOT NULL,
                        checkpoint_data BLOB NOT NULL,
                        metadata_type TEXT NOT NULL,
                        metadata_data BLOB NOT NULL,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
                    );
                """)
                conn.execute("""
                    CREATE TABLE IF NOT EXISTS checkpoint_blobs (
                        thread_id TEXT NOT NULL,
                        checkpoint_ns TEXT NOT NULL DEFAULT '',
                        channel TEXT NOT NULL,
                        version TEXT NOT NULL,
                        type TEXT NOT NULL,
                        data BLOB,
                        PRIMARY KEY (thread_id, checkpoint_ns, channel, version)
                    );
                """)
                conn.execute("""
                    CREATE TABLE IF NOT EXISTS checkpoint_writes (
                        thread_id TEXT NOT NULL,
                        checkpoint_ns TEXT NOT NULL DEFAULT '',
                        checkpoint_id TEXT NOT NULL,
                        task_id TEXT NOT NULL,
                        idx INTEGER NOT NULL,
                        channel TEXT NOT NULL,
                        type TEXT NOT NULL,
                        data BLOB NOT NULL,
                        task_path TEXT NOT NULL DEFAULT '',
                        PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
                    );
                """)
                conn.execute("""
                    CREATE INDEX IF NOT EXISTS idx_checkpoints_thread 
                    ON checkpoints(thread_id, checkpoint_ns, checkpoint_id DESC);
                """)
                logger.info(f"Initialized SQLite checkpoint store at {self.db_path}")
            finally:
                if not self._is_memory:
                    conn.close()

    def _execute_with_retry(self, operation, *args, **kwargs):
        """Execute a database operation with bounded exponential backoff retries."""
        last_error = None
        for attempt in range(self.max_retries):
            try:
                with self._lock:
                    conn = self._get_connection()
                    try:
                        return operation(conn, *args, **kwargs)
                    finally:
                        if not self._is_memory:
                            conn.close()
            except sqlite3.OperationalError as e:
                last_error = e
                if "locked" in str(e).lower() or "busy" in str(e).lower():
                    sleep_time = self.retry_base_delay * (2 ** attempt) + random.uniform(0.01, 0.05)
                    time.sleep(sleep_time)
                else:
                    raise
            except Exception as e:
                last_error = e
                raise
        raise RuntimeError(f"Database operation failed after {self.max_retries} attempts: {last_error}")

    def _load_blobs(
        self, conn: sqlite3.Connection, thread_id: str, checkpoint_ns: str, versions: ChannelVersions
    ) -> dict[str, Any]:
        """Load and deserialize channel blobs for a checkpoint."""
        channel_values: dict[str, Any] = {}
        for k, v in versions.items():
            cursor = conn.execute(
                """
                SELECT type, data FROM checkpoint_blobs
                WHERE thread_id = ? AND checkpoint_ns = ? AND channel = ? AND version = ?
                """,
                (thread_id, checkpoint_ns, k, str(v)),
            )
            row = cursor.fetchone()
            if row:
                blob_type, blob_data = row["type"], row["data"]
                if blob_type != "empty":
                    channel_values[k] = self.serde.loads_typed((blob_type, blob_data))
        return channel_values

    def get_tuple(self, config: RunnableConfig) -> CheckpointTuple | None:
        """Fetch a checkpoint tuple by config from SQLite storage."""
        thread_id: str = config["configurable"]["thread_id"]
        checkpoint_ns: str = config["configurable"].get("checkpoint_ns", "")
        checkpoint_id = get_checkpoint_id(config)

        def _op(conn: sqlite3.Connection):
            if checkpoint_id:
                cursor = conn.execute(
                    """
                    SELECT checkpoint_id, parent_checkpoint_id, checkpoint_type, checkpoint_data,
                           metadata_type, metadata_data
                    FROM checkpoints
                    WHERE thread_id = ? AND checkpoint_ns = ? AND checkpoint_id = ?
                    """,
                    (thread_id, checkpoint_ns, checkpoint_id),
                )
            else:
                cursor = conn.execute(
                    """
                    SELECT checkpoint_id, parent_checkpoint_id, checkpoint_type, checkpoint_data,
                           metadata_type, metadata_data
                    FROM checkpoints
                    WHERE thread_id = ? AND checkpoint_ns = ?
                    ORDER BY checkpoint_id DESC LIMIT 1
                    """,
                    (thread_id, checkpoint_ns),
                )

            row = cursor.fetchone()
            if not row:
                return None

            c_id = row["checkpoint_id"]
            p_id = row["parent_checkpoint_id"]
            checkpoint_data: Checkpoint = self.serde.loads_typed(
                (row["checkpoint_type"], row["checkpoint_data"])
            )
            metadata = self.serde.loads_typed(
                (row["metadata_type"], row["metadata_data"])
            )

            # Load channel blobs
            channel_values = self._load_blobs(
                conn, thread_id, checkpoint_ns, checkpoint_data["channel_versions"]
            )

            # Load pending writes
            writes_cursor = conn.execute(
                """
                SELECT task_id, channel, type, data
                FROM checkpoint_writes
                WHERE thread_id = ? AND checkpoint_ns = ? AND checkpoint_id = ?
                ORDER BY idx ASC
                """,
                (thread_id, checkpoint_ns, c_id),
            )
            pending_writes = [
                (
                    w_row["task_id"],
                    w_row["channel"],
                    self.serde.loads_typed((w_row["type"], w_row["data"])),
                )
                for w_row in writes_cursor.fetchall()
            ]

            return CheckpointTuple(
                config={
                    "configurable": {
                        "thread_id": thread_id,
                        "checkpoint_ns": checkpoint_ns,
                        "checkpoint_id": c_id,
                    }
                },
                checkpoint={**checkpoint_data, "channel_values": channel_values},
                metadata=metadata,
                parent_config=(
                    {
                        "configurable": {
                            "thread_id": thread_id,
                            "checkpoint_ns": checkpoint_ns,
                            "checkpoint_id": p_id,
                        }
                    }
                    if p_id
                    else None
                ),
                pending_writes=pending_writes,
            )

        return self._execute_with_retry(_op)

    def list(
        self,
        config: RunnableConfig | None,
        *,
        filter: dict[str, Any] | None = None,
        before: RunnableConfig | None = None,
        limit: int | None = None,
    ) -> Iterator[CheckpointTuple]:
        """List checkpoints matching the criteria."""
        thread_id = config["configurable"]["thread_id"] if config else None
        checkpoint_ns = config["configurable"].get("checkpoint_ns") if config else None
        before_id = get_checkpoint_id(before) if before else None

        def _op(conn: sqlite3.Connection):
            query = "SELECT thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, checkpoint_type, checkpoint_data, metadata_type, metadata_data FROM checkpoints WHERE 1=1"
            params: list[Any] = []
            if thread_id is not None:
                query += " AND thread_id = ?"
                params.append(thread_id)
            if checkpoint_ns is not None:
                query += " AND checkpoint_ns = ?"
                params.append(checkpoint_ns)
            if before_id:
                query += " AND checkpoint_id < ?"
                params.append(before_id)

            query += " ORDER BY checkpoint_id DESC"
            if limit:
                query += " LIMIT ?"
                params.append(limit)

            cursor = conn.execute(query, params)
            rows = cursor.fetchall()

            tuples = []
            for row in rows:
                t_id = row["thread_id"]
                c_ns = row["checkpoint_ns"]
                c_id = row["checkpoint_id"]
                p_id = row["parent_checkpoint_id"]

                metadata = self.serde.loads_typed(
                    (row["metadata_type"], row["metadata_data"])
                )
                if filter and not all(
                    metadata.get(k) == v for k, v in filter.items()
                ):
                    continue

                checkpoint_data: Checkpoint = self.serde.loads_typed(
                    (row["checkpoint_type"], row["checkpoint_data"])
                )
                channel_values = self._load_blobs(
                    conn, t_id, c_ns, checkpoint_data["channel_versions"]
                )

                writes_cursor = conn.execute(
                    """
                    SELECT task_id, channel, type, data
                    FROM checkpoint_writes
                    WHERE thread_id = ? AND checkpoint_ns = ? AND checkpoint_id = ?
                    ORDER BY idx ASC
                    """,
                    (t_id, c_ns, c_id),
                )
                pending_writes = [
                    (
                        w_row["task_id"],
                        w_row["channel"],
                        self.serde.loads_typed((w_row["type"], w_row["data"])),
                    )
                    for w_row in writes_cursor.fetchall()
                ]

                tuples.append(
                    CheckpointTuple(
                        config={
                            "configurable": {
                                "thread_id": t_id,
                                "checkpoint_ns": c_ns,
                                "checkpoint_id": c_id,
                            }
                        },
                        checkpoint={**checkpoint_data, "channel_values": channel_values},
                        metadata=metadata,
                        parent_config=(
                            {
                                "configurable": {
                                    "thread_id": t_id,
                                    "checkpoint_ns": c_ns,
                                    "checkpoint_id": p_id,
                                }
                            }
                            if p_id
                            else None
                        ),
                        pending_writes=pending_writes,
                    )
                )
            return tuples

        items = self._execute_with_retry(_op)
        for item in items:
            yield item

    def put(
        self,
        config: RunnableConfig,
        checkpoint: Checkpoint,
        metadata: CheckpointMetadata,
        new_versions: ChannelVersions,
    ) -> RunnableConfig:
        """Persist a checkpoint and channel blobs to SQLite."""
        thread_id: str = config["configurable"]["thread_id"]
        checkpoint_ns: str = config["configurable"].get("checkpoint_ns", "")
        parent_id = config["configurable"].get("checkpoint_id")

        c = checkpoint.copy()
        values: dict[str, Any] = c.pop("channel_values", {})

        c_type, c_bytes = self.serde.dumps_typed(c)
        m_type, m_bytes = self.serde.dumps_typed(
            get_checkpoint_metadata(config, metadata)
        )

        def _op(conn: sqlite3.Connection):
            conn.execute("BEGIN IMMEDIATE;")
            try:
                # 1. Upsert channel blobs
                for k, v in new_versions.items():
                    if k in values:
                        b_type, b_bytes = self.serde.dumps_typed(values[k])
                    else:
                        b_type, b_bytes = "empty", b""
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO checkpoint_blobs
                        (thread_id, checkpoint_ns, channel, version, type, data)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (thread_id, checkpoint_ns, k, str(v), b_type, b_bytes),
                    )

                # 2. Insert checkpoint
                conn.execute(
                    """
                    INSERT OR REPLACE INTO checkpoints
                    (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id,
                     checkpoint_type, checkpoint_data, metadata_type, metadata_data)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        thread_id,
                        checkpoint_ns,
                        checkpoint["id"],
                        parent_id,
                        c_type,
                        c_bytes,
                        m_type,
                        m_bytes,
                    ),
                )
                conn.execute("COMMIT;")
            except Exception:
                conn.execute("ROLLBACK;")
                raise

        self._execute_with_retry(_op)

        return {
            "configurable": {
                "thread_id": thread_id,
                "checkpoint_ns": checkpoint_ns,
                "checkpoint_id": checkpoint["id"],
            }
        }

    def put_writes(
        self,
        config: RunnableConfig,
        writes: Sequence[tuple[str, Any]],
        task_id: str,
        task_path: str = "",
    ) -> None:
        """Persist intermediate writes to SQLite."""
        thread_id = config["configurable"]["thread_id"]
        checkpoint_ns = config["configurable"].get("checkpoint_ns", "")
        checkpoint_id = config["configurable"]["checkpoint_id"]

        def _op(conn: sqlite3.Connection):
            conn.execute("BEGIN IMMEDIATE;")
            try:
                for idx, (channel, value) in enumerate(writes):
                    write_idx = WRITES_IDX_MAP.get(channel, idx)
                    v_type, v_bytes = self.serde.dumps_typed(value)
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO checkpoint_writes
                        (thread_id, checkpoint_ns, checkpoint_id, task_id, idx, channel, type, data, task_path)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            thread_id,
                            checkpoint_ns,
                            checkpoint_id,
                            task_id,
                            write_idx,
                            channel,
                            v_type,
                            v_bytes,
                            task_path,
                        ),
                    )
                conn.execute("COMMIT;")
            except Exception:
                conn.execute("ROLLBACK;")
                raise

        self._execute_with_retry(_op)

    def delete_thread(self, thread_id: str) -> None:
        """Purge all checkpoints and data for a given thread."""
        def _op(conn: sqlite3.Connection):
            conn.execute("BEGIN IMMEDIATE;")
            try:
                conn.execute("DELETE FROM checkpoints WHERE thread_id = ?", (thread_id,))
                conn.execute("DELETE FROM checkpoint_blobs WHERE thread_id = ?", (thread_id,))
                conn.execute("DELETE FROM checkpoint_writes WHERE thread_id = ?", (thread_id,))
                conn.execute("COMMIT;")
            except Exception:
                conn.execute("ROLLBACK;")
                raise

        self._execute_with_retry(_op)

    # Async implementations
    async def aget_tuple(self, config: RunnableConfig) -> CheckpointTuple | None:
        return await asyncio.to_thread(self.get_tuple, config)

    async def alist(
        self,
        config: RunnableConfig | None,
        *,
        filter: dict[str, Any] | None = None,
        before: RunnableConfig | None = None,
        limit: int | None = None,
    ) -> AsyncIterator[CheckpointTuple]:
        items = await asyncio.to_thread(
            lambda: list(self.list(config, filter=filter, before=before, limit=limit))
        )
        for item in items:
            yield item

    async def aput(
        self,
        config: RunnableConfig,
        checkpoint: Checkpoint,
        metadata: CheckpointMetadata,
        new_versions: ChannelVersions,
    ) -> RunnableConfig:
        return await asyncio.to_thread(self.put, config, checkpoint, metadata, new_versions)

    async def aput_writes(
        self,
        config: RunnableConfig,
        writes: Sequence[tuple[str, Any]],
        task_id: str,
        task_path: str = "",
    ) -> None:
        return await asyncio.to_thread(self.put_writes, config, writes, task_id, task_path)

    async def adelete_thread(self, thread_id: str) -> None:
        return await asyncio.to_thread(self.delete_thread, thread_id)

    def get_next_version(self, current: str | None, channel: None) -> str:
        """Compute incrementing version string for channels."""
        if current is None:
            current_v = 0
        elif isinstance(current, int):
            current_v = current
        else:
            try:
                current_v = int(str(current).split(".")[0])
            except ValueError:
                current_v = 0
        next_v = current_v + 1
        next_h = random.random()
        return f"{next_v:032}.{next_h:016}"


def get_checkpointer(db_path: Optional[str] = None) -> SqliteCheckpointSaver:
    """Get or create the singleton SQLite checkpoint saver.
    
    Uses `CHECKPOINT_DB_PATH` from settings/environment, falling back to
    `./finnovax_checkpoints.db`.
    """
    global _checkpointer_instance
    if db_path is not None:
        return SqliteCheckpointSaver(db_path=db_path)

    with _checkpointer_lock:
        if _checkpointer_instance is None:
            configured_path = getattr(settings, "checkpoint_db_path", "./finnovax_checkpoints.db")
            _checkpointer_instance = SqliteCheckpointSaver(db_path=configured_path)
    return _checkpointer_instance


def reset_checkpointer() -> None:
    """Reset the singleton instance (for testing)."""
    global _checkpointer_instance
    with _checkpointer_lock:
        _checkpointer_instance = None
