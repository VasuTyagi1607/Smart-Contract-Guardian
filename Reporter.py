import json
import os
import re
import warnings
from fpdf import FPDF
from datetime import datetime

# fpdf2 still supports the ln= argument we use; silence its deprecation chatter.
warnings.filterwarnings("ignore", message=r'.*parameter "ln" is deprecated.*')

# ---------------------------------------------------------------------------
# Severity + SWC taxonomy
# ---------------------------------------------------------------------------
SEVERITY_ORDER = ["Critical", "High", "Medium", "Low", "Informational", "Optimization"]

SEVERITY_RGB = {
    "Critical": (192, 57, 43),
    "High": (211, 84, 0),
    "Medium": (191, 150, 10),
    "Low": (41, 128, 185),
    "Informational": (127, 140, 141),
    "Optimization": (127, 140, 141),
}

SEVERITY_IMPACT = {
    "Critical": "Funds or contract integrity are at direct risk.",
    "High": "Exploitable under realistic conditions with serious consequences.",
    "Medium": "Exploitable in specific conditions or with limited damage.",
    "Low": "Minor risk or defence-in-depth hardening.",
    "Informational": "No direct risk; code-quality or best-practice note.",
    "Optimization": "Gas or code-quality optimisation opportunity.",
}

SWC_RULES = [
    (r"reentran", ("SWC-107", "Reentrancy")),
    (r"access.?control|owner|authoriz|permission|unprotected|takeover", ("SWC-105", "Access control / authorization")),
    (r"tx.?origin", ("SWC-115", "Authorization via tx.origin")),
    (r"suicidal|selfdestruct", ("SWC-106", "Unprotected selfdestruct")),
    (r"arbitrary-send", ("SWC-105", "Unprotected ether withdrawal")),
    (r"unchecked-(transfer|send|lowlevel|call)", ("SWC-104", "Unchecked call return value")),
    (r"timestamp|block-other|weak-prng", ("SWC-116", "Block values as a proxy for time")),
    (r"delegatecall", ("SWC-112", "Delegatecall to untrusted callee")),
    (r"divide-before-multiply|arithmetic|overflow|underflow|tautolog", ("SWC-101", "Integer overflow / arithmetic")),
    (r"uninitialized", ("SWC-109", "Uninitialized storage pointer")),
    (r"shadowing", ("SWC-119", "State variable shadowing")),
    (r"incorrect-equality", ("SWC-132", "Unexpected ether balance")),
    (r"locked-ether", ("SWC-", "Locked ether")),
    (r"assembly|low-level-calls|naming|solc-version|pragma", ("-", "Code quality / best practice")),
]


def classify(check):
    c = (check or "").lower()
    for pat, meta in SWC_RULES:
        if re.search(pat, c):
            return meta
    return ("-", "General finding")


def humanize(check):
    if not check:
        return "Unnamed finding"
    return re.sub(r"[-_]+", " ", check).title()


def _s(text):
    """Make text safe for the PDF core (latin-1) fonts."""
    if text is None:
        return ""
    text = str(text)
    for a, b in {"’": "'", "‘": "'", "“": '"', "”": '"',
                 "—": "-", "–": "-", "→": "->", "•": "-",
                 "…": "...", " ": " "}.items():
        text = text.replace(a, b)
    return text.encode("latin-1", "replace").decode("latin-1")


def load_json(path):
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            try:
                return json.load(f)
            except Exception:
                return {}
    return {}


