import json
import os
import pathlib
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Dict, Any, List
from dotenv import load_dotenv

from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import Runnable
from pydantic import BaseModel, Field
from langchain_core.output_parsers import JsonOutputParser
from langchain_groq import ChatGroq
from prompts import VERIFICATION_PROMPT
from llm_config import main_model, max_retries
load_dotenv()

# --- CONFIGURATION ---
BATCH_SIZE = 5
MAX_PARALLEL_BATCHES = 4  # kept modest to respect Groq free-tier rate limits

def get_groq_model() -> ChatGroq:
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        raise EnvironmentError("GROQ_API_KEY not found.")

    # Verification needs reliable JSON + verbatim citations (the Gatekeeper checks
    # them against source), so use the strong model. Its small batches in Phase 2
    # don't burst the rate limit; the exploiter is the one on the separate pool.
    return ChatGroq(
        model_name=main_model(),
        temperature=0.0,
        max_retries=max_retries(),
        model_kwargs={"response_format": {"type": "json_object"}}
    )

# --- DATA MODELS ---
class VerifiedIssue(BaseModel):
    original_check: str = Field(description="The original check name from the tool.")
    is_vulnerability: bool = Field(description="Is this a real issue (true) or a false positive (false)?")
    true_impact: str = Field(description="Strict severity: 'Critical', 'High', 'Medium', 'Low', 'Informational'.")
    explanation: str = Field(description="Concise explanation of the risk.")
    code_citation: str = Field(description="Exact code snippet/lines proving the bug. Write 'N/A' if false positive.")
    remediation: str = Field(description="Specific fix.")

class BatchAnalysisResult(BaseModel):
    verified_issues: List[VerifiedIssue] = Field(description="List of verified results.")

def create_verification_chain(model: Runnable) -> Runnable:
    parser = JsonOutputParser(pydantic_object=BatchAnalysisResult)
    
    # Use the imported prompt, just inject partial variables
    prompt = VERIFICATION_PROMPT.partial(
        format_instructions=parser.get_format_instructions()
    )
    
    return prompt | model | parser

def read_file_content(file_path: str) -> str:
    try:
        return pathlib.Path(file_path).read_text(encoding="utf-8")
    except Exception:
        return ""

def load_json_file(file_path: str) -> Dict[str, Any]:
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}

def run_verification_agent(input_json_path: str, output_json_path: str, source_code_path: str, model: Runnable):
    print(f"Reading source code from: {source_code_path}")
    source_code = read_file_content(source_code_path)
    if not source_code: return

    report_data = load_json_file(input_json_path)
    all_issues = report_data.get("issues", [])
    if not all_issues: return

    verification_chain = create_verification_chain(model)

    batches = [all_issues[i : i + BATCH_SIZE] for i in range(0, len(all_issues), BATCH_SIZE)]
    print(f"\nStarting BATCH verification of {len(all_issues)} issues in {len(batches)} batch(es)...")

    def process_batch(indexed):
        idx, batch = indexed
        try:
            # Minify input to save tokens
            min_batch = [{"check": x.get("check"), "description": x.get("description")} for x in batch]
            result = verification_chain.invoke({
                "source_code": source_code,
                "issues_json": json.dumps(min_batch)
            })
            print(f"     ✅ Batch {idx + 1}/{len(batches)} complete.")
            verified = result.get("verified_issues", [])
            # Carry Slither's authoritative line through, by input order, so the
            # Gatekeeper can fall back to it when the LLM's re-typed citation differs.
            for i, v in enumerate(verified):
                if i < len(batch) and isinstance(v, dict):
                    v.setdefault("slither_line", batch[i].get("slither_line"))
            return verified
        except Exception as e:
            # FAIL-OPEN, not fail-closed. A transient error (rate limit, bad JSON)
            # means the model was UNAVAILABLE — it did NOT judge these false. Marking
            # them is_vulnerability=False would silently delete real Slither findings
            # and crater recall. Instead keep each finding (Slither already flagged
            # it) as Unverified, grounded on Slither's own line number.
            print(f"     ⚠️ Batch {idx + 1}/{len(batches)} unavailable ({e}); keeping as Unverified.")
            return [{
                "original_check": issue.get("check"),
                "is_vulnerability": True,
                "true_impact": (issue.get("impact") or "Medium").capitalize(),
                "explanation": "Verifier unavailable (rate-limit/error); kept from Slither pending manual review.",
                "code_citation": "N/A",
                "remediation": "Manual review.",
                "confidence": "Unverified",
                "slither_line": issue.get("slither_line"),
            } for issue in batch]

    # Run batches concurrently; ThreadPoolExecutor.map preserves input order.
    final_verified_list = []
    workers = min(MAX_PARALLEL_BATCHES, len(batches)) or 1
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for results in pool.map(process_batch, enumerate(batches)):
            final_verified_list.extend(results)

    # Save
    final_report = {
        "contract": os.path.basename(source_code_path),
        "verified_vulnerabilities": final_verified_list
    }
    
    os.makedirs(os.path.dirname(output_json_path), exist_ok=True)
    with open(output_json_path, "w", encoding="utf-8") as f:
        json.dump(final_report, f, indent=2)