from fastapi import FastAPI, UploadFile, File, Form, BackgroundTasks, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from typing import List, Optional
import uvicorn
import shutil
import os
import json
import asyncio
import sys
import io
# Importing the pipeline function from main.py
# Make sure main.py is in the same directory
from main import run_pipeline_async
from multifile import detect as detect_multifile
from multifile_audit import audit_multifile
import progress

app = FastAPI()

# --- CORS CONFIGURATION ---
origins = ["http://localhost:5173"]  # Vite default port
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- STATE MANAGEMENT ---
class AuditManager:
    def __init__(self):
        self.status = "idle" # idle | scanning | completed | error
        self.current_contract = None
        self.error = None

    def set_status(self, status):
        self.status = status

manager = AuditManager()

async def run_audit_task(file_path: str):
    manager.set_status("scanning")
    print(f"Server: Starting audit for {file_path}")
    
    # Debug: Check file existence
    if not os.path.exists(file_path):
        print(f"Error: File does not exist at {file_path}")
        manager.set_status("error")
        return

    # Clean previous outputs to avoid stale data
    output_dir = os.path.join("SmartAudit", "outputs")
    try:
        if os.path.exists(output_dir):
            for f in os.listdir(output_dir):
                if f.endswith(".json"):
                    os.remove(os.path.join(output_dir, f))
        print("Server: Cleared previous output files.")
    except Exception as e:
        print(f"Server Warning: Could not clear outputs: {e}")

    try:
        # Run the pipeline, streaming its stdout into the live progress feed.
        progress.reset()
        with progress.capture():
            print("Server: Invoking run_pipeline_async...")
            await run_pipeline_async(file_path)
            print("Server: run_pipeline_async returned.")

        # Did the pipeline record a hard failure (e.g. a contract that imports
        # files which weren't uploaded)? Surface that instead of a blank "complete".
        err_file = os.path.join(output_dir, "_pipeline_error.txt")
        if os.path.exists(err_file):
            manager.error = open(err_file, encoding="utf-8").read().strip()
            manager.set_status("error")
            progress.set_status("error")
            print(f"Server: pipeline failed — {manager.error}")
        else:
            slither_out = os.path.join(output_dir, "verified_slither_report.json")
            if os.path.exists(slither_out):
                print(f"Server: Report generated at {slither_out} (Size: {os.path.getsize(slither_out)} bytes)")
            manager.error = None
            manager.set_status("completed")
            progress.set_status("completed")
    except Exception as e:
        manager.set_status("error")
        progress.set_status("error")
        print(f"Server CRITICAL ERROR in background task: {e}")
        import traceback
        traceback.print_exc()

# --- ENDPOINTS ---

@app.post("/upload")
async def upload_file(background_tasks: BackgroundTasks, file: UploadFile = File(...)):
    """Accepts a .sol file and starts the audit pipeline."""
    if not file.filename.endswith(".sol"):
        raise HTTPException(status_code=400, detail="Only .sol files are allowed")
    
    upload_dir = os.path.join("SmartAudit", "uploads")
    os.makedirs(upload_dir, exist_ok=True)
    
    file_path = os.path.join(upload_dir, file.filename)
    
    # Save file
    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
        
    manager.current_contract = file.filename
    manager.error = None
    manager.set_status("starting")
    # Clear the live-progress buffer SYNCHRONOUSLY here, before returning, so the
    # frontend's first poll can never see the previous run's "completed" / finished
    # state (which otherwise flashes "Audit complete" the moment a new file is uploaded).
    progress.reset()

    # Start background task
    background_tasks.add_task(run_audit_task, file_path)

    return {"message": "Audit started", "filename": file.filename}


@app.post("/scan-multi")
async def scan_multi(
    files: List[UploadFile] = File(...),
    rel_paths: Optional[List[str]] = Form(None),
    mode: str = Form("auto"),
):
    """Budget-free multi-file DETECTION scan (Slither only, no LLM).

    Accepts several .sol files. `rel_paths` (optional, parallel to `files`) lets
    the client preserve folder structure so project imports like ../lib/X.sol
    resolve; otherwise files are saved flat by name. `mode`: auto|project|batch.
    Returns findings grouped per file.
    """
    sols = [f for f in files if f.filename.endswith(".sol")]
    if not sols:
        raise HTTPException(status_code=400, detail="No .sol files provided")

    src_dir = os.path.join("SmartAudit", "multifile_src")
    if os.path.isdir(src_dir):
        shutil.rmtree(src_dir, ignore_errors=True)
    os.makedirs(src_dir, exist_ok=True)

    for i, f in enumerate(sols):
        rel = (rel_paths[i] if rel_paths and i < len(rel_paths) else None) or f.filename
        rel = rel.replace("\\", "/").lstrip("/")
        # keep inside src_dir (ignore any .. traversal in client-supplied paths)
        rel = os.path.normpath(rel).replace("..", "_")
        dest = os.path.join(src_dir, rel)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, "wb") as buf:
            shutil.copyfileobj(f.file, buf)

    # Slither is blocking; run it off the event loop.
    picked_mode, per_file = await asyncio.to_thread(detect_multifile, src_dir, mode)

    def _slim(iss):
        return {
            "check": iss.get("check"),
            "impact": iss.get("impact"),
            "confidence": iss.get("confidence"),
            "line": iss.get("slither_line"),
            "description": (iss.get("description") or "").strip()[:400],
        }

    result = {fn: [_slim(i) for i in issues] for fn, issues in per_file.items()}
    total = sum(len(v) for v in result.values())
    return {"mode": picked_mode, "file_count": len(result), "total_findings": total, "files": result}


