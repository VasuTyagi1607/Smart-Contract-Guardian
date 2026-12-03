"""Single source of truth for which Groq model each agent uses.

Change models here or via the .env file - no need to touch the agents.

Free-tier rate limits are PER MODEL, so we deliberately split work across two
models to avoid one pool's tokens-per-minute (TPM) limit throttling everything:
  - main (gpt-oss-120b): logic audit + refactor  (heavy reasoning)
  - fast (gpt-oss-20b):   verification + exploiter (separate TPM pool)

Groq model ids available on the free tier: 'openai/gpt-oss-120b',
'openai/gpt-oss-20b'. (llama-3.3-70b-versatile has been decommissioned.)
"""
import os

DEFAULT_MODEL = "openai/gpt-oss-120b"
DEFAULT_FAST_MODEL = "openai/gpt-oss-20b"


def main_model() -> str:
    return os.getenv("GROQ_MODEL", DEFAULT_MODEL)


def fast_model() -> str:
    """Smaller/faster model on a separate TPM pool, for the mechanical steps."""
    return os.getenv("GROQ_MODEL_FAST", DEFAULT_FAST_MODEL)


def exploit_model() -> str:
    """Model that writes the executable Foundry exploits. Defaults to the strong
    model (best exploit quality); set GROQ_MODEL_EXPLOIT to fall back to the 20b
    model if the 120b daily token budget is exhausted."""
    return os.getenv("GROQ_MODEL_EXPLOIT", main_model())


def max_retries() -> int:
    """Automatic retries (with backoff) on 429 / transient errors."""
    try:
        return int(os.getenv("GROQ_MAX_RETRIES", "6"))
    except ValueError:
        return 6
