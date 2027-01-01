"""Financial Data Normalizer — orchestrates extraction pipeline.

Pipeline:
  ParsedDocument → detect tables/rows → map fields → parse values
                 → FinancialDataRecord → PostgreSQL
"""

import logging
import uuid
from decimal import Decimal
from typing import Optional

from app.extraction.field_mapper import map_label_to_field, map_label_to_field_llm, CANONICAL_FIELDS
from app.extraction.value_parser import parse_numeric_value, detect_unit_from_header

logger = logging.getLogger(__name__)


class ExtractionResult:
    """Result of extracting one financial record."""

    def __init__(
        self,
        document_id: str,
        chunk_id: Optional[str],
        entity_name: str,
        period_label: str,
        field_name: str,
        value: Decimal,
        unit: str,
        source_page: Optional[int],
        source_sheet: Optional[str],
        source_row: str,
        extraction_method: str,
        confidence: float,
    ):
        self.id = str(uuid.uuid4())
        self.document_id = document_id
        self.chunk_id = chunk_id
        self.entity_name = entity_name
        self.period_label = period_label
        self.field_name = field_name
        self.value = value
        self.unit = unit
        self.source_page = source_page
        self.source_sheet = source_sheet
        self.source_row = source_row
        self.extraction_method = extraction_method
        self.confidence = confidence

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "document_id": self.document_id,
            "chunk_id": self.chunk_id,
            "entity_name": self.entity_name,
            "period_label": self.period_label,
            "field_name": self.field_name,
            "value": str(self.value),
            "unit": self.unit,
            "source_page": self.source_page,
            "source_sheet": self.source_sheet,
            "source_row": self.source_row,
            "extraction_method": self.extraction_method,
            "confidence": self.confidence,
        }