# ---------------------------------------------------------------------------
# PDF document
# ---------------------------------------------------------------------------
class AuditReportPDF(FPDF):
    def header(self):
        if self.page_no() == 1:
            return  # cover page has no running header
        self.set_font("Helvetica", "B", 9)
        self.set_text_color(130, 130, 130)
        self.cell(0, 8, "Smart Contract Guardian - Security Audit", 0, 0, "L")
        self.cell(0, 8, self.contract_name, 0, 1, "R")
        self.set_draw_color(220, 220, 220)
        self.line(self.l_margin, 18, self.w - self.r_margin, 18)
        self.ln(6)

    def footer(self):
        self.set_y(-15)
        self.set_font("Helvetica", "I", 8)
        self.set_text_color(150, 150, 150)
        self.cell(0, 10, f"Confidential - Generated {self.gen_date}", 0, 0, "L")
        self.cell(0, 10, f"Page {self.page_no()}", 0, 0, "R")

    # ---- building blocks -------------------------------------------------
    def chapter_title(self, label):
        self.set_font("Helvetica", "B", 15)
        self.set_text_color(25, 25, 25)
        self.cell(0, 10, _s(label), 0, 1, "L")
        self.set_draw_color(41, 128, 185)
        self.set_line_width(0.6)
        self.line(self.l_margin, self.get_y(), self.l_margin + 55, self.get_y())
        self.set_line_width(0.2)
        self.ln(6)

    def kv_badge(self, label, value, rgb):
        """A small coloured pill: LABEL value."""
        self.set_font("Helvetica", "B", 8)
        w = self.get_string_width(f"{label}: {value}") + 6
        self.set_fill_color(*rgb)
        self.set_text_color(255, 255, 255)
        self.cell(w, 6, _s(f"{label}: {value}"), 0, 0, "C", True)
        self.cell(3, 6, "", 0, 0)

    def body_field(self, label, text):
        self.set_font("Helvetica", "B", 9)
        self.set_text_color(90, 90, 90)
        self.cell(0, 5, _s(label.upper()), 0, 1)
        self.set_font("Helvetica", "", 10)
        self.set_text_color(35, 35, 35)
        self.multi_cell(0, 5, _s(text))
        self.ln(2)

    def code_block(self, code):
        self.set_font("Helvetica", "B", 9)
        self.set_text_color(90, 90, 90)
        self.cell(0, 5, "VULNERABLE CODE", 0, 1)
        self.set_font("Courier", "", 8)
        self.set_fill_color(28, 32, 38)
        self.set_text_color(220, 223, 228)
        safe = _s(code)
        # keep lines to a sane width so nothing overflows the page
        lines = []
        for ln in safe.splitlines() or [safe]:
            while len(ln) > 95:
                lines.append(ln[:95])
                ln = ln[95:]
            lines.append(ln)
        self.multi_cell(0, 4.6, "\n".join(lines) or " ", border=0, fill=True)
        self.set_text_color(35, 35, 35)
        self.ln(2)


# ---------------------------------------------------------------------------
# Finding aggregation
# ---------------------------------------------------------------------------
def _collect_findings(slither_data, logic_data):
    findings = []

    for issue in slither_data.get("verified_vulnerabilities", []):
        if not issue.get("is_vulnerability") or issue.get("true_impact") == "Ignore":
            continue
        swc, cat = classify(issue.get("original_check"))
        findings.append({
            "source": "Static Analysis (Slither)",
            "title": humanize(issue.get("original_check")),
            "severity": issue.get("true_impact", "Low"),
            "confidence": issue.get("confidence", "Manual Review"),
            "swc": swc, "category": cat,
            "line": issue.get("line_number", "N/A"),
            "desc": issue.get("explanation") or "No description provided.",
            "code": issue.get("code_citation", ""),
            "fix": issue.get("remediation", "No fix provided."),
        })

    for issue in logic_data.get("logic_vulnerabilities", []):
        swc, cat = classify(issue.get("title"))
        findings.append({
            "source": "Business-Logic Audit (AI)",
            "title": issue.get("title", "Logic finding"),
            "severity": issue.get("true_impact", "Low"),
            "confidence": issue.get("confidence", "Manual Review"),
            "swc": swc, "category": cat,
            "line": issue.get("line_number", "N/A"),
            "desc": issue.get("explanation") or "No description provided.",
            "code": issue.get("code_citation", ""),
            "fix": issue.get("remediation", "No fix provided."),
        })

    findings.sort(key=lambda f: SEVERITY_ORDER.index(f["severity"]) if f["severity"] in SEVERITY_ORDER else 99)
    return findings


