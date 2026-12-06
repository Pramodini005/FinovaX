"""M1 Integration Test — Tests the complete RAG vertical slice.

Upload → Parse → Chunk → Embed → Store → Retrieve → Answer with Real Citations.

These tests require:
- PostgreSQL running (localhost:5432)
- ChromaDB running (localhost:8000)
- GOOGLE_API_KEY set in .env (for LLM tests)
"""

import os
import sys
import pytest
import asyncio

# Add backend to path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


class TestIngestionPipeline:
    """Test document parsing, cleaning, chunking."""

    def test_csv_parser(self):
        """Test CSV parsing of the Meridian FY2024 income statement."""
        from app.ingestion.parsers.csv_parser import parse_csv

        sample_path = os.path.join(
            os.path.dirname(__file__), "..", "..", "data", "sample_documents",
            "meridian_income_statement_FY2024.csv"
        )
        result = parse_csv(sample_path)

        assert result.total_pages == 1
        assert len(result.pages) == 1
        assert "2850" in result.pages[0].text  # Revenue value
        assert "402.75" in result.pages[0].text  # Net profit value
        assert result.metadata["format"] == "csv"
        assert result.metadata["row_count"] > 0

    def test_csv_parser_fy2023(self):
        """Test CSV parsing of the Meridian FY2023 income statement."""
        from app.ingestion.parsers.csv_parser import parse_csv

        sample_path = os.path.join(
            os.path.dirname(__file__), "..", "..", "data", "sample_documents",
            "meridian_income_statement_FY2023.csv"
        )
        result = parse_csv(sample_path)

        assert result.total_pages == 1
        assert "2480" in result.pages[0].text  # FY2023 Revenue
        assert "298.50" in result.pages[0].text  # FY2023 Net profit

    def test_text_cleaner(self):
        """Test text cleaning preserves meaningful content."""
        from app.ingestion.cleaner import clean_text

        dirty = "  Hello   World  \n\n\n\n  Test  \x00\x01  "
        cleaned = clean_text(dirty)

        assert "Hello World" in cleaned
        assert "\x00" not in cleaned
        assert "\x01" not in cleaned
        # Should not have more than 2 consecutive newlines
        assert "\n\n\n" not in cleaned

    def test_chunker_basic(self):
        """Test chunking splits text and preserves metadata."""
        from app.ingestion.chunker import chunk_text

        text = "First paragraph.\n\n" * 20  # Long enough to create multiple chunks
        chunks = chunk_text(text, chunk_size=100, chunk_overlap=20, page_number=3)

        assert len(chunks) > 1
        for chunk in chunks:
            assert chunk.page_number == 3
            assert chunk.content_length > 0
            assert chunk.content_length <= 120  # some tolerance for overlap

    def test_chunker_preserves_provenance(self):
        """Test that chunks carry correct provenance metadata."""
        from app.ingestion.chunker import chunk_text

        chunks = chunk_text(
            "Data from a spreadsheet about revenue and expenses.",
            page_number=2,
            sheet_name="Income Statement",
            source_type="table",
        )

        assert len(chunks) >= 1
        assert chunks[0].page_number == 2
        assert chunks[0].sheet_name == "Income Statement"
        assert chunks[0].source_type == "table"

    def test_chunker_empty_input(self):
        """Test that empty input produces no chunks."""
        from app.ingestion.chunker import chunk_text

        assert chunk_text("") == []
        assert chunk_text("   ") == []


class TestEmbeddings:
    """Test embedding generation."""

    def test_generate_embeddings(self):
        """Test that embeddings are generated with correct dimensions."""
        from app.rag.embeddings import generate_embeddings

        texts = ["Revenue was 2850 crores", "Net profit increased"]
        embeddings = generate_embeddings(texts)

        assert len(embeddings) == 2
        assert len(embeddings[0]) == 384  # all-MiniLM-L6-v2 dimension
        assert len(embeddings[1]) == 384
        # Embeddings should be different for different texts
        assert embeddings[0] != embeddings[1]

    def test_generate_single_embedding(self):
        """Test single embedding generation."""
        from app.rag.embeddings import generate_single_embedding

        embedding = generate_single_embedding("Financial analysis of liquidity ratios")
        assert len(embedding) == 384
        assert all(isinstance(v, float) for v in embedding)

    def test_empty_input(self):
        """Test that empty input returns empty list."""
        from app.rag.embeddings import generate_embeddings

        assert generate_embeddings([]) == []


class TestValidators:
    """Test file upload validation."""

    def test_valid_extensions(self):
        """Test that valid extensions are accepted."""
        from app.ingestion.validators import validate_file_extension

        assert validate_file_extension("test.pdf") == "pdf"
        assert validate_file_extension("data.csv") == "csv"
        assert validate_file_extension("report.docx") == "docx"
        assert validate_file_extension("sheet.xlsx") == "xlsx"
        assert validate_file_extension("notes.txt") == "txt"

    def test_invalid_extension(self):
        """Test that invalid extensions are rejected."""
        from app.ingestion.validators import validate_file_extension
        from fastapi import HTTPException

        with pytest.raises(HTTPException) as exc_info:
            validate_file_extension("malware.exe")
        assert exc_info.value.status_code == 400

    def test_empty_file_rejected(self):
        """Test that zero-size files are rejected."""
        from app.ingestion.validators import validate_file_size
        from fastapi import HTTPException

        with pytest.raises(HTTPException):
            validate_file_size(0)

    def test_oversized_file_rejected(self):
        """Test that oversized files are rejected."""
        from app.ingestion.validators import validate_file_size
        from fastapi import HTTPException

        with pytest.raises(HTTPException):
            validate_file_size(100 * 1024 * 1024)  # 100MB

    def test_path_traversal_sanitized(self):
        """Test that path traversal in filenames is prevented."""
        from app.ingestion.validators import sanitize_filename

        assert sanitize_filename("../../../etc/passwd") == "passwd"
        assert sanitize_filename("..\\..\\windows\\system32") == "system32"
        assert sanitize_filename("normal_file.csv") == "normal_file.csv"


class TestSecurity:
    """Test authentication utilities."""

    def test_password_hashing(self):
        """Test password hash and verify cycle."""
        from app.core.security import hash_password, verify_password

        password = "TestPassword123!"
        hashed = hash_password(password)

        assert hashed != password  # Not stored in plain text
        assert verify_password(password, hashed)
        assert not verify_password("WrongPassword", hashed)

    def test_jwt_token_roundtrip(self):
        """Test JWT creation and decoding."""
        from app.core.security import create_access_token, decode_access_token

        token = create_access_token("user-123", "test@example.com")
        payload = decode_access_token(token)

        assert payload["sub"] == "user-123"
        assert payload["email"] == "test@example.com"

    def test_invalid_jwt_rejected(self):
        """Test that invalid JWTs are rejected."""
        from app.core.security import decode_access_token
        from fastapi import HTTPException

        with pytest.raises(HTTPException) as exc_info:
            decode_access_token("invalid.token.here")
        assert exc_info.value.status_code == 401


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