class FinancialDataNormalizer:
    """Extracts and normalizes financial data from parsed document content."""

    def __init__(self, llm_service=None):
        """
        Args:
            llm_service: Optional LLM service for field label fallback.
                         If None, unmatched labels are silently skipped.
        """
        self.llm_service = llm_service

    # ------------------------------------------------------------------
    # CSV extraction
    # ------------------------------------------------------------------
    async def extract_from_csv(
        self,
        rows: list[dict],
        document_id: str,
        entity_name: str,
        period_label: str,
        unit_hint: Optional[str] = None,
        chunk_id: Optional[str] = None,
    ) -> list[ExtractionResult]:
        """Universal CSV financial data extractor.

        Handles:
          (A) Standard financial statement CSVs: {canonical_field, value, unit, label, ...}
          (B) Label/Value pairs: {label: "Total Revenue", value: "125000000"}
          (C) Structured accounting tables: {Category: "...", Item: "...", Amount_INR_Crores: "..."}
          (D) Multi-period columnar: {Metric: "Revenue", FY2025: "240893", FY2024: "225458"}
          (E) Multi-period row format: filters by period_label column
        """
        import re as _re
        if not rows:
            return []

        col_names = list(rows[0].keys())
        col_lower_map = {c.lower().strip(): c for c in col_names}

        LABEL_KEYS = {
            "label", "field", "item", "description", "category", "line item", "line_item",
            "metric", "particulars", "head", "account", "account_name", "sr", "sno", "sr. no",
            "sr.no", "no", "#", "sl.no", "statement_item", "financial_metric",
        }

        METADATA_KEYS = {
            "entity", "entity_name", "company", "company_name", "period", "period_label",
            "fiscal_year", "reporting_period", "period_start", "period_end", "currency",
            "currency_base", "unit", "scale", "currency_unit", "source_document", "source_page",
            "data_status", "confidence", "classification", "transaction_id", "date",
            "business_unit", "geography", "service_line", "transaction_type", "month",
            "headcount", "id", "risk_flag", "yoy_growth_cc", "margin_pct", "utilization_pct",
            "collection_days", "revenue_share_pct",
        }

        # ---------------------------------------------------------------
        # COLUMN-NAME ALIAS MAP
        # Maps column header patterns → canonical financial field names.
        # Used for wide-format operational CSVs where each column IS a
        # financial field (e.g. revenue_inr, revenue_usd, net_profit_inr).
        # ---------------------------------------------------------------
        COLUMN_ALIASES: dict[str, str] = {
            # Revenue variants
            "revenue_inr": "revenue",
            "revenue_usd": "revenue",
            "revenue_gbp": "revenue",
            "revenue_eur": "revenue",
            "revenue_amount": "revenue",
            "total_revenue": "revenue",
            "total_revenue_inr": "revenue",
            "net_revenue": "revenue",
            "net_sales": "revenue",
            # Operating profit / EBIT
            "operating_profit_inr": "operating_profit",
            "operating_profit_amount": "operating_profit",
            "ebit_inr": "ebit",
            "ebit_amount": "ebit",
            # Net income
            "net_profit_inr": "net_income",
            "net_income_inr": "net_income",
            "profit_after_tax": "net_income",
            "pat_inr": "net_income",
            # EBITDA
            "ebitda_inr": "ebitda",
            "ebitda_amount": "ebitda",
            # Gross profit
            "gross_profit_inr": "gross_profit",
            "gross_margin_amount": "gross_profit",
        }

        # ---------------------------------------------------------------
        # DETECT WIDE-OPERATIONAL FORMAT (aggregation path)
        # If the CSV has multiple rows per segment/quarter and one of the
        # columns maps to a canonical field via COLUMN_ALIASES, aggregate
        # all numeric values in that column (filtered by fiscal_year if
        # available) and return a single ExtractionResult per field.
        # ---------------------------------------------------------------
        col_lower_set = set(col_lower_map.keys())
        alias_hits = {
            col_lower_map[col_lower]: COLUMN_ALIASES[col_lower]
            for col_lower in col_lower_set
            if col_lower in COLUMN_ALIASES
        }

        # Identify fiscal-year / period filter column
        period_filter_col = None
        for k in ["fiscal_year", "year", "fy", "period", "period_label", "reporting_period"]:
            if k in col_lower_map:
                period_filter_col = col_lower_map[k]
                break

        if alias_hits:
            # This is a wide-operational CSV — aggregate column totals
            aggregated: dict[str, float] = {f: 0.0 for f in alias_hits.values()}
            row_count = 0
            target_yr = _re.search(r'20[1-3]\d', period_label) if period_label else None

            for row in rows:
                # Filter by fiscal year if column exists
                if period_filter_col and target_yr:
                    row_fy = str(row.get(period_filter_col, "")).strip()
                    row_yr = _re.search(r'20[1-3]\d', row_fy)
                    if row_yr and row_yr.group(0) != target_yr.group(0):
                        continue

                row_count += 1
                for orig_col, canon_field in alias_hits.items():
                    raw = str(row.get(orig_col, "")).strip()
                    parsed_val, _, _ = parse_numeric_value(raw, unit_hint)
                    if parsed_val is not None:
                        aggregated[canon_field] += float(parsed_val)

            if row_count > 0:
                # Detect unit from column name (e.g. revenue_inr → inr)
                agg_results = []
                for orig_col, canon_field in alias_hits.items():
                    total = aggregated[canon_field]
                    if total == 0.0:
                        continue
                    # Guess unit from column suffix
                    col_suffix = orig_col.rsplit("_", 1)[-1].lower()
                    inferred_unit = unit_hint or (col_suffix if col_suffix not in ("inr", "usd", "gbp", "eur") else col_suffix.upper())
                    result = ExtractionResult(
                        document_id=document_id,
                        chunk_id=chunk_id,
                        entity_name=entity_name,
                        period_label=period_label,
                        field_name=canon_field,
                        value=Decimal(str(round(total, 4))),
                        unit=inferred_unit or "",
                        source_page=None,
                        source_sheet=None,
                        source_row=f"aggregated from {row_count} rows (col={orig_col})",
                        extraction_method="csv_column_aggregate",
                        confidence=0.75,
                    )
                    agg_results.append(result)

                logger.info(
                    "CSV wide-operational format detected: aggregated %d fields from %d rows (doc=%s, period=%s)",
                    len(agg_results), row_count, document_id, period_label,
                )
                return agg_results
            # If no rows matched the period, fall through to standard parsing

        # 1. Identify key columns across schema
        canon_col = None
        for k in ["canonical_field", "canonical_name", "field_name", "canonical", "metric_name"]:
            if k in col_lower_map:
                canon_col = col_lower_map[k]
                break

        val_col = None
        for k in ["value", "amount", "amt", "val", "reported_value", "raw_value", "balance", "total", "net", "actual"]:
            if k in col_lower_map:
                val_col = col_lower_map[k]
                break
        if not val_col:
            for k, orig in col_lower_map.items():
                if k not in METADATA_KEYS and any(term in k for term in ("amount", "value", "val", "balance")):
                    val_col = orig
                    break

        label_col = None
        for k in ["label", "item", "line_item", "line item", "particulars", "description", "metric", "account", "head", "category"]:
            if k in col_lower_map:
                label_col = col_lower_map[k]
                break

        unit_col = None
        for k in ["unit", "currency_unit", "scale"]:
            if k in col_lower_map:
                unit_col = col_lower_map[k]
                break

        period_col = None
        for k in ["period", "period_label", "fiscal_year", "reporting_period"]:
            if k in col_lower_map:
                period_col = col_lower_map[k]
                break

        def _looks_like_period_col(k: str) -> bool:
            return bool(_re.search(r'(?i)(fy|q[1-4])?\s*20[1-3]\d', k.strip()))

        period_cols = [k for k in col_names if _looks_like_period_col(k) and k.lower().strip() not in METADATA_KEYS]

        results = []
        for row in rows:
            # --- Period filtering for row-based multi-period files ---
            if period_col and period_label and period_label.lower() != "unknown":
                row_p = str(row.get(period_col, "")).strip().upper()
                target_p = period_label.strip().upper()
                if row_p:
                    yr_target = _re.search(r'20[1-3]\d', target_p)
                    yr_row = _re.search(r'20[1-3]\d', row_p)
                    if yr_target and yr_row and yr_target.group(0) != yr_row.group(0):
                        continue

            # --- Canonical field / Label detection ---
            direct_field = None
            if canon_col:
                c_val = str(row.get(canon_col, "")).strip().lower()
                if c_val in CANONICAL_FIELDS:
                    direct_field = c_val
                else:
                    m = map_label_to_field(c_val)
                    if m:
                        direct_field = m

            label = ""
            if label_col:
                label = str(row.get(label_col, "")).strip()
            if not label:
                for k, v in row.items():
                    k_clean = k.lower().strip()
                    if k_clean in LABEL_KEYS and str(v).strip():
                        label = str(v).strip()
                        break
            if not label and direct_field:
                label = direct_field
            if not label:
                for k, v in row.items():
                    k_clean = k.lower().strip()
                    if k_clean not in METADATA_KEYS:
                        s = str(v).strip()
                        if s and not _re.match(r'^[\d,.\-\(\)%\s]+$', s):
                            label = s
                            break
            if not label and not direct_field:
                continue

            # --- Raw Value detection ---
            raw_value = None
            if period_cols:
                period_yr = _re.search(r'20[1-3]\d', period_label)
                matched_col = None
                for col in period_cols:
                    if col.strip().upper() == period_label.strip().upper():
                        matched_col = col
                        break
                if matched_col is None and period_yr:
                    for col in period_cols:
                        if period_yr.group(0) in col:
                            matched_col = col
                            break
                if matched_col is None:
                    matched_col = period_cols[0]
                val_str = str(row.get(matched_col, "")).strip()
                raw_value = val_str if val_str else None
            elif val_col:
                v = str(row.get(val_col, "")).strip()
                raw_value = v if v else None
            else:
                for k, v in row.items():
                    k_clean = k.lower().strip()
                    if k_clean not in METADATA_KEYS and k_clean not in LABEL_KEYS:
                        s = str(v).strip()
                        if s:
                            raw_value = s
                            break

            if raw_value is None:
                continue

            # --- Unit hint detection ---
            row_unit = unit_hint
            if unit_col and row.get(unit_col):
                row_unit = str(row.get(unit_col)).strip()
            elif val_col:
                u = detect_unit_from_header(val_col)
                if u:
                    row_unit = u

            result = await self._process_row(
                label=label,
                raw_value=str(raw_value),
                document_id=document_id,
                entity_name=entity_name,
                period_label=period_label,
                unit_hint=row_unit,
                chunk_id=chunk_id,
                source_sheet=None,
                source_page=None,
                method="csv_direct",
                direct_field_name=direct_field,
            )
            if result:
                results.append(result)

        reconciled = self._reconcile_records(results)
        logger.info(
            "CSV extraction: %d records from %d rows (doc=%s, period=%s)",
            len(reconciled), len(rows), document_id, period_label,
        )
        return reconciled


    # ------------------------------------------------------------------
    # Excel extraction
    # ------------------------------------------------------------------
    async def extract_from_excel(
        self,
        sheets: dict[str, list[list]],
        document_id: str,
        entity_name: str,
        period_label: str,
        chunk_id: Optional[str] = None,
    ) -> list[ExtractionResult]:
        """Extract from Excel sheets: {sheet_name: [[row_cells], ...]}."""
        results = []
        for sheet_name, rows in sheets.items():
            # Detect unit from first few rows (header)
            unit_hint = None
            for row in rows[:5]:
                joined = " ".join(str(c) for c in row if c is not None)
                unit_hint = detect_unit_from_header(joined)
                if unit_hint:
                    break

            for row_idx, row in enumerate(rows):
                if not row or len(row) < 2:
                    continue

                # Filter out None cells
                cells = [str(c).strip() for c in row if c is not None and str(c).strip() != ""]
                if len(cells) < 2:
                    continue

                # Try (cell 0, cell 1) first
                matched = False
                label_candidates = []
                if len(cells) >= 2:
                    label_candidates.append((cells[0], cells[1]))
                if len(cells) >= 3:
                    label_candidates.append((cells[1], cells[2]))
                    label_candidates.append((cells[0], cells[2]))

                for lbl, val in label_candidates:
                    field = map_label_to_field(lbl)
                    if field:
                        result = await self._process_row(
                            label=lbl,
                            raw_value=val,
                            document_id=document_id,
                            entity_name=entity_name,
                            period_label=period_label,
                            unit_hint=unit_hint,
                            chunk_id=chunk_id,
                            source_sheet=sheet_name,
                            source_page=None,
                            method="table_parse",
                        )
                        if result:
                            results.append(result)
                            matched = True
                            break

                # If no direct regex match, fallback to checking if cells[0] has numbers in cells[1]
                if not matched and len(cells) >= 2:
                    result = await self._process_row(
                        label=cells[0],
                        raw_value=cells[1],
                        document_id=document_id,
                        entity_name=entity_name,
                        period_label=period_label,
                        unit_hint=unit_hint,
                        chunk_id=chunk_id,
                        source_sheet=sheet_name,
                        source_page=None,
                        method="table_parse",
                    )
                    if result:
                        results.append(result)

        reconciled = self._reconcile_records(results)
        logger.info(
            "Excel extraction: %d records (doc=%s, period=%s)",
            len(reconciled), document_id, period_label,
        )
        return reconciled

    # ------------------------------------------------------------------
    # DOCX extraction
    # ------------------------------------------------------------------
    async def extract_from_docx(
        self,
        tables: list[list[list[str]]],
        paragraphs: list[str],
        document_id: str,
        entity_name: str,
        period_label: str,
        chunk_id: Optional[str] = None,
    ) -> list[ExtractionResult]:
        """Extract structured financial data from DOCX tables and paragraphs.
        
        Deterministic table parse first, then deterministic paragraph lines,
        then LLM fallback for any missing key canonical fields.
        """
        results: list[ExtractionResult] = []

        # 1. Deterministic table extraction
        for table_idx, table in enumerate(tables):
            for row_idx, row in enumerate(table):
                cells = [str(c).strip() for c in row if c is not None and str(c).strip() != ""]
                if len(cells) < 2:
                    continue

                candidates = []
                if len(cells) >= 2:
                    candidates.append((cells[0], cells[1]))
                if len(cells) >= 3:
                    candidates.append((cells[1], cells[2]))
                    candidates.append((cells[0], cells[2]))

                matched = False
                for lbl, val in candidates:
                    field = map_label_to_field(lbl)
                    if field:
                        res = await self._process_row(
                            label=lbl,
                            raw_value=val,
                            document_id=document_id,
                            entity_name=entity_name,
                            period_label=period_label,
                            unit_hint=None,
                            chunk_id=chunk_id,
                            source_sheet=f"Table {table_idx + 1}",
                            source_page=1,
                            method="docx_table",
                        )
                        if res:
                            results.append(res)
                            matched = True
                            break

                if not matched and len(cells) >= 2:
                    res = await self._process_row(
                        label=cells[0],
                        raw_value=cells[1],
                        document_id=document_id,
                        entity_name=entity_name,
                        period_label=period_label,
                        unit_hint=None,
                        chunk_id=chunk_id,
                        source_sheet=f"Table {table_idx + 1}",
                        source_page=1,
                        method="docx_table",
                    )
                    if res:
                        results.append(res)

        # 2. Deterministic paragraph text extraction
        full_text = "\n".join(paragraphs)
        det_pairs = self._extract_deterministic_lines(full_text)
        for lbl, val in det_pairs:
            field = map_label_to_field(lbl)
            if field:
                res = await self._process_row(
                    label=lbl,
                    raw_value=val,
                    document_id=document_id,
                    entity_name=entity_name,
                    period_label=period_label,
                    unit_hint=None,
                    chunk_id=chunk_id,
                    source_sheet=None,
                    source_page=1,
                    method="text_deterministic",
                )
                if res:
                    results.append(res)

        # 3. LLM fallback for missing canonical fields if necessary
        reconciled = self._reconcile_records(results)
        from app.extraction.field_mapper import CANONICAL_FIELDS
        extracted_fields = {r.field_name for r in reconciled}
        missing_fields = [f for f in CANONICAL_FIELDS if f not in extracted_fields]

        # Only run slow LLM fallback if deterministic extraction yielded fewer than 4 fields
        key_missing = [f for f in ["revenue", "net_income", "total_assets", "total_equity", "operating_profit", "total_debt"] if f not in extracted_fields]
        if len(extracted_fields) < 4 and key_missing and full_text.strip():
            logger.info("Attempting LLM fallback for missing fields in DOCX: %s", key_missing)
            llm_results = await self.extract_from_text_llm(
                text_content=full_text,
                document_id=document_id,
                entity_name=entity_name,
                period_label=period_label,
                fields_to_extract=missing_fields,
            )
            reconciled = self._reconcile_records(reconciled + llm_results)

        logger.info(
            "DOCX extraction: %d records (doc=%s, period=%s)",
            len(reconciled), document_id, period_label,
        )
        return reconciled

    # ------------------------------------------------------------------
    # Text / PDF extraction (Deterministic first, then LLM fallback)
    # ------------------------------------------------------------------
    async def extract_from_text(
        self,
        text_content: str,
        document_id: str,
        entity_name: str,
        period_label: str,
        tables: Optional[list[list[list[str]]]] = None,
        chunk_id: Optional[str] = None,
    ) -> list[ExtractionResult]:
        """Extract structured financial data from text/PDF.
        
        Strategy:
          1. Deterministic table parsing (if tables present from PDF)
          2. Deterministic line/regex parsing from text
          3. LLM extraction fallback ONLY for fields not yet extracted
          4. Reconcile duplicates: table > deterministic text > LLM
        """
        results: list[ExtractionResult] = []

        # 1. Deterministic tables
        if tables:
            for table_idx, table in enumerate(tables):
                for row in table:
                    cells = [str(c).strip() for c in row if c is not None and str(c).strip() != ""]
                    if len(cells) < 2:
                        continue
                    candidates = [(cells[0], cells[1])]
                    if len(cells) >= 3:
                        candidates.append((cells[1], cells[2]))
                        candidates.append((cells[0], cells[2]))
                    for lbl, val in candidates:
                        field = map_label_to_field(lbl)
                        if field:
                            res = await self._process_row(
                                label=lbl,
                                raw_value=val,
                                document_id=document_id,
                                entity_name=entity_name,
                                period_label=period_label,
                                unit_hint=None,
                                chunk_id=chunk_id,
                                source_sheet=f"Table {table_idx + 1}",
                                source_page=None,
                                method="table_parse",
                            )
                            if res:
                                results.append(res)
                                break

        # 2. Deterministic text lines
        det_pairs = self._extract_deterministic_lines(text_content)
        for lbl, val in det_pairs:
            field = map_label_to_field(lbl)
            if field:
                res = await self._process_row(
                    label=lbl,
                    raw_value=val,
                    document_id=document_id,
                    entity_name=entity_name,
                    period_label=period_label,
                    unit_hint=None,
                    chunk_id=chunk_id,
                    source_sheet=None,
                    source_page=None,
                    method="text_deterministic",
                )
                if res:
                    results.append(res)

        reconciled = self._reconcile_records(results)

        # 3. LLM fallback for missing fields
        from app.extraction.field_mapper import CANONICAL_FIELDS
        extracted_fields = {r.field_name for r in reconciled}
        missing_fields = [f for f in CANONICAL_FIELDS if f not in extracted_fields]

        # Only run slow LLM fallback if deterministic extraction yielded fewer than 4 fields
        key_missing = [f for f in ["revenue", "net_income", "total_assets", "total_equity", "operating_profit", "total_debt"] if f not in extracted_fields]
        if len(extracted_fields) < 4 and key_missing and text_content.strip():
            logger.info("Attempting LLM extraction for missing fields: %s", key_missing)
            llm_results = await self.extract_from_text_llm(
                text_content=text_content,
                document_id=document_id,
                entity_name=entity_name,
                period_label=period_label,
                fields_to_extract=missing_fields,
            )
            reconciled = self._reconcile_records(reconciled + llm_results)

        logger.info(
            "Text/PDF extraction: %d records (doc=%s, period=%s)",
            len(reconciled), document_id, period_label,
        )
        return reconciled

    def _extract_deterministic_lines(self, text: str) -> list[tuple[str, str]]:
        """Extract candidate (label, raw_value) pairs from plain/PDF text using regex."""
        import re
        pairs = []
        val_pat = r"([$€£¥₹]?\s*[-+]?\(?[0-9][0-9,.]*\)?\s*(?:crores?|lakhs?|million|billion|thousand|mn|bn|cr|[KkMmBb%])?\b)"
        lines = [ln.strip() for ln in text.split("\n")]
        for idx, line in enumerate(lines):
            if not line or len(line) < 2:
                continue

            # 1. Explicit delimiter: key: value, key = value, key | value, key \t value
            m = re.match(rf"^([A-Za-z][A-Za-z\s&'/().-]{{1,65}}?)\s*[:=\t|]\s*{val_pat}", line)
            if m:
                pairs.append((m.group(1).strip(), m.group(2).strip()))
                continue

            # 2. Space-aligned PDF columns: "Total Revenue     $125,000,000" (2+ spaces before number)
            m_space = re.match(rf"^([A-Za-z][A-Za-z\s&'/().-]{{2,60}}?)\s{{2,}}{val_pat}", line)
            if m_space:
                pairs.append((m_space.group(1).strip(), m_space.group(2).strip()))
                continue

            # 3. Trailing space-separated metric at end of line: "Total Revenue $125,000,000"
            m_tail = re.match(rf"^([A-Za-z][A-Za-z\s&'/()-]{{2,55}}?)\s+([$€£¥₹]\s*[-+]?\(?[0-9][0-9,.]*\)?(?:\s*(?:crores?|lakhs?|million|billion|thousand|mn|bn|cr|[KkMmBb]))?)$", line, re.IGNORECASE)
            if m_tail:
                pairs.append((m_tail.group(1).strip(), m_tail.group(2).strip()))
                continue

            # 4. Inline phrases: "Total Revenue reached $125,000,000" or "Gross Profit of $73M"
            m2 = re.search(rf"\b([A-Za-z\s&'/()-]{{3,50}}?)\s+(?:reached|was|stood at|of|is|totaled)\s+{val_pat}", line, re.IGNORECASE)
            if m2:
                pairs.append((m2.group(1).strip(), m2.group(2).strip()))
                continue

            # 5. Adjacent-line PDF table layout: label on line i, standalone numeric value on line i+1
            if idx + 1 < len(lines) and re.fullmatch(r"[A-Za-z][A-Za-z\s&'/().-]{2,55}", line):
                nxt = lines[idx + 1]
                if re.fullmatch(val_pat, nxt, re.IGNORECASE) and any(ch.isdigit() for ch in nxt):
                    pairs.append((line, nxt))

        return pairs

    def _reconcile_records(self, records: list[ExtractionResult]) -> list[ExtractionResult]:
        """Reconcile duplicate field extractions.
        Priority:
          1. structured table (table_parse, csv_direct, docx_table) [weight=30]
          2. deterministic text extraction (text_deterministic)      [weight=20]
          3. LLM extraction (llm_assisted, llm_unstructured)        [weight=10]
        """
        priority_map = {
            "table_parse": 30,
            "csv_direct": 30,
            "docx_table": 30,
            "text_deterministic": 20,
            "llm_assisted": 10,
            "llm_unstructured": 10,
        }
        by_field: dict[str, ExtractionResult] = {}
        for r in records:
            if not r or not r.field_name:
                continue
            cur = by_field.get(r.field_name)
            if cur is None:
                by_field[r.field_name] = r
            else:
                cur_score = priority_map.get(cur.extraction_method, 0) + cur.confidence
                new_score = priority_map.get(r.extraction_method, 0) + r.confidence
                if new_score > cur_score:
                    by_field[r.field_name] = r

        return list(by_field.values())

    # ------------------------------------------------------------------
    # Generic table extraction (for PDF/DOCX tables)
    # ------------------------------------------------------------------
    async def extract_from_table(
        self,
        table_rows: list[tuple[str, str]],
        document_id: str,
        entity_name: str,
        period_label: str,
        source_page: Optional[int] = None,
        source_sheet: Optional[str] = None,
        unit_hint: Optional[str] = None,
        chunk_id: Optional[str] = None,
    ) -> list[ExtractionResult]:
        """Extract from generic (label, value) row tuples."""
        results = []
        for label, raw_value in table_rows:
            result = await self._process_row(
                label=label,
                raw_value=raw_value,
                document_id=document_id,
                entity_name=entity_name,
                period_label=period_label,
                unit_hint=unit_hint,
                chunk_id=chunk_id,
                source_sheet=source_sheet,
                source_page=source_page,
                method="table_parse",
            )
            if result:
                results.append(result)
        return self._reconcile_records(results)

    # ------------------------------------------------------------------
    # Internal row processor
    # ------------------------------------------------------------------
    async def _process_row(
        self,
        label: str,
        raw_value: str,
        document_id: str,
        entity_name: str,
        period_label: str,
        unit_hint: Optional[str],
        chunk_id: Optional[str],
        source_sheet: Optional[str],
        source_page: Optional[int],
        method: str,
        direct_field_name: Optional[str] = None,
    ) -> Optional[ExtractionResult]:
        """Map a label to a canonical field and parse the value."""
        # 1. Deterministic field mapping
        if direct_field_name and direct_field_name in CANONICAL_FIELDS:
            field_name = direct_field_name
        else:
            field_name = map_label_to_field(label)
        actual_method = method

        # 2. LLM fallback
        if field_name is None and self.llm_service is not None:
            field_name = await map_label_to_field_llm(label, self.llm_service)
            actual_method = "llm_assisted"

        if field_name is None:
            return None  # Skip unmapped rows

        # 3. Parse numeric value
        value, unit, confidence = parse_numeric_value(raw_value, unit_hint)

        if value is None:
            logger.debug("Could not parse value for field '%s', raw='%s'", field_name, raw_value)
            return None

        return ExtractionResult(
            document_id=document_id,
            chunk_id=chunk_id,
            entity_name=entity_name,
            period_label=period_label,
            field_name=field_name,
            value=value,
            unit=unit or "USD",
            source_page=source_page,
            source_sheet=source_sheet,
            source_row=label,
            extraction_method=actual_method,
            confidence=confidence,
        )

    async def extract_from_text_llm(
        self,
        text_content: str,
        document_id: str,
        entity_name: str,
        period_label: str,
        fields_to_extract: Optional[list[str]] = None,
    ) -> list[ExtractionResult]:
        """Extract structured financial data from raw unstructured text using LLM."""
        import json
        from app.core.llm_service import get_llm, safe_ainvoke_structured
        from langchain_core.messages import HumanMessage, SystemMessage
        from app.extraction.field_mapper import CANONICAL_FIELDS
        
        target_fields = fields_to_extract if fields_to_extract else CANONICAL_FIELDS
        prompt = (
            f"You are a financial data extraction AI. Extract key financial metrics from the provided text.\n"
            f"Map the metrics strictly to the following canonical keys if present: {', '.join(target_fields)}.\n"
            f"If a metric is not found, omit it. Ensure the values are raw numbers (e.g. 1000000 instead of 1M). "
            f"Ignore currency symbols or commas in the values.\n"
            f"Respond ONLY with a valid JSON object where keys are the canonical fields and values are the extracted numbers.\n\n"
            f"Text to analyze:\n{text_content[:10000]}"
        )
        
        from app.core.config import settings
        if not settings.google_api_key or settings.google_api_key.lower() in ("test_key", "dummy", "placeholder"):
            logger.info("Skipping LLM unstructured extraction: no valid GOOGLE_API_KEY configured.")
            return []

        try:
            import asyncio
            from app.core.llm_service import get_google_model_candidates, record_llm_failure, clear_llm_cooldown
            messages = [
                SystemMessage(content="You are a precise financial extraction assistant. Output strictly JSON."),
                HumanMessage(content=prompt)
            ]
            candidates = get_google_model_candidates() if settings.llm_provider.lower() == "google" else [settings.llm_model]
            response = None
            last_exc: Exception | None = None
            for model_name in candidates:
                try:
                    llm = get_llm(model_name=model_name)
                    response = await asyncio.wait_for(llm.ainvoke(messages), timeout=15.0)
                    clear_llm_cooldown(model_name)
                    break
                except Exception as exc:
                    last_exc = exc
                    record_llm_failure(exc, model_name)
            if response is None:
                raise last_exc or RuntimeError("All LLM models failed for extraction")
            content = (response.content if isinstance(response.content, str) else str(response.content)).strip()
            
            if content.startswith("```json"):
                content = content[7:]
            if content.startswith("```"):
                content = content[3:]
            if content.endswith("```"):
                content = content[:-3]
                
            extracted_data = json.loads(content.strip())
            
            # Detect unit hint from text header (e.g. "₹ in Crores", "in Millions", "in thousands")
            import re as _re
            sample_text = text_content[:5000]
            detected_unit = detect_unit_from_header(sample_text)
            if not detected_unit:
                unit_match = _re.search(
                    r'(?i)\b(?:in|values?\s+in|\₹|\$)?\s*(crores?|cr|lakhs?|lac|millions?|mn|billions?|bn|thousands?|k)\b',
                    sample_text
                )
                if unit_match:
                    detected_unit = unit_match.group(1)

            results = []
            for field, val in extracted_data.items():
                if field in CANONICAL_FIELDS:
                    try:
                        clean_val = str(val).replace(',', '').strip()
                        numeric_val, unit_lbl, _ = parse_numeric_value(clean_val, unit_hint=detected_unit)
                        if numeric_val is None:
                            continue
                        results.append(ExtractionResult(
                            document_id=document_id,
                            chunk_id=None,
                            entity_name=entity_name,
                            period_label=period_label,
                            field_name=field,
                            value=numeric_val,
                            unit=unit_lbl or "units",
                            source_page=None,
                            source_sheet=None,
                            source_row="LLM Extraction",
                            extraction_method="llm_unstructured",
                            confidence=0.85
                        ))
                    except Exception as e:
                        logger.warning(f"Could not parse extracted value for {field}: {val} - {e}")
            
            logger.info(f"LLM unstructured extraction: {len(results)} records (doc={document_id}, period={period_label}, unit={detected_unit})")
            return results
            
        except Exception as e:
            logger.error(f"Failed to extract from text using LLM: {e}")
            return []