def _save_multi_files(files, rel_paths):
    """Save uploaded .sol files into a fresh project dir, preserving structure."""
    sols = [f for f in files if f.filename.endswith(".sol")]
    if not sols:
        raise HTTPException(status_code=400, detail="No .sol files provided")
    src_dir = os.path.join("SmartAudit", "multifile_src")
    if os.path.isdir(src_dir):
        shutil.rmtree(src_dir, ignore_errors=True)
    os.makedirs(src_dir, exist_ok=True)
    for i, f in enumerate(sols):
        rel = (rel_paths[i] if rel_paths and i < len(rel_paths) else None) or f.filename
        rel = os.path.normpath(rel.replace("\\", "/").lstrip("/")).replace("..", "_")
        dest = os.path.join(src_dir, rel)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, "wb") as buf:
            shutil.copyfileobj(f.file, buf)
    return src_dir


# Deep multi-file audit runs the LLM stages, so it is long-running -> background
# task + polled result (mirrors the single-file flow).
multi_audit_state = {"status": "idle", "result": None, "error": None}


async def _run_deep_multi(src_dir, mode, max_llm_files):
    multi_audit_state.update(status="running", result=None, error=None)
    try:
        progress.reset()
        with progress.capture():
            result = await asyncio.to_thread(
                audit_multifile, src_dir, mode, True, max_llm_files
            )
        multi_audit_state.update(status="completed", result=result)
        progress.set_status("completed")
    except Exception as e:
        import traceback; traceback.print_exc()
        multi_audit_state.update(status="error", error=str(e))
        progress.set_status("error")


@app.post("/audit-multi")
async def audit_multi(
    background_tasks: BackgroundTasks,
    files: List[UploadFile] = File(...),
    rel_paths: Optional[List[str]] = Form(None),
    mode: str = Form("auto"),
    max_llm_files: int = Form(8),
):
    """Deep multi-file audit (detection + budget-rationed LLM stages). Starts a
    background job; poll /multi-result for progress and the final per-file report."""
    src_dir = _save_multi_files(files, rel_paths)
    multi_audit_state.update(status="starting", result=None, error=None)
    background_tasks.add_task(_run_deep_multi, src_dir, mode, max_llm_files)
    return {"message": "Deep multi-file audit started"}


@app.get("/multi-result")
def multi_result():
    """Status + result of the most recent deep multi-file audit."""
    return multi_audit_state


@app.get("/status")
def get_status():
    """Returns current status (+ a human message when it failed)."""
    return {
        "status": manager.status,
        "error": manager.error,
    }

@app.get("/progress")
def get_progress(since: int = 0):
    """Live play-by-play of the running pipeline (streamed stdout)."""
    return progress.snapshot(since)

@app.get("/report")
def get_report():
    """Combines JSON reports."""
    output_base = os.path.join("SmartAudit", "outputs")
    slither_path = os.path.join(output_base, "verified_slither_report.json")
    logic_path = os.path.join(output_base, "human_audit_report.json")
    
    slither_data = {}
    logic_data = {}

    if os.path.exists(slither_path):
        with open(slither_path, "r", encoding="utf-8") as f:
            try: slither_data = json.load(f)
            except: pass
            
    if os.path.exists(logic_path):
        with open(logic_path, "r", encoding="utf-8") as f:
            try: logic_data = json.load(f)
            except: pass
    
    return {
        "code_vulnerabilities": slither_data.get("verified_vulnerabilities", []),
        "logic_vulnerabilities": logic_data.get("logic_vulnerabilities", []),
        "contract": slither_data.get("contract", manager.current_contract or "Unknown"),
        "metrics": {
            "total_risks": len(slither_data.get("verified_vulnerabilities", [])) + len(logic_data.get("logic_vulnerabilities", [])),
        }
    }

@app.get("/manuals")
def get_manuals():
    """Returns Red Team Manuals, each with a step-by-step attack simulation."""
    from exploit_sim import build_simulation
    manual_dir = os.path.join("SmartAudit", "red_team_manuals")
    manuals = []

    # The contract under audit (for naming the actors in the simulation).
    src_text = ""
    if manager.current_contract:
        up = os.path.join("SmartAudit", "uploads", manager.current_contract)
        if os.path.exists(up):
            src_text = open(up, encoding="utf-8").read()

    if os.path.exists(manual_dir):
        for f in os.listdir(manual_dir):
            if f.endswith(".md"):
                path = os.path.join(manual_dir, f)
                content = open(path, "r", encoding="utf-8").read()
                title = f.replace(".md", "").replace("_", " ")
                confirmed = "STATUS:CONFIRMED" in content
                manuals.append({
                    "id": f,
                    "title": title,
                    "content": content,
                    "simulation": build_simulation(title, content, src_text, confirmed),
                })
    return manuals

@app.get("/fixed-code")
def get_fixed_code():
    """Returns the content of the fixed contract."""
    if not manager.current_contract:
        return {"code": "// No contract uploaded yet."} 
        
    fixed_path = os.path.join("SmartAudit", "fixed_contracts", f"Fixed_{manager.current_contract}")
    if os.path.exists(fixed_path):
        with open(fixed_path, "r", encoding="utf-8") as f:
            return {"code": f.read()}
            
    return {"code": "// Fixed code not generated yet or refactoring failed."}

@app.get("/download-pdf")
def download_pdf():
    """Downloads the Final Audit PDF."""
    pdf_path = os.path.join("SmartAudit", "Final_Audit_Report.pdf")
    if os.path.exists(pdf_path):
        return FileResponse(pdf_path, media_type='application/pdf', filename="SmartAudit_Report.pdf")
    return JSONResponse(status_code=404, content={"message": "PDF Report not ready yet."})

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