def generate_pdf_report(contract_path, slither_json_path, logic_json_path, output_pdf_path):
    print("\n[Phase 6] Generating PDF Report...")

    contract_name = os.path.basename(contract_path)
    slither_data = load_json(slither_json_path)
    logic_data = load_json(logic_json_path)
    findings = _collect_findings(slither_data, logic_data)
    gen_date = datetime.now().strftime("%Y-%m-%d %H:%M")

    stats = {k: 0 for k in SEVERITY_ORDER}
    for f in findings:
        if f["severity"] in stats:
            stats[f["severity"]] += 1
    top_sev = next((s for s in SEVERITY_ORDER if stats.get(s)), "None")

    pdf = AuditReportPDF()
    pdf.contract_name = _s(contract_name)
    pdf.gen_date = gen_date
    pdf.set_auto_page_break(auto=True, margin=20)

    # ---------------- Cover page ----------------
    pdf.add_page()
    pdf.ln(40)
    pdf.set_font("Helvetica", "B", 30)
    pdf.set_text_color(20, 20, 20)
    pdf.cell(0, 16, "Security Audit Report", 0, 1, "C")
    pdf.set_font("Helvetica", "", 14)
    pdf.set_text_color(90, 90, 90)
    pdf.cell(0, 10, "Smart Contract Guardian - Automated Multi-Agent Audit", 0, 1, "C")
    pdf.ln(14)

    pdf.set_draw_color(41, 128, 185)
    pdf.set_line_width(0.8)
    pdf.line(60, pdf.get_y(), pdf.w - 60, pdf.get_y())
    pdf.set_line_width(0.2)
    pdf.ln(12)

    pdf.set_font("Helvetica", "B", 16)
    pdf.set_text_color(30, 30, 30)
    pdf.cell(0, 10, _s(contract_name), 0, 1, "C")
    pdf.ln(4)
    pdf.set_font("Helvetica", "", 11)
    pdf.set_text_color(110, 110, 110)
    pdf.cell(0, 7, f"Date: {gen_date}", 0, 1, "C")
    pdf.cell(0, 7, f"Total Findings: {len(findings)}   |   Highest Severity: {top_sev}", 0, 1, "C")
    pdf.ln(30)
    pdf.set_font("Helvetica", "I", 9)
    pdf.set_text_color(150, 150, 150)
    pdf.multi_cell(0, 5, _s(
        "This report is generated by an automated tooling pipeline (Slither static analysis + "
        "LLM reasoning, validated by a deterministic gatekeeper). It is an aid to - not a "
        "replacement for - a manual expert audit."), 0, "C")

    # ---------------- Executive summary ----------------
    pdf.add_page()
    pdf.chapter_title("Executive Summary")
    pdf.set_font("Helvetica", "", 10)
    pdf.set_text_color(35, 35, 35)
    pdf.multi_cell(0, 5.5, _s(
        f"The contract '{contract_name}' was analysed across static, business-logic and "
        f"exploitability dimensions. A total of {len(findings)} issue(s) were confirmed. "
        f"The highest observed severity is {top_sev}. The distribution is shown below."))
    pdf.ln(6)

    # severity table
    pdf.set_font("Helvetica", "B", 10)
    pdf.set_fill_color(240, 240, 240)
    pdf.set_text_color(40, 40, 40)
    pdf.cell(60, 9, " Severity", 1, 0, "L", True)
    pdf.cell(30, 9, "Count", 1, 1, "C", True)
    for sev in SEVERITY_ORDER:
        if sev == "Optimization" and not stats.get(sev):
            continue
        rgb = SEVERITY_RGB[sev]
        pdf.set_font("Helvetica", "B", 10)
        pdf.set_fill_color(*rgb)
        pdf.set_text_color(255, 255, 255)
        pdf.cell(8, 8, "", 1, 0, "C", True)
        pdf.set_text_color(40, 40, 40)
        pdf.set_font("Helvetica", "", 10)
        pdf.cell(52, 8, f" {sev}", 1, 0, "L")
        pdf.cell(30, 8, str(stats.get(sev, 0)), 1, 1, "C")
    pdf.ln(4)
    pdf.set_font("Helvetica", "I", 9)
    pdf.set_text_color(120, 120, 120)
    pdf.multi_cell(0, 5, _s("Findings reference the SWC Registry (swcregistry.io) where applicable."))

    # ---------------- Multi-Agent Pipeline Analysis ----------------
    # Gather per-stage contribution so the report explains HOW the result was produced.
    verified_all = (slither_data or {}).get("verified_vulnerabilities", [])
    verified_kept = [v for v in verified_all if v.get("is_vulnerability")]
    logic_all = (logic_data or {}).get("logic_vulnerabilities", [])
    manual_dir = os.path.join("SmartAudit", "red_team_manuals")
    exploits = []
    if os.path.isdir(manual_dir):
        for mf in sorted(os.listdir(manual_dir)):
            if mf.endswith(".md"):
                txt = open(os.path.join(manual_dir, mf), encoding="utf-8").read()
                verdict = ("CONFIRMED" if "STATUS:CONFIRMED" in txt
                           else "UNCONFIRMED" if "STATUS:UNCONFIRMED" in txt else "NOT EXECUTED")
                title = mf[:-3].replace("RedTeam_Manual_", "").replace("_", " ").strip()
                exploits.append({"title": title, "verdict": verdict})
    confirmed_n = sum(1 for e in exploits if e["verdict"] == "CONFIRMED")
    fixed_path = os.path.join("SmartAudit", "fixed_contracts", f"Fixed_{contract_name}")
    fixed_made = os.path.exists(fixed_path)

    pdf.add_page()
    pdf.chapter_title("Multi-Agent Pipeline Analysis")
    pdf.set_font("Helvetica", "", 10)
    pdf.set_text_color(35, 35, 35)
    pdf.multi_cell(0, 5.5, _s(
        "The audit runs as a six-stage multi-agent pipeline. Each stage is a specialised agent that "
        "reads the previous stage's output and adds to it. Static analysis provides a high-recall floor, "
        "language models add semantic reasoning and a deterministic gatekeeper keeps every finding "
        "grounded in the real source code. The contribution of each stage to this audit is below."))
    pdf.ln(5)

    # stage table
    def _row(stage, agent, contrib, head=False):
        if head:
            pdf.set_font("Helvetica", "B", 9); pdf.set_fill_color(236, 238, 241); pdf.set_text_color(40, 40, 40)
        else:
            pdf.set_font("Helvetica", "", 9); pdf.set_fill_color(255, 255, 255); pdf.set_text_color(45, 45, 45)
        y0 = pdf.get_y()
        pdf.multi_cell(42, 6, _s(stage), 1, "L", head); y1 = pdf.get_y()
        pdf.set_xy(pdf.l_margin + 42, y0)
        pdf.multi_cell(42, 6, _s(agent), 1, "L", head); y2 = pdf.get_y()
        pdf.set_xy(pdf.l_margin + 84, y0)
        pdf.multi_cell(0, 6, _s(contrib), 1, "L", head)
        pdf.set_y(max(y1, y2, pdf.get_y()))
    _row("Stage", "Agent", "Contribution to this audit", head=True)
    _row("1. Detective", "Slither", "Static scan; raw patterns flagged with line numbers (recall floor)")
    _row("2. Verification", "LLM (20b)", f"Reviewed static flags; {len(verified_kept)} kept as real after de-noising")
    _row("3. Logic Audit", "LLM (120b)", f"Four-lens semantic review; {len(logic_all)} logic-level issue(s) found")
    _row("4. Gatekeeper", "Deterministic", "Each finding matched to real source; hallucinations rejected")
    _row("5. Red Team", "Foundry", f"{len(exploits)} exploit(s) generated; {confirmed_n} CONFIRMED by live forge run")
    _row("6. Remediation", "LLM (120b)", "Hardened contract generated" if fixed_made else "No fix generated")
    pdf.ln(6)
    pdf.set_font("Helvetica", "B", 10); pdf.set_text_color(40, 40, 40)
    pdf.cell(0, 6, "Pipeline Outcome", 0, 1)
    pdf.set_font("Helvetica", "", 10); pdf.set_text_color(45, 45, 45)
    pdf.multi_cell(0, 5.5, _s(
        f"{len(verified_kept) + len(logic_all)} confirmed finding(s) ({len(verified_kept)} static, "
        f"{len(logic_all)} logic) survived grounding. Of {len(exploits)} exploit attempt(s), "
        f"{confirmed_n} were proven by an actual Foundry execution against the contract - not merely "
        f"described. A hardened version of the contract was {'produced' if fixed_made else 'not produced'}."))

    # ---------------- Exploit Verification (Red Team) ----------------
    if exploits:
        pdf.ln(6)
        pdf.set_font("Helvetica", "B", 11); pdf.set_text_color(25, 25, 25)
        pdf.cell(0, 8, "Exploit Verification (Red Team)", 0, 1)
        pdf.set_font("Helvetica", "B", 9); pdf.set_fill_color(236, 238, 241); pdf.set_text_color(40, 40, 40)
        pdf.cell(0, 8, " Exploit", 1, 0, "L", True)
        pdf.set_x(pdf.w - pdf.r_margin - 44); pdf.cell(44, 8, "Foundry Verdict", 1, 1, "C", True)
        for e in exploits:
            vrgb = (39, 174, 96) if e["verdict"] == "CONFIRMED" else (243, 156, 18) if e["verdict"] == "UNCONFIRMED" else (127, 140, 141)
            pdf.set_font("Helvetica", "", 9); pdf.set_text_color(45, 45, 45); pdf.set_fill_color(255, 255, 255)
            y0 = pdf.get_y()
            pdf.multi_cell(pdf.w - pdf.l_margin - pdf.r_margin - 44, 7, _s(e["title"]), 1, "L")
            y1 = pdf.get_y()
            pdf.set_xy(pdf.w - pdf.r_margin - 44, y0)
            pdf.set_font("Helvetica", "B", 9); pdf.set_fill_color(*vrgb); pdf.set_text_color(255, 255, 255)
            pdf.cell(44, y1 - y0, e["verdict"], 1, 1, "C", True)
            pdf.set_y(y1)

    # ---------------- Detailed findings ----------------
    pdf.add_page()
    pdf.chapter_title("Detailed Findings")

    if not findings:
        pdf.set_font("Helvetica", "I", 12)
        pdf.set_text_color(60, 120, 60)
        pdf.cell(0, 10, "No vulnerabilities were confirmed. The contract passed all checks.", 0, 1)
    else:
        for i, f in enumerate(findings, 1):
            fid = f"SCG-{i:02d}"
            rgb = SEVERITY_RGB.get(f["severity"], (127, 140, 141))

            # title bar
            pdf.set_fill_color(*rgb)
            pdf.set_text_color(255, 255, 255)
            pdf.set_font("Helvetica", "B", 12)
            pdf.cell(0, 9, _s(f"  {fid}  -  {f['title']}"), 0, 1, "L", True)
            pdf.ln(2)

            # badges
            pdf.kv_badge("Severity", f["severity"], rgb)
            conf_rgb = (39, 174, 96) if f["confidence"] == "Confident" else (243, 156, 18)
            pdf.kv_badge("Confidence", f["confidence"], conf_rgb)
            pdf.kv_badge("Location", f"Line {f['line']}", (90, 98, 110))
            pdf.ln(9)
            pdf.set_font("Helvetica", "", 9)
            pdf.set_text_color(110, 110, 110)
            pdf.cell(0, 5, _s(f"{f['swc']} - {f['category']}   |   {f['source']}"), 0, 1)
            pdf.ln(2)

            pdf.body_field("Description", f["desc"])
            pdf.body_field("Impact", SEVERITY_IMPACT.get(f["severity"], ""))
            if f["code"] and f["code"] != "N/A":
                pdf.code_block(f["code"])
            pdf.body_field("Recommendation", f["fix"])

            pdf.set_draw_color(220, 220, 220)
            pdf.line(pdf.l_margin, pdf.get_y(), pdf.w - pdf.r_margin, pdf.get_y())
            pdf.ln(6)

    try:
        pdf.output(output_pdf_path)
        print(f"   OK PDF saved to: {output_pdf_path}")
    except Exception as e:
        print(f"   ERROR Failed to save PDF: {e}")


if __name__ == "__main__":
    generate_pdf_report(
        "FibonacciBalance.sol",
        "SmartAudit/outputs/verified_slither_report.json",
        "SmartAudit/outputs/human_audit_report.json",
        "SmartAudit/Final_Report.pdf",
    )
