"""SQLAlchemy ORM model for normalized financial data records.

Each row represents ONE financial metric extracted from ONE document for ONE period.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    String, Numeric, Date, DateTime, Float, Text,
    ForeignKey, func
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class FinancialDataRecord(Base):
    """One financial metric extracted from one document for one period."""

    __tablename__ = "financial_data"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    document_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    chunk_id: Mapped[str | None] = mapped_column(String(64), nullable=True)

    # Entity and period
    entity_name: Mapped[str] = mapped_column(String(255), nullable=False)
    period_label: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    period_start: Mapped[date | None] = mapped_column(Date, nullable=True)
    period_end: Mapped[date | None] = mapped_column(Date, nullable=True)

    # Canonical field from the defined enum
    field_name: Mapped[str] = mapped_column(String(64), nullable=False, index=True)

    # The actual numeric value — stored as high-precision Decimal
    value: Mapped[Decimal] = mapped_column(Numeric(precision=20, scale=4), nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False, default="USD")

    # Provenance (source tracing)
    source_page: Mapped[int | None] = mapped_column(nullable=True)
    source_sheet: Mapped[str | None] = mapped_column(String(128), nullable=True)
    source_row: Mapped[str | None] = mapped_column(String(512), nullable=True)
    extraction_method: Mapped[str] = mapped_column(
        String(32), nullable=False, default="table_parse"
    )  # "table_parse" | "llm_assisted" | "csv_direct"
    confidence: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    def __repr__(self) -> str:
        return (
            f"<FinancialDataRecord {self.entity_name} | {self.period_label} | "
            f"{self.field_name}={self.value} {self.unit}>"
        )
