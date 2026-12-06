"""Observability and structured logging configuration.

Sets up structlog to output JSON logs containing workflow/agent context.
Compatible with OpenTelemetry and standard log aggregators.
"""

import logging
import sys
from typing import Any, Dict

import structlog

def setup_logging(log_level: str = "INFO") -> None:
    """Configure structured logging for the application."""
    
    # Map string level to logging constants
    level = getattr(logging, log_level.upper(), logging.INFO)
    
    # Configure standard logging to redirect to structlog
    logging.basicConfig(
        format="%(message)s",
        stream=sys.stdout,
        level=level,
    )
    
    # Configure structlog
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.stdlib.add_logger_name,
            structlog.stdlib.add_log_level,
            structlog.stdlib.PositionalArgumentsFormatter(),
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            structlog.processors.UnicodeDecoder(),
            # Use JSON renderer for production/machine-readable logs
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.stdlib.BoundLogger,
        logger_factory=structlog.stdlib.LoggerFactory(),
        cache_logger_on_first_use=True,
    )

def get_logger(name: str) -> structlog.BoundLogger:
    """Get a structured logger instance."""
    return structlog.get_logger(name)

def bind_workflow_context(workflow_id: str, user_id: str = "system") -> None:
    """Bind workflow context variables for all subsequent logs in this async task."""
    structlog.contextvars.bind_contextvars(
        workflow_id=workflow_id,
        user_id=user_id,
    )

def bind_agent_context(agent_name: str, execution_id: str = None) -> None:
    """Bind agent-specific context variables."""
    structlog.contextvars.bind_contextvars(
        agent_name=agent_name,
        agent_execution_id=execution_id,
    )

def clear_context() -> None:
    """Clear bound context variables."""
    structlog.contextvars.clear_contextvars()
